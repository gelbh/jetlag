import { useEffect } from "react";
import { captureException } from "@/services/core/analytics/clientErrors";
import { trackRestoredWrites } from "@/services/firestore/commitWrite";
import { getPowerProfile } from "../../../domain/device/power/powerProfile";
import { reportStoragePressureIfHigh } from "../../../domain/device/pwa/pwaStorageBudget";
import { LOCAL_SESSION_ID, migrateAnnotations } from "../../../domain/map/annotations";
import { filterAnnotationsAfterReset } from "../../../domain/session/meta/sessionReset";
import { resolvePlayerRole } from "../../../domain/session/players/playerRole";
import {
  getFirestoreDb,
  isFirebaseConfigured,
  isFirestorePersistenceUnavailable,
} from "../../../services/core/firebase/firebase";
import { readLiveAuthUid } from "../../../services/core/firebase/liveAuthUid";
import {
  subscribeToEndGameTruthAnchors,
  subscribeToRemoteAnnotations,
  subscribeToSession,
} from "../../../services/firestore/firestoreAnnotations";
import { ANNOTATION_SYNC_MESSAGE_TYPE } from "../../../services/session/sync/backgroundSync";
import { flushOfflineQueue } from "../../../services/session/sync/flushOfflineQueue";
import { readOfflineQueueForSession } from "../../../services/session/sync/offlineQueue";
import { bindOfflineQueueResumeFlush } from "../../../services/session/sync/sessionResumeFlush";
import { useAnnotationStore, useMapStore, useSessionStore } from "../../../state/sessionStore";

export const SESSION_STALE_GRACE_MS = 1500;

export interface UseSessionSyncOptions {
  syncEnabled?: boolean;
}

function canReadEndGameTruthAnchors(role: string | null | undefined): boolean {
  return role === "hider" || role === "observer" || role === "admin";
}

function uidForSyncedSession(memberUids: readonly string[] | undefined): string | null {
  const storeUid = useSessionStore.getState().myUid;
  if (storeUid && memberUids?.includes(storeUid)) {
    return storeUid;
  }
  const liveUid = readLiveAuthUid();
  if (liveUid && memberUids?.includes(liveUid)) {
    return liveUid;
  }
  return storeUid;
}

