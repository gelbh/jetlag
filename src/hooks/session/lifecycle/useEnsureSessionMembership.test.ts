import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindLiveAuth,
  resetLiveAuthUidForTests,
} from "../../../services/core/firebase/liveAuthUid";
import {
  MEMBERSHIP_HEAL_FAIL_OPEN_MS,
  useEnsureSessionMembership,
} from "./useEnsureSessionMembership";

const ensureFreshAnonymousUser = vi.fn();
const healSessionMembership = vi.fn();
const sessionMembershipChanged = vi.fn(() => false);
const setSession = vi.fn();
const setLastSyncError = vi.fn();
const storeState = vi.hoisted(() => ({
  networkReachable: null as boolean | null,
  session: { id: "session-1", code: "ABCD", memberUids: ["uid-1"] } as {
    id: string;
    code: string;
    memberUids: string[];
  },
  myUid: "uid-1" as string,
  myRole: "hider" as string,
}));

vi.mock("../../../services/core/firebase/firebase", () => ({
  ensureFreshAnonymousUser: (...args: unknown[]) => ensureFreshAnonymousUser(...args),
  isFirebaseConfigured: vi.fn(() => true),
}));

vi.mock("../../../services/firestore/sessionMembershipHeal", () => ({
  healSessionMembership: async (...args: unknown[]) => {
    const result = await healSessionMembership(...args);
    if (result && typeof result === "object" && "session" in result && "uid" in result) {
      return result;
    }
    return { session: result, uid: args[1] };
  },
  sessionMembershipChanged: () => sessionMembershipChanged(),
}));

vi.mock("../../../state/sessionStore", () => ({
  useSessionStore: Object.assign(
    vi.fn(
      (
        selector: (state: {
          session: { id: string; code: string; memberUids: string[] };
          myUid: string;
          myRole: string;
          setSession: () => void;
          setLastSyncError: () => void;
        }) => unknown,
      ) =>
        selector({
          session: storeState.session,
          myUid: storeState.myUid,
          myRole: storeState.myRole,
          setSession,
          setLastSyncError,
        }),
    ),
    {
      getState: () => ({
        session: storeState.session,
        myUid: storeState.myUid,
        myRole: storeState.myRole,
        networkReachable: storeState.networkReachable,
      }),
    },
  ),
}));

