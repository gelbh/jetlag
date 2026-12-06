import { useCallback, useEffect, useState } from "react";
import { LOCAL_SESSION_ID, type SessionRecord } from "../../../domain/map/annotations";
import { ensureAnonymousUser } from "../../../services/core/firebase/firebase";
import { clearLiveLocationOnLeave } from "../../../services/session/lifecycle/clearLiveLocationOnLeave";
import { teardownSessionUiState } from "../../../services/session/lifecycle/sessionCleanup";
import { resetSessionForRematch } from "../../../services/session/lifecycle/sessionRematch";
import { mapRematchError } from "../../../services/session/lifecycle/sessionRematchErrors";
import {
  allowPlayerLocationPublishes,
  blockPlayerLocationPublishes,
} from "../../../services/session/sync/playerLocationPublishGate";
import { useTimerStore } from "../../../state/timerStore";
import { useSessionExit } from "../lifecycle/useSessionExit";
import { useGameOver } from "./useGameOver";

interface GameOverOverlay {
  closeSheet: () => void;
}

export function useGameOverActions(
  session: SessionRecord | null | undefined,
  overlay: GameOverOverlay,
) {
  const exitSession = useSessionExit();
  const gameOver = useGameOver(session);
  const [rematchPending, setRematchPending] = useState(false);
  const [rematchError, setRematchError] = useState<string | null>(null);

  const rematchSessionId = session?.id;

  useEffect(() => {
    if (!gameOver.roundComplete) {
      setRematchPending(false);
      setRematchError(null);
    }
  }, [gameOver.roundComplete]);

  const handleRematch = useCallback(async () => {
    if (!rematchSessionId || rematchSessionId === LOCAL_SESSION_ID) {
      return;
    }

    setRematchError(null);
    setRematchPending(true);
    try {
      await resetSessionForRematch(rematchSessionId);
      teardownSessionUiState();
      useTimerStore.getState().clearTimer(rematchSessionId);
    } catch (error) {
      setRematchError(mapRematchError(error));
      setRematchPending(false);
    }
  }, [rematchSessionId]);

  const handleGameOverHome = useCallback(() => {
    if (!session) {
      return;
    }

    void (async () => {
      if (session.id !== LOCAL_SESSION_ID) {
        blockPlayerLocationPublishes();
        try {
          const user = await ensureAnonymousUser();
          await clearLiveLocationOnLeave({
            sessionId: session.id,
            uid: user.uid,
            role: session.memberRoles?.[user.uid] ?? "seeker",
            pendingQuestions: [],
          });
        } catch {}
      }

      try {
        await exitSession({
          reason: "leave",
          sessionId: session.id,
          replace: true,
          closeOverlays: overlay.closeSheet,
        });
      } catch {
        allowPlayerLocationPublishes();
      }
    })();
  }, [exitSession, overlay.closeSheet, session]);

  return {
    gameOver,
    rematchPending,
    rematchError,
    handleRematch,
    handleGameOverHome,
  };
}
