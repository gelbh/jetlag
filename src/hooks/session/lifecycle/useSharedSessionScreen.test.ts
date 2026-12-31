import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SESSION_ID } from "../../../domain/map/annotations";
import {
  bindLiveAuth,
  resetLiveAuthUidForTests,
} from "../../../services/core/firebase/liveAuthUid";
import { useSharedSessionScreen } from "./useSharedSessionScreen";

const ensureAnonymousUser = vi.fn();
const waitForPermanentAuthReady = vi.fn();
const getFirebaseAuth = vi.fn();
const useSessionSyncMock = vi.fn();

vi.mock("../../../services/core/firebase/firebase", () => ({
  ensureAnonymousUser: (...args: unknown[]) => ensureAnonymousUser(...args),
  getFirebaseAuth: () => getFirebaseAuth(),
  isFirebaseConfigured: vi.fn(() => true),
}));

vi.mock("../../../services/core/firebase/firebaseAuthReady", () => ({
  waitForPermanentAuthReady: (...args: unknown[]) => waitForPermanentAuthReady(...args),
}));

let mockSession = { id: "session-1", code: "ABCD" };
let mockMyUid = "admin-uid";
const setMyUid = vi.fn((uid: string | null) => {
  mockMyUid = uid ?? "";
});
const setLastSyncError = vi.fn();

vi.mock("../../../state/sessionStore", () => ({
  useSessionStore: vi.fn(
    (
      selector: (state: {
        session: { id: string; code: string };
        myUid: string;
        setMyUid: (uid: string | null) => void;
        setLastSyncError: () => void;
      }) => unknown,
    ) =>
      selector({
        session: mockSession,
        myUid: mockMyUid,
        setMyUid,
        setLastSyncError,
      }),
  ),
}));

vi.mock("../sync/useSessionSync", () => ({
  useSessionSync: (options: { syncEnabled?: boolean }) => {
    useSessionSyncMock(options);
  },
}));
vi.mock("../chrome/useChatUnread", () => ({
  useChatUnread: vi.fn(() => ({
    hasUnreadChat: false,
    unreadCount: 0,
    acknowledgeFingerprints: vi.fn(),
  })),
}));
const {
  usePendingQuestionsSync,
  useHidingZonesSync,
  useSeekerLocationsSync,
  useHiderLocationsSync,
  useSessionMessagesSync,
  ensureSessionMembershipMock,
} = vi.hoisted(() => ({
  usePendingQuestionsSync: vi.fn((_sessionId?: string, _enabled?: boolean) => []),
  useHidingZonesSync: vi.fn((_sessionId?: string, _enabled?: boolean) => ({
    zones: [],
    loaded: true,
  })),
  useSeekerLocationsSync: vi.fn((_sessionId?: string, _enabled?: boolean) => []),
  useHiderLocationsSync: vi.fn((_sessionId?: string, _enabled?: boolean) => []),
  useSessionMessagesSync: vi.fn((_sessionId?: string, _enabled?: boolean) => []),
  ensureSessionMembershipMock: vi.fn((_options?: { enabled?: boolean }) => ({
    membershipSettled: true,
  })),
}));

vi.mock("../sync/useSessionExtrasSync", () => ({
  usePendingQuestionsSync,
  useHidingZonesSync,
  useSeekerLocationsSync,
  useHiderLocationsSync,
  useSessionMessagesSync,
}));
vi.mock("../sync/useRemoteSessionTimerSync", () => ({
  useRemoteSessionTimerSync: vi.fn(() => ({
    canControlTimer: false,
    remoteState: null,
    remoteSnapshot: null,
    timerSyncing: false,
    onControl: vi.fn(),
    isRemote: true,
  })),
}));
vi.mock("../play/useSessionTimer", () => ({
  useSessionTimer: vi.fn(() => ({
    timerState: "stopped",
    hasStarted: false,
  })),
}));
vi.mock("./useSessionEndedRedirect", () => ({
  useSessionEndedRedirect: vi.fn(),
}));
vi.mock("../../sync/useSyncStatus", () => ({
  useSyncStatus: vi.fn(() => ({ status: "synced" })),
}));
vi.mock("../../sync/useFirebaseAuthReady", () => ({
  useFirebaseAuthReady: vi.fn(() => true),
}));

vi.mock("./useEnsureSessionMembership", () => ({
  useEnsureSessionMembership: ensureSessionMembershipMock,
}));

