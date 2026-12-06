import { useQuery } from "@tanstack/react-query";
import type { SessionRecord } from "../../../domain/map/annotations";
import { isPremiumSession } from "../../../domain/map/annotations";
import type { CastleSiegeTeamRole } from "../../../domain/session/castleSiege/teamRole";
import { resolveCastleSiegeRole } from "../../../domain/session/castleSiege/teamRole";
import type { PlayerRole } from "../../../domain/session/players/playerRole";
import { resolvePlayerRole } from "../../../domain/session/players/playerRole";
import {
  ensureAnonymousUser,
  isFirebaseConfigured,
} from "../../../services/core/firebase/firebase";
import { retryAsync } from "../../../services/core/network/retryAsync";
import { withTimeout } from "../../../services/core/withTimeout";
import { lookupRemoteSessionByCode } from "../../../services/firestore/firestoreAnnotations";
import {
  isValidSessionCode,
  normalizeSessionCode,
} from "../../../services/session/chrome/sessionCodes";
import {
  JOIN_PREVIEW_DEBOUNCE_MS,
  JOIN_PREVIEW_TIMEOUT_MS,
  JOIN_PREVIEW_TTL_MS,
} from "../../../services/session/lifecycle/joinSessionPreviewCache";
import { useDebouncedValue } from "../../forms/useDebouncedValue";

type JoinPreviewResult = Awaited<ReturnType<typeof lookupRemoteSessionByCode>>;

export type JoinSessionPreviewState = {
  previewSession: SessionRecord | null;
  previewPremium: boolean;
  lookupLoading: boolean;
  existingRole: PlayerRole | null;
  existingCastleSiegeRole: CastleSiegeTeamRole | null;
};

async function fetchJoinPreview(normalized: string): Promise<{
  result: JoinPreviewResult;
  uid: string;
}> {
  return withTimeout(
    (async () => {
      const user = await retryAsync(() => ensureAnonymousUser());
      const result = await retryAsync(() => lookupRemoteSessionByCode(normalized));
      return { result, uid: user.uid };
    })(),
    JOIN_PREVIEW_TIMEOUT_MS,
    "Join preview timed out.",
  );
}

/**
 * L4 TanStack Query pilot — join-code REST/callable lookup only.
 * Does not replace Firestore `onSnapshot` listeners.
 *
 * While the live code differs from the debounced code, preview is cleared so
 * invite-query navigations do not flash the previous session.
 */
export function useJoinSessionPreview(code: string): JoinSessionPreviewState {
  const debouncedCode = useDebouncedValue(code, JOIN_PREVIEW_DEBOUNCE_MS);
  const liveNormalized = normalizeSessionCode(code);
  const debouncedNormalized = normalizeSessionCode(debouncedCode);
  const settled = liveNormalized === debouncedNormalized;
  const enabled = isFirebaseConfigured() && isValidSessionCode(debouncedNormalized) && settled;

  const query = useQuery({
    queryKey: ["join-preview", debouncedNormalized] as const,
    queryFn: () => fetchJoinPreview(debouncedNormalized),
    enabled,
    staleTime: JOIN_PREVIEW_TTL_MS,
    gcTime: JOIN_PREVIEW_TTL_MS,
    retry: false,
  });

  if (!enabled) {
    return {
      previewSession: null,
      previewPremium: false,
      lookupLoading: isFirebaseConfigured() && isValidSessionCode(liveNormalized) && !settled,
      existingRole: null,
      existingCastleSiegeRole: null,
    };
  }

  const payload = query.data;
  const result = payload?.result;
  const previewSession = result?.status === "found" ? result.session : null;
  const previewPremium = Boolean(previewSession && isPremiumSession(previewSession));
  const existingRole =
    previewSession && payload?.uid && previewSession.memberRoles?.[payload.uid]
      ? resolvePlayerRole(previewSession.memberRoles, payload.uid)
      : null;
  const existingCastleSiegeRole =
    previewSession && payload?.uid
      ? resolveCastleSiegeRole(previewSession.castleSiegeRoles, payload.uid)
      : null;

  return {
    previewSession,
    previewPremium,
    lookupLoading: query.isFetching || query.isPending,
    existingRole,
    existingCastleSiegeRole,
  };
}