describe("useEnsureSessionMembership", () => {
  beforeEach(() => {
    ensureFreshAnonymousUser.mockReset();
    healSessionMembership.mockReset();
    sessionMembershipChanged.mockReset();
    sessionMembershipChanged.mockReturnValue(false);
    setSession.mockClear();
    setLastSyncError.mockClear();
    storeState.networkReachable = null;
    storeState.session = { id: "session-1", code: "ABCD", memberUids: ["uid-1"] };
    storeState.myUid = "uid-1";
    storeState.myRole = "hider";
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    vi.useRealTimers();
  });

  it("skips heal when enabled is false", () => {
    const { result } = renderHook(() => useEnsureSessionMembership({ enabled: false }));

    expect(ensureFreshAnonymousUser).not.toHaveBeenCalled();
    expect(healSessionMembership).not.toHaveBeenCalled();
    expect(result.current.membershipSettled).toBe(true);
  });

  it("heals membership when enabled is true", async () => {
    const session = { id: "session-1", code: "ABCD", memberUids: ["uid-1"] };
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue(session);

    const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));

    expect(result.current.membershipSettled).toBe(false);

    await waitFor(() => {
      expect(ensureFreshAnonymousUser).toHaveBeenCalled();
      expect(healSessionMembership).toHaveBeenCalledWith(session, "uid-1", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    });

    await waitFor(() => {
      expect(result.current.membershipSettled).toBe(true);
    });
  });

  it("marks membershipSettled after heal failure so extras can settle", async () => {
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockRejectedValue(new Error("No access to this session."));

    const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));

    expect(result.current.membershipSettled).toBe(false);

    await waitFor(() => {
      expect(result.current.membershipSettled).toBe(true);
    });
    expect(setLastSyncError).toHaveBeenCalled();
  });

  it("keeps membershipSettled true after post-heal myUid echo", async () => {
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1"],
    });
    sessionMembershipChanged.mockReturnValue(true);

    const { result, rerender } = renderHook(() => useEnsureSessionMembership({ enabled: true }));

    await waitFor(() => {
      expect(result.current.membershipSettled).toBe(true);
    });
    expect(setSession).toHaveBeenCalled();

    storeState.myUid = "uid-1-new";
    healSessionMembership.mockClear();
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1-new"],
    });
    rerender();

    expect(result.current.membershipSettled).toBe(true);
    await waitFor(() => {
      expect(healSessionMembership).toHaveBeenCalled();
    });
    expect(result.current.membershipSettled).toBe(true);
  });

  it("treats a new session id as unsettled until heal settles", async () => {
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1"],
    });

    const { result, rerender } = renderHook(() => useEnsureSessionMembership({ enabled: true }));

    await waitFor(() => {
      expect(result.current.membershipSettled).toBe(true);
    });

    storeState.session = { id: "session-2", code: "EFGH", memberUids: ["uid-1"] };
    healSessionMembership.mockImplementation(
      () =>
        new Promise(() => {
          /* hang until fail-open or later resolve */
        }),
    );
    rerender();

    expect(result.current.membershipSettled).toBe(false);
  });

  it("fail-opens membershipSettled when heal hangs past the timeout", async () => {
    vi.useFakeTimers();
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockImplementation(
      () =>
        new Promise(() => {
          /* never settles */
        }),
    );

    const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));

    expect(result.current.membershipSettled).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MEMBERSHIP_HEAL_FAIL_OPEN_MS);
    });

    expect(result.current.membershipSettled).toBe(true);
  });

  it("forces a token refresh while online", async () => {
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1"],
    });

    renderHook(() => useEnsureSessionMembership({ enabled: true }));

    await waitFor(() => {
      expect(ensureFreshAnonymousUser).toHaveBeenCalledWith({
        forceRefresh: true,
      });
    });
  });

  it("skips the forced token refresh while effectively offline", async () => {
    storeState.networkReachable = false;
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1"],
    });

    renderHook(() => useEnsureSessionMembership({ enabled: true }));

    await waitFor(() => {
      expect(ensureFreshAnonymousUser).toHaveBeenCalledWith({
        forceRefresh: false,
      });
    });
  });

  it("skips the forced token refresh while the browser is offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    ensureFreshAnonymousUser.mockResolvedValue({ uid: "uid-1" });
    healSessionMembership.mockResolvedValue({
      id: "session-1",
      code: "ABCD",
      memberUids: ["uid-1"],
    });

    renderHook(() => useEnsureSessionMembership({ enabled: true }));

    await waitFor(() => {
      expect(ensureFreshAnonymousUser).toHaveBeenCalledWith({
        forceRefresh: false,
      });
    });
  });

  it("reruns the heal when live auth changes to another uid", async () => {
    const auth = { currentUser: { uid: "uid-1" } };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      next(auth.currentUser);
      return () => {};
    });
    ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(result.current.membershipSettled).toBe(true));
      expect(healSessionMembership).toHaveBeenCalledTimes(1);

      act(() => {
        auth.currentUser = { uid: "uid-2" };
        emit(auth.currentUser);
      });

      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(2));
      expect(healSessionMembership).toHaveBeenLastCalledWith(storeState.session, "uid-2", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("stores the uid returned by the heal after live auth has moved on", async () => {
    const auth = { currentUser: { uid: "uid-1" } };
    bindLiveAuth(auth, () => () => {});
    ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
    const healed = { id: "session-1", code: "ABCD", memberUids: ["uid-1"] };
    const healedAgain = { id: "session-1", code: "ABCD", memberUids: ["uid-2"] };
    healSessionMembership.mockImplementation(async (_session, uid: string) => {
      if (uid === "uid-1") {
        auth.currentUser = { uid: "uid-2" };
        return { session: healed, uid: "uid-1" };
      }
      return { session: healedAgain, uid: "uid-2" };
    });
    sessionMembershipChanged.mockReturnValue(true);

    try {
      renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(2));
      expect(healSessionMembership).toHaveBeenLastCalledWith(storeState.session, "uid-2", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
      expect(setSession).toHaveBeenLastCalledWith(healedAgain, "uid-2");
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("reruns the heal for a later live uid after a failed uid change", async () => {
    const auth = { currentUser: { uid: "uid-1" } };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      next(auth.currentUser);
      return () => {};
    });
    ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(result.current.membershipSettled).toBe(true));
      expect(healSessionMembership).toHaveBeenCalledTimes(1);

      ensureFreshAnonymousUser.mockRejectedValue(new Error("sign-in failed"));
      act(() => {
        auth.currentUser = { uid: "uid-2" };
        emit(auth.currentUser);
      });
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalled());

      ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
      act(() => {
        auth.currentUser = { uid: "uid-3" };
        emit(auth.currentUser);
      });

      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(2));
      expect(healSessionMembership).toHaveBeenLastCalledWith(storeState.session, "uid-3", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("starts a heal when a live uid appears after the first sign-in rejects", async () => {
    const auth = { currentUser: null as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    ensureFreshAnonymousUser.mockRejectedValue(new Error("sign-in failed"));
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalled());
      expect(healSessionMembership).not.toHaveBeenCalled();

      ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
      act(() => {
        auth.currentUser = { uid: "uid-1" };
        emit(auth.currentUser);
      });

      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(1));
      expect(healSessionMembership).toHaveBeenCalledWith(storeState.session, "uid-1", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("heals once when sign-in produces the first live uid", async () => {
    const auth = { currentUser: null as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    ensureFreshAnonymousUser.mockImplementation(async () => {
      auth.currentUser = { uid: "uid-1" };
      emit(auth.currentUser);
      return auth.currentUser;
    });
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      const { result } = renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(result.current.membershipSettled).toBe(true));
      expect(healSessionMembership).toHaveBeenCalledTimes(1);
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("restarts heal after a failed in-flight sign-in when a live uid already arrived", async () => {
    const auth = { currentUser: null as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    let rejectSignIn: (error: Error) => void = () => {};
    ensureFreshAnonymousUser.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSignIn = reject;
        }),
    );
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(1));

      act(() => {
        auth.currentUser = { uid: "uid-1" };
        emit(auth.currentUser);
      });
      expect(healSessionMembership).not.toHaveBeenCalled();

      ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalled());

      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(1));
      expect(healSessionMembership).toHaveBeenCalledWith(storeState.session, "uid-1", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("stops heal restarts after the same live uid fails the in-flight retry", async () => {
    const auth = { currentUser: null as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    let rejectSignIn: (error: Error) => void = () => {};
    ensureFreshAnonymousUser.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSignIn = reject;
        }),
    );
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(1));

      act(() => {
        auth.currentUser = { uid: "uid-1" };
        emit(auth.currentUser);
      });

      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(2));

      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalledTimes(2));

      await act(async () => {
        await Promise.resolve();
      });
      expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(2);
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("restarts heal for a new session after the same live uid used an in-flight restart", async () => {
    const auth = { currentUser: null as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    let rejectSignIn: (error: Error) => void = () => {};
    ensureFreshAnonymousUser.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSignIn = reject;
        }),
    );
    healSessionMembership.mockResolvedValue(storeState.session);

    try {
      const { rerender } = renderHook(() => useEnsureSessionMembership({ enabled: true }));
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(1));

      act(() => {
        auth.currentUser = { uid: "uid-1" };
        emit(auth.currentUser);
      });

      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(2));

      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalledTimes(2));
      expect(healSessionMembership).not.toHaveBeenCalled();

      storeState.session = { id: "session-2", code: "EFGH", memberUids: ["uid-1"] };
      healSessionMembership.mockResolvedValue(storeState.session);
      rerender();
      await waitFor(() => expect(ensureFreshAnonymousUser).toHaveBeenCalledTimes(3));

      act(() => {
        auth.currentUser = { uid: "uid-1" };
        emit(auth.currentUser);
      });
      expect(healSessionMembership).not.toHaveBeenCalled();

      ensureFreshAnonymousUser.mockImplementation(async () => auth.currentUser);
      await act(async () => {
        rejectSignIn(new Error("sign-in failed"));
      });
      await waitFor(() => expect(setLastSyncError).toHaveBeenCalledTimes(3));

      await waitFor(() => expect(healSessionMembership).toHaveBeenCalledTimes(1));
      expect(healSessionMembership).toHaveBeenCalledWith(storeState.session, "uid-1", "hider", {
        returningMemberUid: "uid-1",
        persistedMyUid: "uid-1",
      });
    } finally {
      resetLiveAuthUidForTests();
    }
  });
});
