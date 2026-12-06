import { useEffect, useRef, useState } from "react";
import { APP_VERSION } from "@/domain/device/changelog";
import type { SessionRecord } from "@/domain/map/annotations";
import { isCastleSiegeSession } from "@/domain/session/castleSiege/mode";
import type { CastleSiegeTeamRole } from "@/domain/session/castleSiege/teamRole";
import { JOIN_ERROR_HEAL_PROOF_INVALID } from "@/domain/session/join/joinErrorCopy";
import {
  type JoinFailureReason,
  type JoinFailureSource,
  joinFailureClass,
  joinFailureReason,
} from "@/domain/session/join/joinFailureReason";
import { isPlaceholderGameArea } from "@/domain/session/join/joinPreviewGameArea";
import type { JoinSessionFormValues } from "@/domain/session/join/joinSessionForm";
import { sessionVersionMismatchMessage } from "@/domain/session/meta/sessionVersion";
import {
  isJoinRequestExpired,
  type JoinRequestRole,
  type JoinRequestStatus,
  type RoleJoinRequest,
} from "@/domain/session/players/joinRequest";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import {
  isCastleSiegePasscodeRequired,
  isRolePasscodeRequired,
  joinRequiresCastleSiegePasscode,
  joinRequiresRolePasscode,
} from "@/domain/session/players/roleGates";
import { useSubmitLock } from "@/hooks/forms/useSubmitLock";
import { useAppNavigate } from "@/hooks/navigation/useAppNavigate";
import { useJoinSessionPreview } from "@/hooks/session/lifecycle/useJoinSessionPreview";
import { copyToClipboard } from "@/platform/copyToClipboard";
import { ANALYTICS_EVENTS, track } from "@/services/core/analytics/analytics";
import { setPremiumApiContext } from "@/services/core/auth/premiumApiContext";
import { ensureFreshAnonymousUser, isFirebaseConfigured } from "@/services/core/firebase/firebase";
import { retryAsync } from "@/services/core/network/retryAsync";
import { createLoadTask, type LoadTask } from "@/services/core/progress/loadTask";
import { withTimeout } from "@/services/core/withTimeout";
import {
  getRemoteSessionByIdFromServer,
  joinRemoteSessionByCode,
  waitForServerHiderRole,
} from "@/services/firestore/firestoreAnnotations";
import { JOIN_UNREAD_MESSAGE } from "@/services/firestore/sessions/join";
import { resolveSessionMatchingAreas } from "@/services/geo/matching/resolveSessionMatchingAreas";
import { listenOwnJoinRequest } from "@/services/session/lifecycle/joinRequestListen";
import {
  cancelRoleJoinRequest,
  mapJoinRequestError,
  ROLE_CODE_REQUIRED_COPY,
  requestRoleJoin,
} from "@/services/session/lifecycle/rolePasscodeLifecycle";
import { preloadCriticalGameAreaCaches } from "@/services/session/map/gameAreaPreload";
import { useSessionStore } from "@/state/sessionStore";

const VERIFY_SESSION_TIMEOUT_MS = 15_000;
const VERIFY_SESSION_TIMEOUT_MESSAGE =
  "Couldn't verify the session. Check your connection and try again.";

type PendingJoinRequest = {
  requestId: string;
  sessionId: string;
  role: JoinRequestRole;
  expiresAt: string;
};

async function fetchAcceptedJoinSession(
  request: PendingJoinRequest,
  uid: string,
): Promise<SessionRecord> {
  const joinedSession = await getRemoteSessionByIdFromServer(request.sessionId);
  if (!joinedSession) {
    throw new Error("Couldn't load the session after approval.");
  }
  if (request.role !== "hider") {
    return joinedSession;
  }
  const confirmed = await waitForServerHiderRole(joinedSession.id, uid);
  if (!confirmed || confirmed.memberRoles?.[uid] !== "hider") {
    throw new Error("Couldn't confirm your hider role. Wait a moment and try again.");
  }
  return confirmed;
}

function isJoinRequestRole(role: PlayerRole | string): role is JoinRequestRole {
  return (
    role === "seeker" ||
    role === "hider" ||
    role === "observer" ||
    role === "teamA" ||
    role === "teamB" ||
    role === "referee"
  );
}

