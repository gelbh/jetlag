import { useEffect, useRef } from "react";
import { isEffectivelyOffline } from "@/domain/device/sync/sync";
import { shouldPublishLocationNow } from "@/domain/game/locationPublishPolicy";
import { LOCAL_SESSION_ID } from "@/domain/map/annotations";
import type {
  PlayerLocationRecord,
  PlayerLocationRole,
} from "@/domain/session/activity/sessionChat";
import { playerLocationPublishEligible } from "@/domain/session/players/playerLocationPublishEligible";
import { ANALYTICS_EVENTS } from "@/services/core/analytics/analyticsEvents";
import {
  captureException,
  captureFirestorePermissionDeniedOnce,
} from "@/services/core/analytics/clientErrors";
import { readFirebaseErrorCode } from "@/services/core/analytics/firebaseExceptionEnrich";
import { isFirebaseConfigured } from "@/services/core/firebase/firebase";
import { readLiveAuthUid } from "@/services/core/firebase/liveAuthUid";
import type { GeolocationReading } from "@/services/core/location/geolocation";
import { isFirestorePermissionDenied } from "@/services/firestore/firestoreAnnotations";
import { writePlayerLocation } from "@/services/firestore/firestoreSessionExtras";
import { isFinalSessionHealFailure } from "@/services/firestore/sessionHealFailure";
import { withSessionWriteAccess } from "@/services/firestore/sessionMembershipHeal";
import { arePlayerLocationPublishesBlocked } from "@/services/session/sync/playerLocationPublishGate";
import { useSessionStore } from "@/state/sessionStore";
import { maybeAppendPlayerTrailPoint } from "./appendPlayerTrailPoint";

interface UsePlayerLocationPublishParams {
  sessionId: string | undefined;
  uid: string | null;
  enabled: boolean;
  role: PlayerLocationRole;
  reading: GeolocationReading | null;
}

function isLocationPublishOffline(): boolean {
  return isEffectivelyOffline({
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    reachable: useSessionStore.getState().networkReachable,
  });
}

const taggedLocationPermissionDeniedSessions = new Set<string>();

/** @internal */
export function resetLocationPermissionDeniedTagsForTests(): void {
  taggedLocationPermissionDeniedSessions.clear();
}

function reportLocationPublishError(error: unknown, sessionId: string): void {
  if (isFirestorePermissionDenied(error)) {
    if (taggedLocationPermissionDeniedSessions.has(sessionId)) {
      return;
    }
    if (
      !captureFirestorePermissionDeniedOnce(ANALYTICS_EVENTS.firestore_permission_denied_once, {
        firestore_op: "write:playerLocation",
        firebase_code: readFirebaseErrorCode(error) ?? "permission-denied",
      })
    ) {
      return;
    }
    taggedLocationPermissionDeniedSessions.add(sessionId);
    return;
  }
  captureException(error);
}

function isPublishEligible(sessionId: string, uid: string, role: PlayerLocationRole): boolean {
  const session = useSessionStore.getState().session;
  if (!session || session.id !== sessionId) {
    return false;
  }
  return playerLocationPublishEligible({
    memberUids: session.memberUids,
    memberRoles: session.memberRoles,
    uid,
    role,
  });
}

async function writePlayerLocationResilient(
  location: PlayerLocationRecord,
  isWriteCurrent: () => boolean,
): Promise<void> {
  try {
    await writePlayerLocation(location.sessionId, location);
  } catch (error) {
    if (!isFirestorePermissionDenied(error)) {
      throw error;
    }
    if (!isWriteCurrent()) {
      return;
    }

    const store = useSessionStore.getState();
    const session = store.session;
    if (!session || session.id !== location.sessionId) {
      throw error;
    }

    await withSessionWriteAccess({
      session,
      uid: location.uid,
      myUid: store.myUid,
      onSessionChange: (next, uid) => {
        const latest = useSessionStore.getState();
        if (latest.session?.id !== next.id) {
          return;
        }
        latest.setSession(next, next.memberUids.includes(uid) ? uid : latest.myUid);
      },
      write: async (sessionId, uid) => {
        if (!isWriteCurrent()) {
          return;
        }
        await writePlayerLocation(sessionId, {
          ...location,
          sessionId,
          uid,
        });
      },
    });
  }
}

