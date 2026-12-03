import { useEffect, useRef } from "react";
import { isEffectivelyOffline } from "@/domain/device/sync/sync";
import { shouldPublishLocationNow } from "@/domain/game/locationPublishPolicy";
import { LOCAL_SESSION_ID } from "@/domain/map/annotations";
import type {
  PlayerLocationRecord,
  PlayerLocationRole,
} from "@/domain/session/activity/sessionChat";
import { captureException } from "@/services/core/analytics/clientErrors";
import { isFirebaseConfigured } from "@/services/core/firebase/firebase";
import type { GeolocationReading } from "@/services/core/location/geolocation";
import { commitWrite } from "@/services/firestore/commitWrite";
import { isFirestorePermissionDenied } from "@/services/firestore/firestoreAnnotations";
import { writePlayerLocation } from "@/services/firestore/firestoreSessionExtras";
import { arePlayerLocationPublishesBlocked } from "@/services/session/playerLocationPublishGate";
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

const taggedPermissionDeniedSessions = new Set<string>();

/** @internal */
export function resetLocationPermissionDeniedTagsForTests(): void {
  taggedPermissionDeniedSessions.clear();
}

function reportPublishError(error: unknown, sessionId: string): void {
  if (isFirestorePermissionDenied(error)) {
    if (taggedPermissionDeniedSessions.has(sessionId)) {
      return;
    }
    taggedPermissionDeniedSessions.add(sessionId);
    captureException(error, { firestore_op: "write:playerLocation" });
    return;
  }
  captureException(error);
}

interface PublishState {
  /** Token of the newest issued location write still awaiting its ack. */
  inFlight: number | null;
  pending: PlayerLocationRecord | null;
}

function createPublishState(): PublishState {
  return { inFlight: null, pending: null };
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
    if (
      !enabled ||
      !reading ||
      !sessionId ||
      !uid ||
      !isFirebaseConfigured() ||
      sessionId === LOCAL_SESSION_ID ||
      arePlayerLocationPublishesBlocked()
    ) {
      return;
    }

    const state = stateRef.current;
    const isCurrent = () => stateRef.current === state;

    const publish = (next: PlayerLocationRecord) => {
      if (arePlayerLocationPublishesBlocked()) {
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

      // commitWrite keeps the ack from becoming an unhandled rejection when
      // callers only attach a one-sided .then or the SDK rejects after reload.
      const { acknowledged } = commitWrite("location.publish", () =>
        writePlayerLocation(next.sessionId, next),
      );
      void acknowledged.then(
        () => settle(true),
        (error: unknown) => {
          settle(!isFirestorePermissionDenied(error));
          reportPublishError(error, next.sessionId);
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
    }).catch((error: unknown) => reportPublishError(error, sessionId));
  }, [enabled, reading, role, sessionId, uid]);
}
