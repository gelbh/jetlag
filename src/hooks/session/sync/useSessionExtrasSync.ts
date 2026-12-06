import { useMemo } from "react";
import type {
  PendingQuestionRecord,
  PlayerLocationRecord,
  SessionMessageRecord,
} from "../../../domain/session/activity/sessionChat";
import type { HidingZoneRecord } from "../../../domain/session/hiding/hidingZone";
import {
  isHiderLocationRole,
  isSeekerLocationRole,
} from "../../../domain/session/live/liveMapLocations";
import { filterExtrasAfterReset } from "../../../domain/session/meta/sessionReset";
import {
  subscribeToHiderPlayerLocations,
  subscribeToHidingZones,
  subscribeToPendingQuestions,
  subscribeToPlayerLocations,
  subscribeToSeekerPlayerLocations,
  subscribeToSessionMessages,
} from "../../../services/firestore/firestoreSessionExtras";
import { useSessionStore } from "../../../state/sessionStore";
import {
  useFirestoreCollectionSync,
  useFirestoreCollectionSyncWithStatus,
} from "../../sync/useFirestoreCollectionSync";

function useSessionResetAt(): string | undefined {
  return useSessionStore((state) => state.session?.sessionResetAt);
}

export function usePlayerLocationsSync(sessionId: string | undefined) {
  const sessionResetAt = useSessionResetAt();
  const items = useFirestoreCollectionSync<PlayerLocationRecord>(
    sessionId,
    subscribeToPlayerLocations,
  );

  return useMemo(
    () => filterExtrasAfterReset(items, sessionResetAt, (location) => location.updatedAt),
    [items, sessionResetAt],
  );
}

export function useSeekerLocationsSync(sessionId: string | undefined, enabled = true) {
  const sessionResetAt = useSessionResetAt();
  const setLastSyncError = useSessionStore((state) => state.setLastSyncError);
  const items = useFirestoreCollectionSync<PlayerLocationRecord>(
    sessionId,
    subscribeToSeekerPlayerLocations,
    {
      enabled,
      onSyncError: () => setLastSyncError("Live location sync failed."),
    },
  );

  return useMemo(
    () =>
      filterExtrasAfterReset(
        items.filter((location) => isSeekerLocationRole(location.role)),
        sessionResetAt,
        (location) => location.updatedAt,
      ),
    [items, sessionResetAt],
  );
}

export function useHiderLocationsSync(sessionId: string | undefined, enabled = true) {
  const sessionResetAt = useSessionResetAt();
  const setLastSyncError = useSessionStore((state) => state.setLastSyncError);
  const items = useFirestoreCollectionSync<PlayerLocationRecord>(
    sessionId,
    subscribeToHiderPlayerLocations,
    {
      enabled,
      onSyncError: () => setLastSyncError("Live location sync failed."),
    },
  );

  return useMemo(
    () =>
      filterExtrasAfterReset(
        items.filter((location) => isHiderLocationRole(location.role)),
        sessionResetAt,
        (location) => location.updatedAt,
      ),
    [items, sessionResetAt],
  );
}

export function useHidingZonesSync(sessionId: string | undefined, enabled = true) {
  const sessionResetAt = useSessionResetAt();
  const { items, loaded } = useFirestoreCollectionSyncWithStatus<HidingZoneRecord>(
    sessionId,
    subscribeToHidingZones,
    { enabled },
  );

  const zones = useMemo(
    () => filterExtrasAfterReset(items, sessionResetAt, (zone) => zone.confirmedAt),
    [items, sessionResetAt],
  );
  return { zones, loaded };
}

export function useSessionMessagesSync(sessionId: string | undefined, enabled = true) {
  const sessionResetAt = useSessionResetAt();
  const items = useFirestoreCollectionSync<SessionMessageRecord>(
    sessionId,
    subscribeToSessionMessages,
    { enabled },
  );

  return useMemo(
    () => filterExtrasAfterReset(items, sessionResetAt, (message) => message.createdAt),
    [items, sessionResetAt],
  );
}

export function usePendingQuestionsSync(sessionId: string | undefined, enabled = true) {
  const sessionResetAt = useSessionResetAt();
  const items = useFirestoreCollectionSync<PendingQuestionRecord>(
    sessionId,
    subscribeToPendingQuestions,
    { enabled },
  );

  return useMemo(
    () => filterExtrasAfterReset(items, sessionResetAt, (question) => question.createdAt),
    [items, sessionResetAt],
  );
}
