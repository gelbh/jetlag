import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionRecord } from "../../domain/map/annotations";
import {
  isJoinRequestExpired,
  type RoleJoinRequest,
} from "../../domain/session/players/joinRequest";
import { ledJoinRequestRoles, type RoleGates } from "../../domain/session/players/roleGates";
import { listenLeaderJoinRequests } from "../../services/session/lifecycle/joinRequestListen";
import {
  mapLeaderJoinResolveError,
  resolveRoleJoinRequest,
} from "../../services/session/lifecycle/rolePasscodeLifecycle";

const LOCAL_SESSION_ID = "local";

interface UseLeaderJoinRequestsParams {
  sessionId: string | null | undefined;
  roleGates?: RoleGates | null;
  myUid: string | undefined;
  isHost: boolean;
  mode?: SessionRecord["mode"];
}

export function useLeaderJoinRequests({
  sessionId,
  roleGates,
  myUid,
  isHost,
  mode,
}: UseLeaderJoinRequestsParams) {
  const [requests, setRequests] = useState<RoleJoinRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const roles = useMemo(
    () => ledJoinRequestRoles({ roleGates, myUid, isHost, mode }),
    [isHost, mode, myUid, roleGates],
  );

  const enabled = Boolean(sessionId) && sessionId !== LOCAL_SESSION_ID && roles.length > 0;

  useEffect(() => {
    if (!enabled || !sessionId) {
      return;
    }

    return listenLeaderJoinRequests(sessionId, roles, setRequests, () => {
      setRequests([]);
    });
  }, [enabled, roles, sessionId]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [enabled]);

  const pendingRequest = useMemo(() => {
    const activeRequests = enabled ? requests : [];
    return (
      activeRequests.find(
        (request) => request.status === "pending" && !isJoinRequestExpired(request, nowMs),
      ) ?? null
    );
  }, [enabled, nowMs, requests]);

  const resolve = useCallback(
    async (decision: "accept" | "decline") => {
      if (!sessionId || !pendingRequest || busy) {
        return;
      }

      setBusy(true);
      setResolveError(null);
      try {
        await resolveRoleJoinRequest(sessionId, pendingRequest.id, decision);
      } catch (error) {
        setResolveError(mapLeaderJoinResolveError(error));
      }
      setBusy(false);
    },
    [busy, pendingRequest, sessionId],
  );

  const handleAcceptJoinRequest = useCallback(() => {
    void resolve("accept");
  }, [resolve]);

  const handleDeclineJoinRequest = useCallback(() => {
    void resolve("decline");
  }, [resolve]);

  return {
    pendingJoinRequest: pendingRequest,
    joinRequestBusy: busy,
    joinRequestError: resolveError,
    handleAcceptJoinRequest,
    handleDeclineJoinRequest,
  };
}
