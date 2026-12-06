import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "@/domain/device/changelog";
import type { SessionRecord } from "@/domain/map/annotations";
import type { CastleSiegeTeamRole } from "@/domain/session/castleSiege/teamRole";
import { JOIN_PREVIEW_PLACEHOLDER_AREA } from "@/domain/session/join/joinPreviewGameArea";
import type { JoinSessionFormValues } from "@/domain/session/join/joinSessionForm";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import { createTestRemoteSession } from "@/test/fixtures/sessions";

function joinFailedProps<T extends Record<string, unknown>>(props: T) {
  return { ...props, clientVersion: APP_VERSION };
}

type JoinSessionPreviewState = {
  previewSession: SessionRecord | null;
  previewPremium: boolean;
  lookupLoading: boolean;
  existingRole: PlayerRole | null;
  existingCastleSiegeRole: CastleSiegeTeamRole | null;
};

const navigate = vi.fn();
const setSession = vi.fn();
const mockIsFirebaseConfigured = vi.fn(() => true);
const mockEnsureFreshAnonymousUser = vi.fn(async () => ({ uid: "u1" }));
const mockJoinRemoteSessionByCode = vi.fn();
const mockRequestRoleJoin = vi.fn();
const mockCancelRoleJoinRequest = vi.fn();
const mockListenOwnJoinRequest = vi.fn(() => () => undefined);
const mockTrack = vi.fn();
const storeState: { session: { code: string } | null; myUid: string | null } = {
  session: null,
  myUid: null,
};
const mockUseJoinSessionPreview = vi.fn(
  (): JoinSessionPreviewState => ({
    previewSession: null,
    previewPremium: false,
    lookupLoading: false,
    existingRole: null,
    existingCastleSiegeRole: null,
  }),
);

vi.mock("@/hooks/navigation/useAppNavigate", () => ({
  useAppNavigate: () => navigate,
}));

vi.mock("@/state/sessionStore", () => ({
  useSessionStore: (sel: (s: unknown) => unknown) =>
    sel({
      session: storeState.session,
      myUid: storeState.myUid,
      setSession,
    }),
}));

vi.mock("@/services/core/firebase/firebase", () => ({
  isFirebaseConfigured: () => mockIsFirebaseConfigured(),
  ensureFreshAnonymousUser: (...args: unknown[]) => mockEnsureFreshAnonymousUser(...(args as [])),
}));

vi.mock("@/services/firestore/firestoreAnnotations", () => ({
  joinRemoteSessionByCode: (...args: unknown[]) => mockJoinRemoteSessionByCode(...(args as [])),
  waitForServerHiderRole: vi.fn(),
  getRemoteSessionByIdFromServer: vi.fn(),
  lookupRemoteSessionByCode: vi.fn(),
}));

vi.mock("@/hooks/session/lifecycle/useJoinSessionPreview", () => ({
  useJoinSessionPreview: (...args: unknown[]) => mockUseJoinSessionPreview(...(args as [])),
}));

vi.mock("@/services/session/lifecycle/rolePasscodeLifecycle", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/session/lifecycle/rolePasscodeLifecycle")
  >("@/services/session/lifecycle/rolePasscodeLifecycle");
  return {
    ...actual,
    requestRoleJoin: (...args: unknown[]) => mockRequestRoleJoin(...(args as [])),
    cancelRoleJoinRequest: (...args: unknown[]) => mockCancelRoleJoinRequest(...(args as [])),
  };
});

vi.mock("@/services/session/lifecycle/joinRequestListen", () => ({
  listenOwnJoinRequest: (...args: unknown[]) => mockListenOwnJoinRequest(...(args as [])),
}));

const mockCopyToClipboard = vi.fn(async () => true);

vi.mock("@/platform/copyToClipboard", () => ({
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...(args as [])),
}));

