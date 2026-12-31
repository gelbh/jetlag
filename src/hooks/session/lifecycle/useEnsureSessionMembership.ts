import { useEffect, useRef, useState } from "react";
import { isEffectivelyOfflineNow } from "@/hooks/sync/isEffectivelyOfflineNow";
import { LOCAL_SESSION_ID } from "../../../domain/map/annotations";
import { resolvePlayerRole } from "../../../domain/session/players/playerRole";
import {
  ensureFreshAnonymousUser,
  isFirebaseConfigured,
} from "../../../services/core/firebase/firebase";
import { readLiveAuthUid } from "../../../services/core/firebase/liveAuthUid";
import {
  healSessionMembership,
  sessionMembershipChanged,
} from "../../../services/firestore/sessionMembershipHeal";
import { useSessionStore } from "../../../state/sessionStore";
import { useLiveAuthUid } from "../../sync/useLiveAuthUid";

/** Fail-open so hung heal cannot starve map extras forever. */
export const MEMBERSHIP_HEAL_FAIL_OPEN_MS = 12_000;

type HealRun = {
  uid: string | null;
  failed: boolean;
};

export function useEnsureSessionMembership(options?: { enabled?: boolean }): {
  membershipSettled: boolean;
} {
  const enabled = options?.enabled ?? true;
  const sessionId = useSessionStore((state) => state.session?.id);
  const myRole = useSessionStore((state) => state.myRole);
  const myUid = useSessionStore((state) => state.myUid);
  const setSession = useSessionStore((state) => state.setSession);
  const setLastSyncError = useSessionStore((state) => state.setLastSyncError);
  const sessionKey = sessionId ?? "";
  const [settledBySession, setSettledBySession] = useState<Record<string, boolean>>({});

  const needsHeal =
    enabled && Boolean(sessionId) && sessionId !== LOCAL_SESSION_ID && isFirebaseConfigured();

  const liveUid = useLiveAuthUid();
  const [authEpoch, setAuthEpoch] = useState(0);
  const runRef = useRef<HealRun>({ uid: null, failed: false });
  const failedInFlightRestartUidRef = useRef<string | null>(null);
  const failedInFlightRestartSessionKeyRef = useRef(sessionKey);

  useEffect(() => {
    if (!needsHeal || !liveUid) {
      return;
    }
    const run = runRef.current;
    if (run.uid === liveUid) {
      return;
    }
    if (run.uid === null && !run.failed) {
      return;
    }
    runRef.current = { uid: liveUid, failed: false };
    setAuthEpoch((epoch) => epoch + 1);
  }, [liveUid, needsHeal]);

  useEffect(() => {
    if (failedInFlightRestartSessionKeyRef.current !== sessionKey) {
      failedInFlightRestartSessionKeyRef.current = sessionKey;
      failedInFlightRestartUidRef.current = null;
    }

    if (!needsHeal || !sessionId) {
      return;
    }

    const session = useSessionStore.getState().session;
    if (!session || session.id !== sessionId) {
      return;
    }

    runRef.current = { uid: null, failed: false };
    let cancelled = false;
    const markSettled = () => {
      if (cancelled) {
        return;
      }
      setSettledBySession((current) =>
        current[sessionKey] ? current : { ...current, [sessionKey]: true },
      );
    };

    const timeoutId = window.setTimeout(() => {
      markSettled();
    }, MEMBERSHIP_HEAL_FAIL_OPEN_MS);

    void (async () => {
      try {
        const user = await ensureFreshAnonymousUser({
          forceRefresh: !isEffectivelyOfflineNow(),
        });
        if (!cancelled) {
          runRef.current = { uid: user.uid, failed: false };
          const role = myRole ?? resolvePlayerRole(session.memberRoles, myUid ?? user.uid);
          const healed = await healSessionMembership(session, user.uid, role, {
            returningMemberUid: myUid,
            persistedMyUid: myUid,
          });

          if (!cancelled) {
            const latestSession = useSessionStore.getState().session;
            const latestMyUid = useSessionStore.getState().myUid;
            runRef.current = { uid: healed.uid, failed: false };
            if (
              sessionMembershipChanged(
                latestSession ?? session,
                healed.session,
                healed.uid,
                latestMyUid,
              )
            ) {
              setSession(healed.session, healed.uid);
            }
            const currentLiveUid = readLiveAuthUid();
            if (currentLiveUid && currentLiveUid !== healed.uid) {
              runRef.current = { uid: currentLiveUid, failed: false };
              setAuthEpoch((epoch) => epoch + 1);
            }
            markSettled();
          }
        }
      } catch (error) {
        if (!cancelled) {
          const failedUid = runRef.current.uid;
          runRef.current = { uid: failedUid, failed: true };
          const currentLiveUid = readLiveAuthUid();
          if (
            currentLiveUid &&
            currentLiveUid !== failedUid &&
            currentLiveUid !== failedInFlightRestartUidRef.current
          ) {
            failedInFlightRestartUidRef.current = currentLiveUid;
            setAuthEpoch((epoch) => epoch + 1);
          }
          setLastSyncError(error instanceof Error ? error.message : "No access to this session.");
          markSettled();
        }
      }
      window.clearTimeout(timeoutId);
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [authEpoch, needsHeal, sessionKey, sessionId, myRole, myUid, setLastSyncError, setSession]);

  if (!needsHeal) {
    return { membershipSettled: true };
  }

  return { membershipSettled: settledBySession[sessionKey] === true };
}