interface PublishState {
  /** Token of the newest issued location write still awaiting its ack. */
  inFlight: number | null;
  pending: PlayerLocationRecord | null;
  healFailed: boolean;
}

function createPublishState(): PublishState {
  return { inFlight: null, pending: null, healFailed: false };
}

let nextWriteToken = 0;

function takeWriteToken(): number {
  nextWriteToken += 1;
  return nextWriteToken;
}

/**
 * Publishes live location readings, latest-only while effectively offline so
 * the persisted Firestore queue gains at most one location write per player
 * once offline. Trail sampling runs on every reading, independent of location
 * coalescing.
 */
export function usePlayerLocationPublish({
  sessionId,
  uid,
  enabled,
  role,
  reading,
}: UsePlayerLocationPublishParams): void {
  const membershipEpoch = useSessionStore((state) => {
    const session = state.session;
    if (!session || !sessionId || session.id !== sessionId) {
      return "";
    }
    return `${session.memberUids.join("\0")}\0${JSON.stringify(session.memberRoles ?? null)}`;
  });
  const stateRef = useRef<PublishState>(createPublishState());

  // Cleanup (target change or unmount) detaches in-flight acks so a held
  // reading can never flush into a session the player has left.
  useEffect(
    () => () => {
      stateRef.current = createPublishState();
    },
    [enabled, sessionId, uid],
  );

  useEffect(() => {
    stateRef.current.healFailed = false;
  }, [membershipEpoch]);

  useEffect(() => {
    if (
      !enabled ||
      !reading ||
      !sessionId ||
      !uid ||
      stateRef.current.healFailed ||
      (readLiveAuthUid() ?? uid) !== uid ||
      !isFirebaseConfigured() ||
      sessionId === LOCAL_SESSION_ID ||
      arePlayerLocationPublishesBlocked() ||
      !isPublishEligible(sessionId, uid, role)
    ) {
      return;
    }

    const state = stateRef.current;
    const isCurrent = () => stateRef.current === state;

    const publish = (next: PlayerLocationRecord) => {
      if (state.healFailed) {
        return;
      }
      if (arePlayerLocationPublishesBlocked()) {
        state.pending = null;
        return;
      }
      if (!isPublishEligible(next.sessionId, next.uid, role)) {
        state.pending = null;
        return;
      }
      if (
        !shouldPublishLocationNow({
          effectivelyOffline: isLocationPublishOffline(),
          hasUnackedLocationWrite: state.inFlight !== null,
        })
      ) {
        state.pending = next;
        return;
      }

      const token = takeWriteToken();
      state.pending = null;
      state.inFlight = token;

      const settle = (flushPending: boolean) => {
        if (!isCurrent() || state.inFlight !== token) {
          return;
        }
        state.inFlight = null;
        const pending = state.pending;
        state.pending = null;
        if (flushPending && pending) {
          publish(pending);
        }
      };

      void writePlayerLocationResilient(next, () => isCurrent() && state.inFlight === token).then(
        () => settle(true),
        (error: unknown) => {
          if (isFinalSessionHealFailure(error)) {
            if (state.healFailed) {
              return;
            }
            state.healFailed = true;
            state.pending = null;
            settle(false);
            reportLocationPublishError(error, next.sessionId);
            return;
          }
          settle(!isFirestorePermissionDenied(error));
          reportLocationPublishError(error, next.sessionId);
        },
      );
    };

    const accuracyMeters = reading.accuracy ?? undefined;
    publish({
      uid,
      sessionId,
      lat: reading.lat,
      lng: reading.lng,
      accuracyMeters,
      updatedAt: new Date().toISOString(),
      role,
    });

    maybeAppendPlayerTrailPoint({
      sessionId,
      uid,
      role,
      reading: { lat: reading.lat, lng: reading.lng, accuracyMeters },
    }).catch((error: unknown) => captureException(error));
  }, [enabled, reading, role, sessionId, uid, membershipEpoch]);
}
