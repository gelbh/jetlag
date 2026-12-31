import type { SessionRecord } from "../../domain/map/annotations";
import { type PlayerRole, resolvePlayerRole } from "../../domain/session/players/playerRole";
import {
  memberUidSetsEqual,
  sanitizeReturningMemberUid,
} from "../../domain/session/players/returningMember";
import { markSessionHealFailure } from "./sessionHealFailure";
import {
  type EnsureRemoteSessionMembershipOptions,
  ensureRemoteSessionWriteAccess,
  resolveMembershipIdentity,
  resolveRemoteSessionMembership,
  type SessionMembership,
} from "./sessions/membership";
import { isFirestorePermissionDenied } from "./sessions/shared";

export type HealSessionMembershipOptions = EnsureRemoteSessionMembershipOptions & {
  persistedMyUid?: string | null;
};

export function resolveReturningMemberUid(
  options?: HealSessionMembershipOptions,
): string | undefined {
  return sanitizeReturningMemberUid(
    options?.persistedMyUid,
    options?.returningMemberUid ?? undefined,
  );
}

export function sessionMembershipChanged(
  previous: Pick<SessionRecord, "id" | "memberUids">,
  next: Pick<SessionRecord, "id" | "memberUids">,
  nextUid: string,
  previousUid?: string | null,
): boolean {
  return (
    next.id !== previous.id ||
    !memberUidSetsEqual(next.memberUids, previous.memberUids) ||
    nextUid !== previousUid
  );
}

export async function healSessionMembership(
  session: Pick<SessionRecord, "id" | "code" | "memberUids" | "memberRoles">,
  uid: string,
  role: PlayerRole,
  options?: HealSessionMembershipOptions,
): Promise<SessionMembership> {
  const returningMemberUid = resolveReturningMemberUid(options);

  return resolveRemoteSessionMembership(session, uid, role, {
    returningMemberUid,
    persistedMyUid: options?.persistedMyUid,
  });
}

export type SessionWriteAccessInput = {
  session: SessionRecord;
  uid: string;
  myUid?: string | null;
  onSessionChange: (next: SessionRecord, uid: string) => void;
  write: (sessionId: string, uid: string) => Promise<void>;
};

/**
 * Runs a session-scoped write without a per-write server membership read when
 * the cached session already lists the live uid; Firestore rules still gate the
 * write. On `permission-denied` the membership is healed once (always from the
 * server) and the write retried; a second denial surfaces to the caller.
 */
export async function withSessionWriteAccess({
  session,
  uid,
  myUid,
  onSessionChange,
  write,
}: SessionWriteAccessInput): Promise<void> {
  const identity = resolveMembershipIdentity(uid, {
    returningMemberUid: myUid,
    persistedMyUid: myUid,
  });
  const options = {
    returningMemberUid: identity.returningMemberUid,
    persistedMyUid: identity.persistedMyUid,
  };
  let activeSession = session;
  let activeUid = identity.uid;
  const healRole = (current: SessionRecord): PlayerRole =>
    resolvePlayerRole(
      current.memberRoles,
      identity.returningMemberUid && current.memberUids.includes(identity.returningMemberUid)
        ? identity.returningMemberUid
        : activeUid,
    );

  if (!session.memberUids.includes(identity.uid)) {
    let membership: SessionMembership;
    try {
      membership = await ensureRemoteSessionWriteAccess(
        session,
        identity.uid,
        healRole(session),
        options,
      );
    } catch (error) {
      markSessionHealFailure(error);
      throw error;
    }

    activeSession = membership.session;
    activeUid = membership.uid;

    if (sessionMembershipChanged(session, activeSession, activeUid, identity.returningMemberUid)) {
      onSessionChange(activeSession, activeUid);
    }
  }

  try {
    await write(activeSession.id, activeUid);
  } catch (error) {
    if (!isFirestorePermissionDenied(error)) {
      throw error;
    }

    let healed: SessionMembership;
    try {
      healed = await healSessionMembership(
        activeSession,
        activeUid,
        healRole(activeSession),
        options,
      );
    } catch (healError) {
      markSessionHealFailure(healError);
      throw healError;
    }

    onSessionChange(healed.session, healed.uid);
    await write(healed.session.id, healed.uid);
  }
}

// Session reads for continue/rejoin flows. Keep these as re-exports from the
// sessions barrel so callers do not import the join module through this heal
// surface (avoids vitest circular-mock dead bindings in annotation write tests).
export {
  ensureRemoteSessionWriteAccess,
  getRemoteSessionById,
  getRemoteSessionByIdFromServer,
  lookupRemoteSessionByCode,
} from "./firestoreSessions";