export function useSessionSync({ syncEnabled = true }: UseSessionSyncOptions = {}) {
  const lowPowerMode = useMapStore((state) => state.lowPowerMode);
  const queueFlushMs = getPowerProfile(lowPowerMode).queueFlushMs;
  const session = useSessionStore((state) => state.session);
  const myUid = useSessionStore((state) => state.myUid);
  const setSession = useSessionStore((state) => state.setSession);
  const setPendingWrites = useSessionStore((state) => state.setPendingWrites);
  const setRemoteUpdateNotice = useSessionStore((state) => state.setRemoteUpdateNotice);
  const setLastSyncError = useSessionStore((state) => state.setLastSyncError);
  const replaceAnnotations = useAnnotationStore((state) => state.setAnnotations);
  const markAnnotationPulse = useAnnotationStore((state) => state.markAnnotationPulse);
  const sessionId = session?.id;

  useEffect(() => {
    if (
      !syncEnabled ||
      sessionId == null ||
      sessionId === LOCAL_SESSION_ID ||
      !isFirebaseConfigured()
    ) {
      return;
    }

    const setSessionFromCache = useSessionStore.getState().setSessionFromCache;
    let staleTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeToSession(
      sessionId,
      (remoteSession) => {
        const previous = useSessionStore.getState().session;
        const preservedAnchors =
          remoteSession.endGameStartedAt &&
          previous?.id === remoteSession.id &&
          previous.endGameTruthAnchors
            ? previous.endGameTruthAnchors
            : undefined;
        setSession(
          {
            ...remoteSession,
            endGameTruthAnchors: preservedAnchors,
          },
          uidForSyncedSession(remoteSession.memberUids),
        );
      },
      (error) => {
        setLastSyncError(error instanceof Error ? error.message : "Session sync failed.");
      },
      (metadata) => {
        // Cold start / resume always serves the cache first; only call it
        // stale if the server snapshot hasn't replaced it within the grace.
        if (!metadata.fromCache) {
          clearTimeout(staleTimer);
          staleTimer = undefined;
          setSessionFromCache(false);
        } else if (staleTimer === undefined) {
          staleTimer = setTimeout(() => setSessionFromCache(true), SESSION_STALE_GRACE_MS);
        }
      },
    );

    return () => {
      clearTimeout(staleTimer);
      unsubscribe();
      setSessionFromCache(false);
    };
  }, [myUid, sessionId, setLastSyncError, setSession, syncEnabled]);

  const endGameSessionId = session?.id;
  const endGameMemberRoles = session?.memberRoles;

  useEffect(() => {
    if (
      !syncEnabled ||
      endGameSessionId == null ||
      endGameSessionId === LOCAL_SESSION_ID ||
      !isFirebaseConfigured() ||
      !myUid
    ) {
      return;
    }

    const role = resolvePlayerRole(endGameMemberRoles, myUid);
    if (!canReadEndGameTruthAnchors(role)) {
      return;
    }

    const sessionId = endGameSessionId;
    const unsubscribe = subscribeToEndGameTruthAnchors(
      sessionId,
      (anchors) => {
        const current = useSessionStore.getState().session;
        if (!current || current.id !== sessionId) {
          return;
        }

        if (!current.endGameStartedAt) {
          if (current.endGameTruthAnchors !== undefined) {
            setSession(
              { ...current, endGameTruthAnchors: undefined },
              uidForSyncedSession(current.memberUids),
            );
          }
          return;
        }

        setSession(
          { ...current, endGameTruthAnchors: anchors },
          uidForSyncedSession(current.memberUids),
        );
      },
      (error) => {
        setLastSyncError(error instanceof Error ? error.message : "End-game truth sync failed.");
      },
    );

    return unsubscribe;
  }, [myUid, endGameSessionId, endGameMemberRoles, setLastSyncError, setSession, syncEnabled]);

  useEffect(() => {
    if (!syncEnabled || !session || session.id === LOCAL_SESSION_ID || !isFirebaseConfigured()) {
      return;
    }

    const sessionId = session.id;
    let hasBaseline = false;

    replaceAnnotations([]);

    trackRestoredWrites(getFirestoreDb());
    if (isFirestorePersistenceUnavailable()) {
      setLastSyncError(
        "Offline cache unavailable in this browser tab. Sync may be less reliable until you reload.",
      );
    }

    const unsubscribe = subscribeToRemoteAnnotations(
      sessionId,
      (annotations) => {
        const sessionResetAt = useSessionStore.getState().session?.sessionResetAt;
        const filtered = filterAnnotationsAfterReset(annotations, sessionResetAt);
        const previous = useAnnotationStore.getState().annotations;
        const previousById = new Map(previous.map((annotation) => [annotation.id, annotation]));

        if (!hasBaseline) {
          hasBaseline = true;
          replaceAnnotations(migrateAnnotations(filtered));
          return;
        }

        for (const annotation of filtered) {
          const prior = previousById.get(annotation.id);
          if (
            prior &&
            prior.status === "active" &&
            annotation.updatedAt &&
            prior.updatedAt &&
            prior.updatedAt !== annotation.updatedAt
          ) {
            setRemoteUpdateNotice("Map updated from another device.");
            break;
          }
        }

        const previousIds = new Set(previous.map((annotation) => annotation.id));

        replaceAnnotations(migrateAnnotations(filtered));

        filtered.forEach((annotation) => {
          if (!previousIds.has(annotation.id) && annotation.status === "active") {
            markAnnotationPulse(annotation.id);
          }
        });
      },
      (error) => {
        setLastSyncError(error instanceof Error ? error.message : "Annotation sync failed.");
      },
    );

    return unsubscribe;
  }, [
    markAnnotationPulse,
    replaceAnnotations,
    session?.id,
    setLastSyncError,
    setRemoteUpdateNotice,
    syncEnabled,
  ]);

  useEffect(() => {
    const sessionResetAt = session?.sessionResetAt;
    if (!sessionResetAt) {
      return;
    }
    const current = useAnnotationStore.getState().annotations;
    replaceAnnotations(filterAnnotationsAfterReset(current, sessionResetAt));
  }, [session?.sessionResetAt, replaceAnnotations]);

  useEffect(() => {
    if (!syncEnabled || !session || session.id === LOCAL_SESSION_ID || !isFirebaseConfigured()) {
      return;
    }

    const sessionId = session.id;
    let disposed = false;

    const flushQueue = async () => {
      if (disposed) {
        return;
      }

      void reportStoragePressureIfHigh({
        source: "client",
      });

      const pendingForSession = await readOfflineQueueForSession(sessionId);
      if (disposed) {
        return;
      }
      setPendingWrites(pendingForSession.length);

      if (pendingForSession.length === 0) {
        return;
      }

      const { remaining, lastError } = await flushOfflineQueue(sessionId);
      if (disposed) {
        return;
      }
      setPendingWrites(remaining);
      setLastSyncError(lastError);
    };

    const flushQueueCaught = () => {
      void flushQueue().catch((error: unknown) => {
        captureException(error, { firestore_op: "flush:offlineQueue" });
      });
    };

    const handleOnline = () => {
      flushQueueCaught();
    };

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== ANNOTATION_SYNC_MESSAGE_TYPE) {
        return;
      }
      flushQueueCaught();
    };

    const unbindResumeFlush = bindOfflineQueueResumeFlush(() => {
      flushQueueCaught();
    });

    window.addEventListener("online", handleOnline);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleServiceWorkerMessage);
    }
    flushQueueCaught();

    const intervalId = window.setInterval(() => {
      flushQueueCaught();
    }, queueFlushMs);

    return () => {
      disposed = true;
      unbindResumeFlush();
      window.removeEventListener("online", handleOnline);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleServiceWorkerMessage);
      }
      window.clearInterval(intervalId);
    };
  }, [queueFlushMs, session?.id, setLastSyncError, setPendingWrites, syncEnabled]);

  useEffect(() => {
    const handleOffline = () => {
      const currentSession = useSessionStore.getState().session;
      if (!currentSession || currentSession.id === LOCAL_SESSION_ID) {
        return;
      }

      void (async () => {
        const queue = await readOfflineQueueForSession(currentSession.id);
        setPendingWrites(queue.length);
      })();
    };

    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("offline", handleOffline);
    };
  }, [setPendingWrites]);
}