describe("useSharedSessionScreen", () => {
  beforeEach(() => {
    mockSession = { id: "session-1", code: "ABCD" };
    mockMyUid = "admin-uid";
    setMyUid.mockClear();
    setLastSyncError.mockClear();
    ensureSessionMembershipMock.mockClear();
    ensureSessionMembershipMock.mockReturnValue({ membershipSettled: true });
    ensureAnonymousUser.mockReset();
    usePendingQuestionsSync.mockClear();
    useHidingZonesSync.mockClear();
    useSeekerLocationsSync.mockClear();
    useHiderLocationsSync.mockClear();
    useSessionMessagesSync.mockClear();
  });

  it("heals membership for hider-anonymous auth mode", () => {
    ensureAnonymousUser.mockResolvedValue({ uid: "hider-uid" });

    renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "hider",
        authMode: "hider-anonymous",
      }),
    );

    expect(ensureSessionMembershipMock).toHaveBeenCalledWith({
      enabled: true,
    });
  });

  it("follows live auth in hider mode without overwriting the persisted seat", async () => {
    const auth = { currentUser: { uid: "new-uid" } };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });
    ensureAnonymousUser.mockResolvedValue({ uid: "new-uid" });
    mockMyUid = "old-uid";

    try {
      const { result } = renderHook(() =>
        useSharedSessionScreen({
          isChatOpen: false,
          notificationRole: "hider",
          authMode: "hider-anonymous",
        }),
      );
      await waitFor(() => expect(result.current.uid).toBe("new-uid"));

      act(() => {
        auth.currentUser = { uid: "newer-uid" };
        emit(auth.currentUser);
      });

      expect(result.current.uid).toBe("newer-uid");
      expect(setMyUid).not.toHaveBeenCalled();
      expect(mockMyUid).toBe("old-uid");
    } finally {
      resetLiveAuthUidForTests();
    }
  });

  it("reports a failed hider sign-in as a sync error", async () => {
    ensureAnonymousUser.mockRejectedValue(new Error("sign-in failed"));

    renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "hider",
        authMode: "hider-anonymous",
      }),
    );

    await waitFor(() => expect(setLastSyncError).toHaveBeenCalledWith("sign-in failed"));
  });

  it("does not mint anonymous users or report a sync error for a hider on a local session", async () => {
    mockSession = { id: LOCAL_SESSION_ID, code: "ABCD" };
    ensureAnonymousUser.mockResolvedValue({ uid: "hider-uid" });

    renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "hider",
        authMode: "hider-anonymous",
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(ensureAnonymousUser).not.toHaveBeenCalled();
    expect(setLastSyncError).not.toHaveBeenCalled();
  });

  it("heals membership for seeker-remote auth mode", () => {
    ensureAnonymousUser.mockResolvedValue({ uid: "seeker-uid" });

    renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "seeker",
        authMode: "seeker-remote",
      }),
    );

    expect(ensureSessionMembershipMock).toHaveBeenCalledWith({
      enabled: true,
    });
  });

  it("does not mint anonymous users in admin-permanent auth mode", async () => {
    waitForPermanentAuthReady.mockResolvedValue(undefined);
    getFirebaseAuth.mockReturnValue({
      currentUser: { uid: "admin-uid" },
    });

    renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "observer",
        authMode: "admin-permanent",
        exitPath: "/admin",
      }),
    );

    await waitFor(() => {
      expect(waitForPermanentAuthReady).toHaveBeenCalled();
    });
    expect(ensureAnonymousUser).not.toHaveBeenCalled();
    expect(ensureSessionMembershipMock).toHaveBeenCalledWith({
      enabled: false,
    });
  });

  it("resets admin sync gating when monitored session changes", async () => {
    waitForPermanentAuthReady.mockResolvedValue(undefined);
    getFirebaseAuth.mockReturnValue({
      currentUser: { uid: "admin-uid" },
    });
    mockSession = { id: "session-1", code: "ABCD" };
    useSessionSyncMock.mockClear();

    const { rerender } = renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "observer",
        authMode: "admin-permanent",
        exitPath: "/admin",
      }),
    );

    await waitFor(() => {
      expect(useSessionSyncMock).toHaveBeenLastCalledWith({ syncEnabled: true });
    });

    mockSession = { id: "session-2", code: "EFGH" };
    rerender();

    expect(useSessionSyncMock).toHaveBeenLastCalledWith({ syncEnabled: false });
  });

  it("defers extras listeners until membership heal settles", () => {
    ensureAnonymousUser.mockResolvedValue({ uid: "hider-uid" });
    ensureSessionMembershipMock.mockReturnValue({ membershipSettled: false });

    const { rerender } = renderHook(() =>
      useSharedSessionScreen({
        isChatOpen: false,
        notificationRole: "hider",
        authMode: "hider-anonymous",
      }),
    );

    expect(usePendingQuestionsSync).toHaveBeenLastCalledWith("session-1", false);
    expect(useHidingZonesSync).toHaveBeenLastCalledWith("session-1", false);
    expect(useSessionMessagesSync).toHaveBeenLastCalledWith("session-1", false);
    expect(useSeekerLocationsSync).toHaveBeenLastCalledWith("session-1", false);
    expect(useHiderLocationsSync).toHaveBeenLastCalledWith("session-1", false);

    ensureSessionMembershipMock.mockReturnValue({ membershipSettled: true });
    rerender();

    expect(usePendingQuestionsSync).toHaveBeenLastCalledWith("session-1", true);
    expect(useHidingZonesSync).toHaveBeenLastCalledWith("session-1", true);
    expect(useSessionMessagesSync).toHaveBeenLastCalledWith("session-1", true);
    expect(useSeekerLocationsSync).toHaveBeenLastCalledWith("session-1", true);
    expect(useHiderLocationsSync).toHaveBeenLastCalledWith("session-1", true);
  });
});
