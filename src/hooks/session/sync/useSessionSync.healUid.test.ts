import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindLiveAuth,
  resetLiveAuthUidForTests,
} from "../../../services/core/firebase/liveAuthUid";
import { subscribeToSession } from "../../../services/firestore/firestoreAnnotations";
import { useSessionStore } from "../../../state/sessionStore";
import { useSessionSync } from "./useSessionSync";

vi.mock("../../../services/core/firebase/firebase", () => ({
  getFirestoreDb: vi.fn(),
  isFirebaseConfigured: vi.fn(() => true),
  isFirestorePersistenceUnavailable: vi.fn(() => false),
}));
vi.mock("@/services/firestore/commitWrite", () => ({
  trackRestoredWrites: vi.fn(),
}));
vi.mock("../../../services/firestore/firestoreAnnotations", () => ({
  subscribeToSession: vi.fn(() => vi.fn()),
  subscribeToRemoteAnnotations: vi.fn(() => vi.fn()),
  subscribeToEndGameTruthAnchors: vi.fn(() => vi.fn()),
}));
vi.mock("../../../services/session/sync/flushOfflineQueue", () => ({
  flushOfflineQueue: vi.fn(async () => ({ flushed: 0, remaining: 0, lastError: null })),
}));
vi.mock("../../../services/session/sync/offlineQueue", () => ({
  readOfflineQueueForSession: vi.fn(async () => []),
}));
vi.mock("../../../domain/device/pwa/pwaStorageBudget", () => ({
  reportStoragePressureIfHigh: vi.fn(async () => null),
}));

type OnSession = (session: {
  id: string;
  memberUids: string[];
  memberRoles: Record<string, string>;
}) => void;

function captureOnSession(): OnSession {
  const call = vi.mocked(subscribeToSession).mock.calls.at(-1);
  return call?.[1] as OnSession;
}

describe("useSessionSync heal uid", () => {
  beforeEach(() => {
    useSessionStore.setState({
      session: {
        id: "remote-1",
        memberRoles: { "old-uid": "hider" },
        memberUids: ["old-uid"],
      } as never,
      myUid: "old-uid",
      myRole: "hider",
      sessionFromCache: false,
    });
    bindLiveAuth({ currentUser: { uid: "new-uid" } }, () => () => {});
  });
  afterEach(() => {
    resetLiveAuthUidForTests();
    vi.clearAllMocks();
  });

  it("stores the live uid when a snapshot lists the reminted seat", () => {
    renderHook(() => useSessionSync());
    const onSession = captureOnSession();
    act(() =>
      onSession({
        id: "remote-1",
        memberUids: ["new-uid"],
        memberRoles: { "new-uid": "hider" },
      }),
    );
    expect(useSessionStore.getState().myUid).toBe("new-uid");
    expect(useSessionStore.getState().myRole).toBe("hider");
  });

  it("keeps the persisted uid when a snapshot still lists it", () => {
    renderHook(() => useSessionSync());
    const onSession = captureOnSession();
    act(() =>
      onSession({
        id: "remote-1",
        memberUids: ["old-uid"],
        memberRoles: { "old-uid": "hider" },
      }),
    );
    expect(useSessionStore.getState().myUid).toBe("old-uid");
    expect(useSessionStore.getState().myRole).toBe("hider");
  });
});
