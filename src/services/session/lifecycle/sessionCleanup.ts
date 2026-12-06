import { useAnnotationStore } from "../../../state/annotationStore";
import { useMapStore } from "../../../state/mapStore";
import { usePreloadStore } from "../../../state/preloadStore";
import { useSessionStore } from "../../../state/sessionStore";
import { useTimerStore } from "../../../state/timerStore";
import { setPremiumApiContext } from "../../core/auth/premiumApiContext";
import { abortActiveGameAreaPreload, abortCriticalGameAreaPreload } from "../map/gameAreaPreload";
import { clearOfflineQueueForSession } from "../sync/offlineQueue";

export function teardownSessionUiState(): void {
  useMapStore.getState().setActiveTool("none");
  useAnnotationStore.getState().setSelectedAnnotationId(null);
  useAnnotationStore.getState().setGeometryEditAnnotationId(null);
  useAnnotationStore.getState().clearRedoStack();
  setPremiumApiContext(null);
  abortActiveGameAreaPreload();
  abortCriticalGameAreaPreload();
  usePreloadStore.setState({
    activeGameAreaKey: null,
    totalJobs: 0,
    completedJobs: 0,
    failedJobs: 0,
    critical: null,
    dismissed: true,
    adminDivisionCounts: null,
    categoryPresenceCounts: null,
  });
}

export async function clearSessionLocalArtifacts(sessionId: string): Promise<void> {
  useTimerStore.getState().clearTimer(sessionId);
  useSessionStore.getState().setRemoteUpdateNotice(null);
  useSessionStore.getState().setLastSyncError(null);
  await clearOfflineQueueForSession(sessionId);
}

export function pruneStaleTimerSessions(): void {
  const currentSessionId = useSessionStore.getState().session?.id;
  const { bySessionId, clearTimer } = useTimerStore.getState();

  for (const sessionId of Object.keys(bySessionId)) {
    if (sessionId !== currentSessionId) {
      clearTimer(sessionId);
    }
  }
}
