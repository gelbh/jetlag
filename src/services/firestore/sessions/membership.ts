import { deleteDoc, doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { clientEnvUsesFirebaseEmulator } from "@/config/env";
import { APP_VERSION } from "@/domain/device/changelog";
import { isEffectivelyOffline } from "@/domain/device/sync/sync";
import type { GameArea, SessionRecord, SessionTier } from "@/domain/map/annotations";
import type { CastleSiegeDials } from "@/domain/session/castleSiege/dials";
import type { SessionMode } from "@/domain/session/castleSiege/mode";
import type { CastleSiegeTeamRole } from "@/domain/session/castleSiege/teamRole";
import { type PlayerRole, resolvePlayerRole } from "@/domain/session/players/playerRole";
import {
  buildRoleGatesForCastleSiegeHost,
  buildRoleGatesForHost,
} from "@/domain/session/players/roleGates";
import { type GameSize, hidingZoneRadiusMeters } from "@/domain/session/size/gameSize";
import type { SessionRulesPatch } from "@/domain/session/tools/advancedSessionSettings";
import { getFirestoreDb } from "@/services/core/firebase/firebase";
import { readLiveAuthUid } from "@/services/core/firebase/liveAuthUid";
import { generateSessionCode } from "@/services/session/chrome/sessionCodes";
import { initSessionRoleGates } from "@/services/session/lifecycle/rolePasscodeLifecycle";
import { useSessionStore } from "@/state/sessionStore";
import { ensureMemberProof } from "../memberProofs";
import { buildSessionDocument } from "../serialization/serializeSession";
import * as sessionJoin from "./join";
import {
  isFirestorePermissionDenied,
  rollbackCreatedRemoteSession,
  sessionCodeDoc,
  sessionsCollection,
  withPermissionDeniedAuthRetry,
} from "./shared";

export type EnsureRemoteSessionMembershipOptions = {
  returningMemberUid?: string | null;
  persistedMyUid?: string | null;
};

export type SessionMembership = { session: SessionRecord; uid: string };

export function resolveMembershipIdentity(
  uid: string,
  options?: EnsureRemoteSessionMembershipOptions,
): {
  uid: string;
  returningMemberUid: string | undefined;
  persistedMyUid: string | undefined;
} {
  const liveUid = readLiveAuthUid() ?? uid;
  if (liveUid !== uid && !options?.returningMemberUid && !options?.persistedMyUid) {
    return { uid: liveUid, returningMemberUid: uid, persistedMyUid: uid };
  }
  return {
    uid: liveUid,
    returningMemberUid: options?.returningMemberUid ?? undefined,
    persistedMyUid: options?.persistedMyUid ?? options?.returningMemberUid ?? undefined,
  };
}

export type CreateRemoteSessionOptions = {
  mode?: SessionMode;
  hostCastleSiegeRole?: CastleSiegeTeamRole;
  seriesLength?: 1 | 3;
  setupMode?: "pregame" | "fairSplit";
  dials?: CastleSiegeDials;
  transitStationFilter?: SessionRecord["transitStationFilter"];
};

function isTrustedCachedMemberWhileOffline(session: SessionRecord, uid: string): boolean {
  if (session.endedAt || !session.memberUids.includes(uid)) {
    return false;
  }

  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  const { networkReachable } = useSessionStore.getState();
  return isEffectivelyOffline({ online, reachable: networkReachable });
}

export async function resolveRemoteSessionMembership(
  session: Pick<SessionRecord, "id" | "code" | "memberUids" | "memberRoles">,
  uid: string,
  role: PlayerRole,
  options?: EnsureRemoteSessionMembershipOptions,
): Promise<SessionMembership> {
  let serverSession: SessionRecord | null = null;
  try {
    serverSession = await sessionJoin.getRemoteSessionByIdFromServer(session.id);
  } catch (error) {
    if (!isFirestorePermissionDenied(error)) {
      throw error;
    }
  }

  if (!serverSession) {
    const lookup = await sessionJoin.lookupRemoteSessionByCode(session.code);
    if (lookup.status === "missing") {
      throw new Error("That session no longer exists.");
    }
    if (lookup.status === "ended") {
      throw new Error("That session has ended. Join or create a new one.");
    }
    serverSession = lookup.session;
  }

  if (serverSession.endedAt) {
    throw new Error("That session has ended. Join or create a new one.");
  }

  const identity = resolveMembershipIdentity(uid, options);
  if (serverSession.memberUids.includes(identity.uid)) {
    // Resume-time repair for a member whose proof or stored secret is missing.
    void ensureMemberProof(serverSession.id, identity.uid);
    return { session: serverSession, uid: identity.uid };
  }

  const result = await sessionJoin.joinRemoteSessionByCode(
    serverSession.code,
    identity.uid,
    role,
    APP_VERSION,
    {
      returningMemberUid: identity.returningMemberUid,
      persistedMyUid: identity.persistedMyUid,
    },
  );

  if (result.status === "joined") {
    return { session: result.session, uid: identity.uid };
  }

  throw sessionJoin.mapJoinFailureToError(
    result,
    "You are not a member of this session. Rejoin with the session code.",
  );
}

export async function ensureRemoteSessionMembership(
  session: Pick<SessionRecord, "id" | "code" | "memberUids" | "memberRoles">,
  uid: string,
  role: PlayerRole,
  options?: EnsureRemoteSessionMembershipOptions,
): Promise<SessionRecord> {
  return (await resolveRemoteSessionMembership(session, uid, role, options)).session;
}

export async function ensureRemoteSessionWriteAccess(
  session: SessionRecord,
  uid: string,
  role: PlayerRole = resolvePlayerRole(session.memberRoles, uid),
  options?: EnsureRemoteSessionMembershipOptions,
): Promise<SessionMembership> {
  const identity = resolveMembershipIdentity(uid, options);
  if (isTrustedCachedMemberWhileOffline(session, identity.uid)) {
    return { session, uid: identity.uid };
  }

  try {
    return await resolveRemoteSessionMembership(session, uid, role, options);
  } catch (error) {
    if (error instanceof Error && error.message === "That session no longer exists.") {
      throw new Error("No access to that session.", { cause: error });
    }

    throw error;
  }
}

export async function createRemoteSession(
  gameArea: GameArea,
  hostUid: string,
  tier: SessionTier = "free",
  transitMetroId?: string,
  hostRole: PlayerRole = "seeker",
  gameSize: GameSize = "medium",
  rulesPatch: SessionRulesPatch = {},
  distanceUnit: SessionRecord["distanceUnit"] = "imperial",
  hostAppVersion: string = APP_VERSION,
  options?: CreateRemoteSessionOptions,
): Promise<SessionRecord> {
  let code = generateSessionCode();
  let attempts = 0;

  while (attempts < 8) {
    const existing = await getDoc(sessionCodeDoc(code));
    if (!existing.exists()) {
      break;
    }

    try {
      await deleteDoc(sessionCodeDoc(code));
      break;
    } catch {
      code = generateSessionCode();
      attempts += 1;
    }
  }

  const unit = distanceUnit ?? "imperial";
  const radiusMeters =
    typeof rulesPatch.hidingZoneRadiusMeters === "number"
      ? rulesPatch.hidingZoneRadiusMeters
      : hidingZoneRadiusMeters(gameSize, unit);
  const isCastleSiege = options?.mode === "castleSiege";
  const effectiveHostRole: PlayerRole = isCastleSiege ? "observer" : hostRole;
  const castleSiegeRoles = isCastleSiege
    ? { [hostUid]: options?.hostCastleSiegeRole ?? ("teamA" as const) }
    : undefined;

  // New session id per attempt so a denied retry never updates an orphaned doc.
  const session = await withPermissionDeniedAuthRetry(async () => {
    const sessionRef = doc(sessionsCollection());
    const createdAt = new Date().toISOString();
    const record: SessionRecord = {
      id: sessionRef.id,
      code,
      gameArea,
      hostUid,
      createdAt,
      memberUids: [hostUid],
      memberRoles: { [hostUid]: effectiveHostRole },
      gameSize,
      distanceUnit: unit,
      hidingZoneRadiusMeters: radiusMeters,
      tier,
      transitMetroId,
      transitStationFilter: options?.transitStationFilter,
      hostAppVersion,
      ...rulesPatch,
      ...(isCastleSiege
        ? {
            mode: "castleSiege" as const,
            castleSiegeRoles,
            seriesLength: options?.seriesLength === 3 ? 3 : 1,
            gameIndex: 1,
            score: { teamA: 0, teamB: 0 },
            ...(options?.setupMode !== undefined ? { setupMode: options.setupMode } : {}),
            ...(options?.dials !== undefined ? { dials: options.dials } : {}),
          }
        : {}),
    };

    const batch = writeBatch(getFirestoreDb());
    batch.set(sessionRef, {
      ...buildSessionDocument(
        code,
        gameArea,
        hostUid,
        createdAt,
        tier,
        transitMetroId,
        effectiveHostRole,
        gameSize,
        rulesPatch,
        unit,
        hostAppVersion,
        {
          ...(isCastleSiege
            ? {
                mode: "castleSiege" as const,
                castleSiegeRoles,
                seriesLength: options?.seriesLength,
                setupMode: options?.setupMode,
                dials: options?.dials,
              }
            : {}),
          transitStationFilter: options?.transitStationFilter,
        },
      ),
      createdAtServer: serverTimestamp(),
    });
    batch.set(sessionCodeDoc(code), {
      sessionId: sessionRef.id,
      hostUid,
      hostAppVersion,
      tier,
      status: "active",
      createdAt,
      ...(isCastleSiege
        ? { mode: "castleSiege" as const, seriesLength: options?.seriesLength === 3 ? 3 : 1 }
        : {}),
    });
    await batch.commit();
    return record;
  });

  // CI e2e / local emulator run auth+firestore+storage only — no Functions.
  // Leave ungated (legacy join); design: sessions without roleGates stay open.
  if (clientEnvUsesFirebaseEmulator()) {
    // After commit: the rule's membership get() must see the new session doc.
    // Not awaited, so a stalled proof write never blocks session create.
    void ensureMemberProof(session.id, hostUid);
    return session;
  }

  // Stamp roleGates + secrets together via callable (do not gate without secrets).
  try {
    await initSessionRoleGates(session.id);
  } catch (error) {
    await rollbackCreatedRemoteSession(session.id, code);
    throw new Error("Couldn't set up role codes for this session. Try creating again.", {
      cause: error,
    });
  }
  const hostCastleSeat = options?.hostCastleSiegeRole ?? "teamA";
  const hostPlayingSeat: "teamA" | "teamB" =
    hostCastleSeat === "teamA" || hostCastleSeat === "teamB" ? hostCastleSeat : "teamA";
  session.roleGates = isCastleSiege
    ? buildRoleGatesForCastleSiegeHost(hostUid, hostPlayingSeat)
    : buildRoleGatesForHost(hostUid, effectiveHostRole);
  // Only once gates stick: a rolled-back create must not leave a proof or replace the stored secret.
  void ensureMemberProof(session.id, hostUid);

  return session;
}