export function waitingLeaderCopy(role: JoinRequestRole): string {
  switch (role) {
    case "seeker":
      return "Waiting for seeker leader…";
    case "hider":
      return "Waiting for hider leader…";
    case "observer":
      return "Waiting for host…";
    case "teamA":
      return "Waiting for Team A leader…";
    case "teamB":
      return "Waiting for Team B leader…";
    case "referee":
      return "Waiting for host…";
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

function joinRequestStatusMessage(status: JoinRequestStatus): string {
  switch (status) {
    case "declined":
      return "Your join request was declined.";
    case "expired":
      return "Your join request expired. Try again or use a role code.";
    case "cancelled":
      return "Join request cancelled.";
    case "accepted":
    case "pending":
      return "";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export type UseJoinSessionArgs = {
  code: string;
  playerRole: PlayerRole | null;
  castleSiegeRole?: CastleSiegeTeamRole | null;
  rolePasscode: string;
  onExistingRole?: (role: PlayerRole) => void;
  onExistingCastleSiegeRole?: (seat: CastleSiegeTeamRole) => void;
};

const JOIN_STAGES = {
  signIn: { kind: "fetch", label: "Signing in", historyKey: "session:sign-in" },
  join: { kind: "fetch", label: "Joining session", historyKey: "session:join" },
  hiderRole: { kind: "fetch", label: "Confirming hider role", historyKey: "session:hider-role" },
  openMap: { kind: "fetch", label: "Opening map", historyKey: "session:open-map" },
} as const;

export function useJoinSession({
  code,
  playerRole,
  castleSiegeRole,
  rolePasscode: _rolePasscode,
  onExistingRole,
  onExistingCastleSiegeRole,
}: UseJoinSessionArgs) {
  void _rolePasscode;
  const navigate = useAppNavigate();
  const session = useSessionStore((state) => state.session);
  const myUid = useSessionStore((state) => state.myUid);
  const setSession = useSessionStore((state) => state.setSession);
  const onExistingRoleRef = useRef(onExistingRole);
  const onExistingCastleSiegeRoleRef = useRef(onExistingCastleSiegeRole);
  const joinAttemptRef = useRef(0);

  const [error, setError] = useState<string | null>(null);
  const [roleCodeRequiredByServer, setRoleCodeRequiredByServer] = useState(false);
  const [roleCodeFocusToken, setRoleCodeFocusToken] = useState(0);
  const [roleCodeGateError, setRoleCodeGateError] = useState<string | null>(null);
  const roleCodeGateErrorRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [joinTask, setJoinTask] = useState<LoadTask | null>(null);
  const { isSubmitting, runLocked } = useSubmitLock();
  const joinBusy = loading || isSubmitting;
  const [pendingRequest, setPendingRequest] = useState<PendingJoinRequest | null>(null);
  const [requestBusy, setRequestBusy] = useState(false);

  const { previewSession, previewPremium, lookupLoading, existingRole, existingCastleSiegeRole } =
    useJoinSessionPreview(code);

  const castleSiegeJoin = isCastleSiegeSession(previewSession);
  const roleChosen = castleSiegeJoin ? castleSiegeRole != null : playerRole != null;
  const rolePasscodeOccupancyKnown = Boolean(
    previewSession && !isPlaceholderGameArea(previewSession.gameArea),
  );
  const needsRolePasscode = Boolean(
    previewSession &&
      roleChosen &&
      (roleCodeRequiredByServer ||
        (castleSiegeJoin
          ? castleSiegeRole != null &&
            joinRequiresCastleSiegePasscode(
              previewSession.castleSiegeRoles,
              castleSiegeRole,
              myUid ?? undefined,
              rolePasscodeOccupancyKnown,
            )
          : playerRole != null &&
            joinRequiresRolePasscode(
              previewSession.memberRoles,
              playerRole,
              myUid ?? undefined,
              rolePasscodeOccupancyKnown,
            ))),
  );
  const requestAccessRole: JoinRequestRole | null = !roleChosen
    ? null
    : castleSiegeJoin
      ? castleSiegeRole != null && isJoinRequestRole(castleSiegeRole)
        ? castleSiegeRole
        : null
      : playerRole != null && isJoinRequestRole(playerRole)
        ? playerRole
        : null;
  const canRequestAccess =
    Boolean(previewSession) && needsRolePasscode && requestAccessRole != null;
  const formBusy = joinBusy || requestBusy || pendingRequest != null;

  useEffect(() => {
    onExistingRoleRef.current = onExistingRole;
  }, [onExistingRole]);

  useEffect(() => {
    onExistingCastleSiegeRoleRef.current = onExistingCastleSiegeRole;
  }, [onExistingCastleSiegeRole]);

  useEffect(() => {
    roleCodeGateErrorRef.current = roleCodeGateError;
  }, [roleCodeGateError]);

  useEffect(() => {
    setRoleCodeRequiredByServer(false);
    const gateError = roleCodeGateErrorRef.current;
    if (gateError != null) {
      setError((prev) => (prev === gateError ? null : prev));
    }
    setRoleCodeGateError(null);
  }, [playerRole, castleSiegeRole, code]);

  useEffect(() => {
    if (!existingRole) {
      return;
    }
    onExistingRoleRef.current?.(existingRole);
  }, [existingRole]);

  useEffect(() => {
    if (!existingCastleSiegeRole) {
      return;
    }
    onExistingCastleSiegeRoleRef.current?.(existingCastleSiegeRole);
  }, [existingCastleSiegeRole]);

  useEffect(() => {
    if (!pendingRequest) {
      return;
    }

    let cancelled = false;
    let accepting = false;

    const finishTerminal = (status: JoinRequestStatus) => {
      if (cancelled || accepting) {
        return;
      }
      setPendingRequest(null);
      setRequestBusy(false);
      const message = joinRequestStatusMessage(status);
      if (message) {
        setError(message);
      }
    };

    const completeAcceptedJoin = async () => {
      if (cancelled || accepting) {
        return;
      }
      accepting = true;
      setLoading(true);
      setError(null);

      try {
        const user = await retryAsync(() => ensureFreshAnonymousUser());
        const joinedSession = await fetchAcceptedJoinSession(pendingRequest, user.uid);

        const joinedRole = pendingRequest.role;
        setPendingRequest(null);
        setSession(joinedSession, user.uid);
        setPremiumApiContext(joinedSession);
        track(ANALYTICS_EVENTS.session_joined, {
          role: joinedRole,
          gameId: joinedSession.id,
        });
        if (joinedSession.gameArea) {
          void (async () => {
            const matchingAreas = await resolveSessionMatchingAreas(joinedSession);
            void preloadCriticalGameAreaCaches(
              joinedSession.gameArea!,
              matchingAreas,
              joinedSession.regionPackId,
            );
          })();
        }
        navigate("/map");
      } catch (nextError) {
        setPendingRequest(null);
        setError(nextError instanceof Error ? nextError.message : "Couldn't join that session.");
      }
      setLoading(false);
      setRequestBusy(false);
    };

    const handleRequestUpdate = (request: RoleJoinRequest | null) => {
      if (cancelled || !request) {
        return;
      }

      if (request.status === "accepted") {
        void completeAcceptedJoin();
        return;
      }

      if (
        request.status === "declined" ||
        request.status === "cancelled" ||
        request.status === "expired" ||
        isJoinRequestExpired(request, Date.now())
      ) {
        finishTerminal(request.status === "pending" ? "expired" : request.status);
      }
    };

    const unsubscribe = listenOwnJoinRequest(
      pendingRequest.sessionId,
      pendingRequest.requestId,
      handleRequestUpdate,
      (listenError) => {
        if (cancelled) {
          return;
        }
        setPendingRequest(null);
        setRequestBusy(false);
        setError(listenError.message || "Couldn't watch join request.");
      },
    );

    const expiryTimestamp = Date.parse(pendingRequest.expiresAt);
    const expiresInMs = Number.isFinite(expiryTimestamp)
      ? expiryTimestamp - Date.now()
      : Number.MAX_SAFE_INTEGER;
    const MAX_TIMEOUT_MS = 2_147_483_647;
    let expiryTimer: number | undefined;

    if (Number.isFinite(expiresInMs) && expiresInMs > 0 && expiresInMs <= MAX_TIMEOUT_MS) {
      expiryTimer = window.setTimeout(() => {
        if (!cancelled && !accepting) {
          void cancelRoleJoinRequest(pendingRequest.sessionId, pendingRequest.requestId).catch(
            () => {},
          );
        }
        finishTerminal("expired");
      }, expiresInMs);
    }

    return () => {
      if (!accepting) {
        cancelled = true;
      }
      unsubscribe();
      if (expiryTimer !== undefined) {
        window.clearTimeout(expiryTimer);
      }
    };
  }, [navigate, pendingRequest, setSession]);

  const enterJoinedSession = async (
    joinedSession: SessionRecord,
    uid: string,
    role: PlayerRole,
    rolePasscodeMinted?: string,
  ) => {
    if (rolePasscodeMinted) {
      const copied = await copyToClipboard(rolePasscodeMinted);
      window.alert(
        copied
          ? `You're first on this side. Role code ${rolePasscodeMinted} was copied - share it with teammates.`
          : `You're first on this side. Your role code is ${rolePasscodeMinted} - share it with teammates.`,
      );
    }

    setSession(joinedSession, uid);
    setPremiumApiContext(joinedSession);
    track(ANALYTICS_EVENTS.session_joined, { role, gameId: joinedSession.id });
    if (joinedSession.gameArea) {
      void (async () => {
        const matchingAreas = await resolveSessionMatchingAreas(joinedSession);
        void preloadCriticalGameAreaCaches(
          joinedSession.gameArea!,
          matchingAreas,
          joinedSession.regionPackId,
        );
      })();
    }
    navigate("/map");
  };

  const trackJoinFailed = (
    role: PlayerRole,
    reason: JoinFailureReason,
    source: JoinFailureSource,
    extras?: {
      hostVersion?: string;
      joinStage?: "sign_in" | "join" | "hider_role" | "open_map";
    },
  ) => {
    const hostVersion = extras?.hostVersion ?? previewSession?.hostAppVersion;
    track(ANALYTICS_EVENTS.join_failed, {
      role,
      reason,
      failureClass: joinFailureClass(reason),
      source,
      clientVersion: APP_VERSION,
      ...(hostVersion ? { hostVersion } : {}),
      ...(extras?.joinStage ? { joinStage: extras.joinStage } : {}),
      ...(previewSession?.id ? { gameId: previewSession.id } : {}),
    });
  };

  const runJoin = (values: JoinSessionFormValues) =>
    void runLocked(async () => {
      const attempt = ++joinAttemptRef.current;
      const isCurrent = () => joinAttemptRef.current === attempt;
      const normalized = values.code;
      // Per-submit: `settled` gates only the join_failed track call, so each submit emits at most
      // one join_failed. The user-visible error is always shown.
      let settled = false;
      // Set once the join succeeded: a client timeout that fires while the session is being entered must not show copy or track.
      let claimed = false;
      let activeJoinStage: "sign_in" | "join" | "hider_role" | "open_map" | undefined;
      let joinedHostVersion: string | undefined;
      const fail = (
        message: string,
        role: PlayerRole,
        reason: JoinFailureReason,
        source: JoinFailureSource,
        extras?: { hostVersion?: string },
      ) => {
        setError(message);
        if (reason === "role_code_required" || reason === "wrong_role_code") {
          setRoleCodeRequiredByServer(true);
          setRoleCodeGateError(message);
          setRoleCodeFocusToken((token) => token + 1);
        } else {
          setRoleCodeGateError(null);
        }
        if (settled) {
          return;
        }
        settled = true;
        trackJoinFailed(role, reason, source, {
          hostVersion: extras?.hostVersion ?? joinedHostVersion,
          ...(activeJoinStage ? { joinStage: activeJoinStage } : {}),
        });
      };
      const joiningCastleSiege = isCastleSiegeSession(previewSession);
      let selectedSeat: CastleSiegeTeamRole | undefined;
      let selectedRole: PlayerRole;
      if (joiningCastleSiege) {
        if (values.castleSiegeRole == null) {
          fail("Choose a Castle Siege seat.", "observer", "other", "client");
          return;
        }
        selectedSeat = values.castleSiegeRole;
        selectedRole = "observer";
      } else {
        if (values.playerRole == null) {
          fail("Choose your side.", "seeker", "other", "client");
          return;
        }
        selectedRole = values.playerRole;
      }
      const joinAnalyticsRole: PlayerRole = joiningCastleSiege
        ? selectedSeat === "referee" || selectedSeat === "observer"
          ? "observer"
          : "seeker"
        : selectedRole;
      if (
        !values.rolePasscode &&
        (roleCodeRequiredByServer ||
          (joiningCastleSiege
            ? selectedSeat != null &&
              existingCastleSiegeRole !== selectedSeat &&
              isCastleSiegePasscodeRequired(previewSession, selectedSeat, myUid ?? undefined)
            : existingRole !== selectedRole &&
              isRolePasscodeRequired(previewSession, selectedRole, myUid ?? undefined)))
      ) {
        fail(ROLE_CODE_REQUIRED_COPY, joinAnalyticsRole, "role_code_required", "client_gate");
        return;
      }
      setLoading(true);
      setError(null);
      setRoleCodeGateError(null);
      const task = createLoadTask({ label: "Joining session", cancellable: false });
      const signInStage = task.stage(JOIN_STAGES.signIn);
      const joinStage = task.stage(JOIN_STAGES.join);
      const roleStage =
        !joiningCastleSiege && selectedRole === "hider"
          ? task.stage(JOIN_STAGES.hiderRole)
          : undefined;
      const openStage = task.stage(JOIN_STAGES.openMap);
      setJoinTask(task);

      try {
        if (!isFirebaseConfigured()) {
          fail(
            "Firebase is not configured. Create a local session instead.",
            selectedRole,
            "other",
            "client",
          );
        } else {
          await withTimeout(
            (async () => {
              activeJoinStage = "sign_in";
              signInStage.start();
              const user = await retryAsync(() => ensureFreshAnonymousUser());
              signInStage.finish();
              activeJoinStage = "join";
              joinStage.start();
              const membershipRole = joiningCastleSiege ? "observer" : selectedRole;
              const freshJoinOptions: {
                rolePasscode: string | undefined;
                castleSiegeRole?: CastleSiegeTeamRole;
              } = {
                rolePasscode: values.rolePasscode || undefined,
                castleSiegeRole: joiningCastleSiege ? selectedSeat : undefined,
              };
              const returningMemberUid = session?.code === normalized ? myUid : null;
              const joinWith = (
                options: typeof freshJoinOptions & {
                  returningMemberUid?: string;
                  persistedMyUid?: string;
                },
              ) =>
                retryAsync(() =>
                  joinRemoteSessionByCode(
                    normalized,
                    user.uid,
                    membershipRole,
                    APP_VERSION,
                    options,
                  ),
                );
              let result: Awaited<ReturnType<typeof joinWith>>;
              try {
                result = await joinWith(
                  returningMemberUid
                    ? {
                        ...freshJoinOptions,
                        returningMemberUid,
                        persistedMyUid: returningMemberUid,
                      }
                    : freshJoinOptions,
                );
              } catch (joinError) {
                const proofRejected =
                  joinError instanceof Error && joinError.message === JOIN_ERROR_HEAL_PROOF_INVALID;
                if (!returningMemberUid || !proofRejected) {
                  throw joinError;
                }
                // This device lost the secret for its seat; a fresh join takes a new seat instead.
                result = await joinWith(freshJoinOptions);
              }
              if (result.status === "missing") {
                if (!isCurrent()) {
                  return;
                }
                fail("No session found for that code.", selectedRole, "session_missing", "server");
                return;
              }

              if (result.status === "ended") {
                if (!isCurrent()) {
                  return;
                }
                fail(
                  "That session has ended. Ask the host for a new code.",
                  selectedRole,
                  "session_ended",
                  "server",
                );
                return;
              }

              if (result.status === "incompatible") {
                if (!isCurrent()) {
                  return;
                }
                fail(
                  sessionVersionMismatchMessage(result.hostVersion, APP_VERSION),
                  selectedRole,
                  "version_mismatch",
                  "server",
                  { hostVersion: result.hostVersion },
                );
                return;
              }

              if (result.status === "unread") {
                if (!isCurrent()) {
                  return;
                }
                fail(JOIN_UNREAD_MESSAGE, selectedRole, "other", "server");
                return;
              }

              joinStage.finish();
              let joinedSession = result.session;
              joinedHostVersion = joinedSession.hostAppVersion;
              if (!joiningCastleSiege && selectedRole === "hider") {
                activeJoinStage = "hider_role";
                roleStage?.start();
                const confirmed = await waitForServerHiderRole(joinedSession.id, user.uid);
                roleStage?.finish();
                if (!confirmed || confirmed.memberRoles?.[user.uid] !== "hider") {
                  if (!isCurrent()) {
                    return;
                  }
                  fail(
                    "Couldn't confirm your hider role. Wait a moment and try again.",
                    selectedRole,
                    "other",
                    "server",
                  );
                  return;
                }
                joinedSession = confirmed;
                joinedHostVersion = joinedSession.hostAppVersion ?? joinedHostVersion;
              }

              // A late success after the client timeout still enters the session: the server
              // already joined the player. Clear the timeout copy before navigating. A newer
              // submit owns the form state, so a superseded attempt must not touch it.
              if (!isCurrent()) {
                return;
              }
              settled = true;
              claimed = true;
              setError(null);
              setRoleCodeGateError(null);
              activeJoinStage = "open_map";
              openStage.start();
              await enterJoinedSession(
                joinedSession,
                user.uid,
                membershipRole,
                result.rolePasscode,
              );
            })(),
            VERIFY_SESSION_TIMEOUT_MS,
            VERIFY_SESSION_TIMEOUT_MESSAGE,
          );
        }
      } catch (nextError) {
        const isVerifyTimeout =
          nextError instanceof Error && nextError.message === VERIFY_SESSION_TIMEOUT_MESSAGE;
        // A timeout after the join was claimed means the timer fired while enterJoinedSession
        // was still running. The join succeeded, so show nothing and track nothing.
        if (!(claimed && isVerifyTimeout)) {
          const reason: JoinFailureReason = isVerifyTimeout
            ? "timeout"
            : joinFailureReason(nextError);
          fail(
            nextError instanceof Error ? nextError.message : "Couldn't join that session.",
            selectedRole,
            reason,
            isVerifyTimeout ? "client" : "server",
          );
        }
      }
      // Only a claimed join is a timed success; every other exit failed.
      if (claimed) {
        task.complete();
      } else {
        task.fail();
      }
      setLoading(false);
    });

  const onJoinValidationError = (message: string) => {
    setError(message);
    setRoleCodeGateError(null);
  };

  const clearRoleCodeGateFeedback = () => {
    setError((prev) => (roleCodeGateError != null && prev === roleCodeGateError ? null : prev));
    setRoleCodeGateError(null);
  };

  const handleRequestAccess = () =>
    void runLocked(async () => {
      if (!previewSession || requestAccessRole == null) {
        return;
      }

      setRequestBusy(true);
      setError(null);
      setRoleCodeGateError(null);

      try {
        if (!isFirebaseConfigured()) {
          setError("Firebase is not configured. Create a local session instead.");
        } else {
          await ensureFreshAnonymousUser();
          const result = await requestRoleJoin(previewSession.id, requestAccessRole);
          setPendingRequest({
            requestId: result.requestId,
            sessionId: previewSession.id,
            role: requestAccessRole,
            expiresAt: result.expiresAt,
          });
        }
      } catch (nextError) {
        setError(mapJoinRequestError(nextError));
      }
      setRequestBusy(false);
    });

  const handleCancelRequest = () =>
    void runLocked(async () => {
      if (!pendingRequest) {
        return;
      }

      setRequestBusy(true);
      setError(null);

      try {
        await cancelRoleJoinRequest(pendingRequest.sessionId, pendingRequest.requestId);
        setPendingRequest(null);
        setError("Join request cancelled.");
      } catch (nextError) {
        setError(mapJoinRequestError(nextError));
      }
      setRequestBusy(false);
    });

  return {
    previewSession,
    previewPremium,
    lookupLoading,
    existingRole,
    existingCastleSiegeRole,
    castleSiegeJoin,
    needsRolePasscode,
    rolePasscodeOccupancyKnown,
    canRequestAccess,
    error,
    roleCodeFocusToken,
    roleCodeGateError,
    setError,
    loading,
    joinBusy,
    joinTask,
    requestBusy,
    formBusy,
    pendingRequest,
    runJoin,
    onJoinValidationError,
    clearRoleCodeGateFeedback,
    handleRequestAccess,
    handleCancelRequest,
    waitingLeaderCopy,
  };
}