vi.mock("@/services/core/analytics/analytics", () => ({
  ANALYTICS_EVENTS: { session_joined: "session_joined", join_failed: "join_failed" },
  track: (...args: unknown[]) => mockTrack(...args),
}));

vi.mock("@/services/core/auth/premiumApiContext", () => ({
  setPremiumApiContext: vi.fn(),
}));

vi.mock("@/services/session/map/gameAreaPreload", () => ({
  preloadCriticalGameAreaCaches: vi.fn(),
}));

vi.mock("@/services/geo/matching/resolveSessionMatchingAreas", () => ({
  resolveSessionMatchingAreas: vi.fn(async () => []),
}));

import { JOIN_ERROR_HEAL_PROOF_INVALID } from "@/domain/session/join/joinErrorCopy";
import { useJoinSession } from "./useJoinSession";

const joinValues: JoinSessionFormValues = {
  code: "ABCD",
  playerRole: "seeker",
  rolePasscode: "",
};

describe("useJoinSession", () => {
  beforeEach(() => {
    navigate.mockClear();
    setSession.mockClear();
    storeState.session = null;
    storeState.myUid = null;
    mockIsFirebaseConfigured.mockReturnValue(true);
    mockEnsureFreshAnonymousUser.mockResolvedValue({ uid: "u1" });
    mockJoinRemoteSessionByCode.mockReset();
    mockRequestRoleJoin.mockReset();
    mockCancelRoleJoinRequest.mockReset();
    mockTrack.mockClear();
    mockListenOwnJoinRequest.mockClear();
    mockListenOwnJoinRequest.mockReturnValue(() => undefined);
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: null,
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
      existingCastleSiegeRole: null,
    });
  });

  it("uses joinRequiresCastleSiegePasscode for CS needsRolePasscode", () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        mode: "castleSiege",
        castleSiegeRoles: { host: "teamA" },
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
      existingCastleSiegeRole: null,
    });

    const { result } = renderHook(() =>
      useJoinSession({
        code: "ABCD",
        playerRole: "observer",
        castleSiegeRole: "teamA",
        rolePasscode: "",
      }),
    );

    expect(result.current.castleSiegeJoin).toBe(true);
    expect(result.current.needsRolePasscode).toBe(true);
  });

  it("joins a Castle Siege session with castleSiegeRole on the callable path", async () => {
    const session = createTestRemoteSession({
      code: "ABCD",
      mode: "castleSiege",
      castleSiegeRoles: { host: "teamA" },
    });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: session,
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
      existingCastleSiegeRole: null,
    });
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session,
    });

    const { result } = renderHook(() =>
      useJoinSession({
        code: "ABCD",
        playerRole: "hider",
        castleSiegeRole: "teamB",
        rolePasscode: "WXYZ",
      }),
    );

    await act(async () => {
      result.current.runJoin({
        code: "ABCD",
        playerRole: "hider",
        castleSiegeRole: "teamB",
        rolePasscode: "WXYZ",
      });
    });

    await waitFor(() => {
      expect(mockJoinRemoteSessionByCode).toHaveBeenCalledWith(
        "ABCD",
        "u1",
        "observer",
        expect.any(String),
        expect.objectContaining({ castleSiegeRole: "teamB", rolePasscode: "WXYZ" }),
      );
    });
  });

  it("joins a remote session and navigates to map", async () => {
    const session = createTestRemoteSession({ code: "ABCD" });
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session,
    });

    const { result } = renderHook(() =>
      useJoinSession({
        code: "ABCD",
        playerRole: "seeker",
        rolePasscode: "",
      }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(setSession).toHaveBeenCalledWith(session, "u1");
      expect(navigate).toHaveBeenCalledWith("/map");
    });
    expect(result.current.error).toBeNull();
    // A claimed join is the only outcome recorded as a successful, timed task.
    await waitFor(() => expect(result.current.joinTask?.getSnapshot().status).toBe("done"));
  });

  it("sets error when firebase is not configured", async () => {
    mockIsFirebaseConfigured.mockReturnValue(false);

    const { result } = renderHook(() =>
      useJoinSession({
        code: "ABCD",
        playerRole: "seeker",
        rolePasscode: "",
      }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toMatch(/firebase is not configured/i);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "other",
        failureClass: "other",
        source: "client",
      }),
    );
  });

  it("does not track join_failed on a successful join", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session: createTestRemoteSession({ code: "ABCD" }),
    });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/map");
    });
    expect(mockTrack).not.toHaveBeenCalledWith("join_failed", expect.anything());
  });

  describe("when verification outlives the client timeout", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("emits one join_failed with reason timeout and ignores the late missing result", async () => {
      vi.useFakeTimers();
      let resolveJoin!: (value: { status: "missing" }) => void;
      mockJoinRemoteSessionByCode.mockReturnValue(
        new Promise<{ status: "missing" }>((resolve) => {
          resolveJoin = resolve;
        }),
      );

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(15_000);
      });

      expect(result.current.error).toBe(
        "Couldn't verify the session. Check your connection and try again.",
      );
      expect(mockTrack).toHaveBeenCalledTimes(1);
      expect(mockTrack).toHaveBeenCalledWith(
        "join_failed",
        joinFailedProps({
          role: "seeker",
          reason: "timeout",
          failureClass: "transport",
          source: "client",
          joinStage: "join",
        }),
      );

      await act(async () => {
        resolveJoin({ status: "missing" });
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(mockTrack).toHaveBeenCalledTimes(1);
      expect(result.current.error).toBe("No session found for that code.");
      expect(navigate).not.toHaveBeenCalled();
    });

    it("emits join_failed with joinStage sign_in when sign-in outlives the client timeout", async () => {
      vi.useFakeTimers();
      let resolveSignIn!: (value: { uid: string }) => void;
      mockEnsureFreshAnonymousUser.mockReturnValueOnce(
        new Promise<{ uid: string }>((resolve) => {
          resolveSignIn = resolve;
        }),
      );

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(15_000);
      });

      expect(result.current.error).toBe(
        "Couldn't verify the session. Check your connection and try again.",
      );
      expect(mockTrack).toHaveBeenCalledTimes(1);
      expect(mockTrack).toHaveBeenCalledWith(
        "join_failed",
        joinFailedProps({
          role: "seeker",
          reason: "timeout",
          failureClass: "transport",
          source: "client",
          joinStage: "sign_in",
        }),
      );
      expect(mockJoinRemoteSessionByCode).not.toHaveBeenCalled();

      await act(async () => {
        resolveSignIn({ uid: "u1" });
        await vi.advanceTimersByTimeAsync(0);
      });

      // Late sign-in after the client timeout may continue the underlying join; do not
      // emit a second join_failed for that attempt.
      expect(mockTrack).toHaveBeenCalledTimes(1);
    });

    it("ignores a late success from a superseded attempt when a newer submit has settled", async () => {
      vi.useFakeTimers();
      const session = createTestRemoteSession({ code: "ABCD" });
      let resolveFirst!: (value: { status: "joined"; session: typeof session }) => void;
      mockJoinRemoteSessionByCode
        .mockReturnValueOnce(
          new Promise<{ status: "joined"; session: typeof session }>((resolve) => {
            resolveFirst = resolve;
          }),
        )
        .mockResolvedValueOnce({ status: "missing" });

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(15_000);
      });

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(result.current.error).toBe("No session found for that code.");

      await act(async () => {
        resolveFirst({ status: "joined", session });
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(setSession).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(result.current.error).toBe("No session found for that code.");
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
        [
          "join_failed",
          joinFailedProps({
            role: "seeker",
            reason: "timeout",
            failureClass: "transport",
            source: "client",
            joinStage: "join",
          }),
        ],
        [
          "join_failed",
          joinFailedProps({
            role: "seeker",
            reason: "session_missing",
            failureClass: "other",
            source: "server",
            joinStage: "join",
          }),
        ],
      ]);
    });

    it("does not show the timeout copy when the timer fires during enterJoinedSession", async () => {
      vi.useFakeTimers();
      const session = createTestRemoteSession({ code: "ABCD" });
      mockJoinRemoteSessionByCode.mockResolvedValue({
        status: "joined",
        session,
        rolePasscode: "9999",
      });
      let resolveCopy!: (value: boolean) => void;
      mockCopyToClipboard.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveCopy = resolve;
        }),
      );
      const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => undefined);

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(15_000);
      });

      expect(result.current.error).toBeNull();
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([]);

      await act(async () => {
        resolveCopy(true);
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(setSession).toHaveBeenCalledWith(session, "u1");
      expect(navigate).toHaveBeenCalledWith("/map");
      expect(result.current.error).toBeNull();
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([]);
      alertSpy.mockRestore();
    });

    it("enters the joined session when the late join succeeds, clearing the timeout error", async () => {
      vi.useFakeTimers();
      const session = createTestRemoteSession({ code: "ABCD" });
      let resolveJoin!: (value: { status: "joined"; session: typeof session }) => void;
      mockJoinRemoteSessionByCode.mockReturnValue(
        new Promise<{ status: "joined"; session: typeof session }>((resolve) => {
          resolveJoin = resolve;
        }),
      );

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
        await vi.advanceTimersByTimeAsync(15_000);
      });

      expect(result.current.error).toBe(
        "Couldn't verify the session. Check your connection and try again.",
      );

      await act(async () => {
        resolveJoin({ status: "joined", session });
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(setSession).toHaveBeenCalledWith(session, "u1");
      expect(navigate).toHaveBeenCalledWith("/map");
      expect(result.current.error).toBeNull();
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
        [
          "join_failed",
          joinFailedProps({
            role: "seeker",
            reason: "timeout",
            failureClass: "transport",
            source: "client",
            joinStage: "join",
          }),
        ],
      ]);
    });
  });

  it("shows an error thrown after a successful join is claimed, without tracking join_failed", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session: createTestRemoteSession({ code: "ABCD" }),
    });
    setSession.mockImplementationOnce(() => {
      throw new Error("Couldn't save the session locally.");
    });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Couldn't save the session locally.");
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalledWith("join_failed", expect.anything());
  });

  it("tracks join_failed with reason other when the hider role is not confirmed", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session: createTestRemoteSession({ code: "ABCD", hostAppVersion: "2.0.0" }),
    });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "hider", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin({ ...joinValues, playerRole: "hider" });
    });

    await waitFor(() => {
      expect(result.current.error).toBe(
        "Couldn't confirm your hider role. Wait a moment and try again.",
      );
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "hider",
        reason: "other",
        failureClass: "other",
        source: "server",
        joinStage: "hider_role",
        hostVersion: "2.0.0",
      }),
    );
  });

  it("requests access then cancels pending request", async () => {
    const session = createTestRemoteSession({
      code: "ABCD",
      id: "sess-1",
      memberRoles: { leader: "seeker" },
    });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: session,
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockRequestRoleJoin.mockResolvedValue({
      requestId: "req-1",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    mockCancelRoleJoinRequest.mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useJoinSession({
        code: "ABCD",
        playerRole: "seeker",
        rolePasscode: "",
      }),
    );

    expect(result.current.canRequestAccess).toBe(true);

    await act(async () => {
      result.current.handleRequestAccess();
    });

    await waitFor(() => {
      expect(result.current.pendingRequest).toEqual(
        expect.objectContaining({
          requestId: "req-1",
          sessionId: "sess-1",
          role: "seeker",
        }),
      );
    });

    await act(async () => {
      result.current.handleCancelRequest();
    });

    await waitFor(() => {
      expect(mockCancelRoleJoinRequest).toHaveBeenCalledWith("sess-1", "req-1");
      expect(result.current.pendingRequest).toBeNull();
      expect(result.current.error).toBe("Join request cancelled.");
    });
  });

  it("blocks a blank role code when the chosen side is occupied", async () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        id: "sess-1",
        memberRoles: { leader: "seeker" },
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session: createTestRemoteSession({ code: "ABCD" }),
    });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Enter the role code for that side.");
    });
    expect(mockJoinRemoteSessionByCode).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("lets a blank role code through when occupancy is unknown", async () => {
    const session = createTestRemoteSession({ code: "ABCD" });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "joined", session });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    expect(result.current.rolePasscodeOccupancyKnown).toBe(false);

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/map");
    });
    expect(mockJoinRemoteSessionByCode).toHaveBeenCalledOnce();
  });

  it("lets a returning member on the same side through without a code", async () => {
    const session = createTestRemoteSession({ code: "ABCD" });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        memberRoles: { leader: "seeker", u1: "seeker" },
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: "seeker",
    } as never);
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "joined", session });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/map");
    });
  });

  it("tracks join_failed with role_code_required when the server rejects a blank code", async () => {
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Enter the role code for that side.", {
        cause: Object.assign(new Error("Role code is required."), {
          code: "functions/invalid-argument",
        }),
      }),
    );

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Enter the role code for that side.");
    });
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "role_code_required",
        failureClass: "expected_gate",
        source: "server",
        joinStage: "join",
      }),
    );
  });

  it("tracks join_failed with wrong_role_code as user_reject from the server", async () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Wrong role code.", {
        cause: Object.assign(new Error("Wrong role code. [403]"), {
          code: "functions/permission-denied",
        }),
      }),
    );

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "WXYZ" }),
    );

    await act(async () => {
      result.current.runJoin({ ...joinValues, rolePasscode: "WXYZ" });
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Wrong role code.");
    });
    expect(result.current.roleCodeGateError).toBe("Wrong role code.");
    expect(result.current.needsRolePasscode).toBe(true);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "wrong_role_code",
        failureClass: "user_reject",
        source: "server",
        joinStage: "join",
        gameId: "remote-session-1",
      }),
    );
  });

  it("tracks callable deadline-exceeded as timeout with source server", async () => {
    mockJoinRemoteSessionByCode.mockRejectedValue(
      Object.assign(new Error("deadline-exceeded"), {
        code: "functions/deadline-exceeded",
      }),
    );

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("deadline-exceeded");
    });
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "timeout",
        failureClass: "transport",
        source: "server",
        joinStage: "join",
      }),
    );
  });

  it("shows role passcode after server requires it when occupancy is unknown", async () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Enter the role code for that side.", {
        cause: Object.assign(new Error("Role code is required."), {
          code: "functions/invalid-argument",
        }),
      }),
    );

    const { result, rerender } = renderHook(
      ({ role }: { role: PlayerRole }) =>
        useJoinSession({ code: "ABCD", playerRole: role, rolePasscode: "" }),
      { initialProps: { role: "seeker" as PlayerRole } },
    );

    expect(result.current.needsRolePasscode).toBe(false);

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Enter the role code for that side.");
    });
    expect(result.current.needsRolePasscode).toBe(true);
    expect(result.current.canRequestAccess).toBe(true);
    expect(result.current.roleCodeGateError).toBe("Enter the role code for that side.");

    act(() => {
      result.current.clearRoleCodeGateFeedback();
    });
    expect(result.current.roleCodeGateError).toBeNull();
    expect(result.current.error).toBeNull();

    rerender({ role: "hider" });
    expect(result.current.needsRolePasscode).toBe(false);
  });

  it("clears role-code gate feedback when the selected role changes", async () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Wrong role code.", {
        cause: Object.assign(new Error("Wrong role code. [403]"), {
          code: "functions/permission-denied",
        }),
      }),
    );

    const { result, rerender } = renderHook(
      ({ role }: { role: PlayerRole }) =>
        useJoinSession({ code: "ABCD", playerRole: role, rolePasscode: "WXYZ" }),
      { initialProps: { role: "seeker" as PlayerRole } },
    );

    await act(async () => {
      result.current.runJoin({ ...joinValues, rolePasscode: "WXYZ" });
    });
    await waitFor(() => {
      expect(result.current.roleCodeGateError).toBe("Wrong role code.");
    });

    act(() => {
      result.current.setError("Couldn't request access.");
    });

    rerender({ role: "hider" });
    expect(result.current.roleCodeGateError).toBeNull();
    expect(result.current.error).toBe("Couldn't request access.");
  });

  it("keeps Request access errors when clearing a role-code gate", async () => {
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession: createTestRemoteSession({
        code: "ABCD",
        gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
        memberRoles: {},
      }),
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Enter the role code for that side.", {
        cause: Object.assign(new Error("Role code is required."), {
          code: "functions/invalid-argument",
        }),
      }),
    );

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });
    await waitFor(() => {
      expect(result.current.roleCodeGateError).toBe("Enter the role code for that side.");
    });

    act(() => {
      result.current.setError("Couldn't request access.");
    });
    act(() => {
      result.current.clearRoleCodeGateFeedback();
    });
    expect(result.current.roleCodeGateError).toBeNull();
    expect(result.current.error).toBe("Couldn't request access.");
  });

  it("blocks empty resubmit with client_gate after the server required a role code", async () => {
    const previewSession = createTestRemoteSession({
      code: "ABCD",
      gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
      memberRoles: {},
    });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession,
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);
    mockJoinRemoteSessionByCode.mockRejectedValue(
      new Error("Enter the role code for that side.", {
        cause: Object.assign(new Error("Role code is required."), {
          code: "functions/invalid-argument",
        }),
      }),
    );

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.needsRolePasscode).toBe(true);
    });
    expect(mockJoinRemoteSessionByCode).toHaveBeenCalledTimes(1);
    mockTrack.mockClear();

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Enter the role code for that side.");
    });
    expect(mockJoinRemoteSessionByCode).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "role_code_required",
        failureClass: "expected_gate",
        source: "client_gate",
        gameId: previewSession.id,
      }),
    );
  });

  it("tracks join_failed once when the client blocks a blank code", async () => {
    const previewSession = createTestRemoteSession({
      code: "ABCD",
      memberRoles: { leader: "seeker" },
      hostAppVersion: "1.2.3",
    });
    mockUseJoinSessionPreview.mockReturnValue({
      previewSession,
      previewPremium: false,
      lookupLoading: false,
      existingRole: null,
    } as never);

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Enter the role code for that side.");
    });
    expect(mockTrack).toHaveBeenCalledTimes(1);
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "role_code_required",
        failureClass: "expected_gate",
        source: "client_gate",
        gameId: previewSession.id,
        hostVersion: "1.2.3",
      }),
    );
  });

  it("tracks session_missing for a missing session", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "missing" });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("No session found for that code.");
    });
    expect(mockTrack).toHaveBeenCalledWith(
      "join_failed",
      joinFailedProps({
        role: "seeker",
        reason: "session_missing",
        failureClass: "other",
        source: "server",
        joinStage: "join",
      }),
    );
    // A failed join must not feed its stage timings into duration history as a success.
    await waitFor(() => expect(result.current.joinTask?.getSnapshot().status).toBe("failed"));
  });

  it("tracks session_ended once when the join reports an ended session", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "ended" });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("That session has ended. Ask the host for a new code.");
    });
    expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
      [
        "join_failed",
        joinFailedProps({
          role: "seeker",
          reason: "session_ended",
          failureClass: "other",
          source: "server",
          joinStage: "join",
        }),
      ],
    ]);
  });

  it("shows a retryable error when the session document was not read", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "unread" });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Couldn't load that session. Try joining again.");
    });
    expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
      [
        "join_failed",
        joinFailedProps({
          role: "seeker",
          reason: "other",
          failureClass: "other",
          source: "server",
          joinStage: "join",
        }),
      ],
    ]);
  });

  it("tracks version_mismatch once when the host runs an incompatible version", async () => {
    mockJoinRemoteSessionByCode.mockResolvedValue({ status: "incompatible", hostVersion: "9.9.9" });

    const { result } = renderHook(() =>
      useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
    );

    await act(async () => {
      result.current.runJoin(joinValues);
    });

    await waitFor(() => {
      expect(result.current.error).toEqual(expect.stringContaining("9.9.9"));
    });
    expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
      [
        "join_failed",
        joinFailedProps({
          role: "seeker",
          reason: "version_mismatch",
          failureClass: "user_reject",
          source: "server",
          hostVersion: "9.9.9",
          joinStage: "join",
        }),
      ],
    ]);
  });

  describe("rejected heal proof", () => {
    const freshJoinOptions = { rolePasscode: undefined };

    beforeEach(() => {
      storeState.session = { code: "ABCD" };
      storeState.myUid = "old-uid";
    });

    it("retries once as a fresh join without the returning member", async () => {
      const session = createTestRemoteSession({ code: "ABCD" });
      mockJoinRemoteSessionByCode
        .mockRejectedValueOnce(new Error(JOIN_ERROR_HEAL_PROOF_INVALID))
        .mockResolvedValueOnce({ status: "joined", session });

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
      });

      await waitFor(() => {
        expect(navigate).toHaveBeenCalledWith("/map");
      });
      expect(mockJoinRemoteSessionByCode).toHaveBeenCalledTimes(2);
      expect(mockJoinRemoteSessionByCode.mock.calls[0]?.[4]).toEqual({
        returningMemberUid: "old-uid",
        persistedMyUid: "old-uid",
        rolePasscode: undefined,
      });
      expect(mockJoinRemoteSessionByCode.mock.calls[1]?.[4]).toEqual(freshJoinOptions);
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([]);
    });

    it("shows the fresh join error and tracks join_failed once when the retry fails", async () => {
      mockJoinRemoteSessionByCode
        .mockRejectedValueOnce(new Error(JOIN_ERROR_HEAL_PROOF_INVALID))
        .mockRejectedValueOnce(
          new Error("Enter the role code for that side.", {
            cause: Object.assign(new Error("Role code is required."), {
              code: "functions/invalid-argument",
            }),
          }),
        );

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
      });

      await waitFor(() => {
        expect(result.current.error).toBe("Enter the role code for that side.");
      });
      expect(mockJoinRemoteSessionByCode).toHaveBeenCalledTimes(2);
      expect(mockTrack.mock.calls.filter(([event]) => event === "join_failed")).toEqual([
        [
          "join_failed",
          joinFailedProps({
            role: "seeker",
            reason: "role_code_required",
            failureClass: "expected_gate",
            source: "server",
            joinStage: "join",
          }),
        ],
      ]);
    });

    it("does not retry a fresh join that is rejected for its proof", async () => {
      storeState.session = null;
      mockJoinRemoteSessionByCode.mockRejectedValue(new Error(JOIN_ERROR_HEAL_PROOF_INVALID));

      const { result } = renderHook(() =>
        useJoinSession({ code: "ABCD", playerRole: "seeker", rolePasscode: "" }),
      );

      await act(async () => {
        result.current.runJoin(joinValues);
      });

      await waitFor(() => {
        expect(result.current.error).toBe(JOIN_ERROR_HEAL_PROOF_INVALID);
      });
      expect(mockJoinRemoteSessionByCode).toHaveBeenCalledTimes(1);
    });
  });
});
