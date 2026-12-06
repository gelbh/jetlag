import { useCallback, useState } from "react";
import { resolvePlayerRole } from "../../domain/session/players/playerRole";
import type { AdminSessionSummary } from "../../services/admin/adminSessions";
import { setPremiumApiContext } from "../../services/core/auth/premiumApiContext";
import { joinRemoteSessionByCode } from "../../services/firestore/firestoreAnnotations";
import { JOIN_UNREAD_MESSAGE } from "../../services/firestore/sessions/join";
import { useSessionStore } from "../../state/sessionStore";
import { usePermanentAuthUser } from "../billing/usePermanentAuthUser";
import { useAppNavigate } from "../navigation/useAppNavigate";

interface UseAdminJoinSessionOptions {
  onRefresh?: (options?: { background?: boolean }) => void;
}

export function useAdminJoinSession(options: UseAdminJoinSessionOptions = {}) {
  const { onRefresh } = options;
  const navigate = useAppNavigate();
  const setSession = useSessionStore((state) => state.setSession);
  const { user } = usePermanentAuthUser();
  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const joinSession = useCallback(
    async (
      summary: Pick<AdminSessionSummary, "sessionId" | "code">,
      options: { navigate?: boolean } = {},
    ) => {
      const navigateToMap = options.navigate !== false;
      if (!user) {
        return false;
      }

      const uid = user.uid;
      const joinAsAdmin = async () => {
        const result = await joinRemoteSessionByCode(summary.code, uid, "admin");

        if (result.status === "missing") {
          setError("That session is no longer available.");
          onRefresh?.({ background: true });
          return false;
        }

        if (result.status === "ended") {
          setError("That session has ended.");
          onRefresh?.({ background: true });
          return false;
        }

        if (result.status === "incompatible") {
          setError("Your app version is older than the host's.");
          return false;
        }

        if (result.status === "unread") {
          setError(JOIN_UNREAD_MESSAGE);
          return false;
        }

        setSession(result.session, uid);
        const joinedRole = resolvePlayerRole(result.session.memberRoles, uid);
        if (joinedRole !== "admin") {
          setError("Couldn't join as admin monitor.");
          return false;
        }

        setPremiumApiContext(result.session);
        if (navigateToMap) {
          navigate("/map");
        }
        return true;
      };

      setJoiningCode(summary.code);
      setError(null);

      let joined = false;
      try {
        joined = await joinAsAdmin();
      } catch (joinError) {
        setError(joinError instanceof Error ? joinError.message : "Couldn't join as admin.");
      }
      setJoiningCode(null);
      return joined;
    },
    [navigate, onRefresh, setSession, user],
  );

  return {
    joinSession,
    joiningCode,
    error,
    setError,
  };
}
