import { act, renderHook, waitFor } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindLiveAuth, resetLiveAuthUidForTests } from "@/services/core/firebase/liveAuthUid";
import type { GeolocationReading } from "@/services/core/location/geolocation";
import { markSessionHealFailure } from "@/services/firestore/sessionHealFailure";
import type { SessionWriteAccessInput } from "@/services/firestore/sessionMembershipHeal";
import {
  allowPlayerLocationPublishes,
  blockPlayerLocationPublishes,
} from "@/services/session/sync/playerLocationPublishGate";
import { useSessionStore } from "@/state/sessionStore";
import { resetTrailPointCacheForTests } from "./appendPlayerTrailPoint";
import {
  resetLocationPermissionDeniedTagsForTests,
  usePlayerLocationPublish,
} from "./usePlayerLocationPublish";

const {
  writePlayerLocation,
  appendPlayerTrailPoint,
  captureException,
  captureFirestorePermissionDeniedOnce,
  withSessionWriteAccess,
} = vi.hoisted(() => ({
  writePlayerLocation: vi.fn<(...args: unknown[]) => Promise<void>>(),
  appendPlayerTrailPoint: vi.fn(async () => undefined),
  captureException: vi.fn(),
  captureFirestorePermissionDeniedOnce: vi.fn(),
  withSessionWriteAccess: vi.fn<(input: SessionWriteAccessInput) => Promise<void>>(),
}));

vi.mock("@/services/core/firebase/firebase", () => ({
  isFirebaseConfigured: () => true,
}));

vi.mock("@/services/firestore/firestoreSessionExtras", () => ({
  writePlayerLocation,
  appendPlayerTrailPoint,
}));

vi.mock("@/services/firestore/sessionMembershipHeal", () => ({
  withSessionWriteAccess,
}));

vi.mock("@/services/core/analytics/clientErrors", () => ({
  captureException,
  captureFirestorePermissionDeniedOnce,
}));

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function holdOneReadingOffline() {
  const first = deferred();
  writePlayerLocation.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
  useSessionStore.setState({ networkReachable: false });
  const view = renderPublisher(readingAt(53.1));
  view.rerender({ reading: readingAt(53.2) });
  expect(writePlayerLocation).toHaveBeenCalledTimes(1);
  return { ...view, first };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function readingAt(lat: number): GeolocationReading {
  return { lat, lng: -6.26, accuracy: 10, heading: null };
}

function renderPublisher(initial: GeolocationReading) {
  return renderHook(
    ({ reading }: { reading: GeolocationReading }) =>
      usePlayerLocationPublish({
        sessionId: "remote-session",
        uid: "user-1",
        enabled: true,
        role: "seeker",
        reading,
      }),
    { initialProps: { reading: initial } },
  );
}

function seedMemberSession(overrides?: {
  memberUids?: string[];
  memberRoles?: Record<string, "seeker" | "hider">;
}) {
  useSessionStore.setState({
    networkReachable: true,
    myUid: "user-1",
    session: {
      id: "remote-session",
      code: "ABCD",
      createdAt: "2026-01-01T00:00:00.000Z",
      gameArea: { type: "Polygon", coordinates: [] },
      memberUids: overrides?.memberUids ?? ["user-1"],
      memberRoles: overrides?.memberRoles ?? { "user-1": "seeker" },
    } as never,
  });
}

describe("usePlayerLocationPublish", () => {
  beforeEach(() => {
    writePlayerLocation.mockReset();
    appendPlayerTrailPoint.mockReset();
    appendPlayerTrailPoint.mockResolvedValue(undefined);
    withSessionWriteAccess.mockReset();
    withSessionWriteAccess.mockImplementation(async ({ uid, write }) => {
      await write("remote-session", uid);
    });
    captureException.mockClear();
    captureFirestorePermissionDeniedOnce.mockClear();
    captureFirestorePermissionDeniedOnce.mockReturnValue(true);
    resetTrailPointCacheForTests();
    resetLocationPermissionDeniedTagsForTests();
    seedMemberSession();
  });

  afterEach(() => {
    useSessionStore.setState({ networkReachable: null, session: null });
    allowPlayerLocationPublishes();
    resetLiveAuthUidForTests();
  });

  it("skips publish when uid is not yet a session member", () => {
    seedMemberSession({ memberUids: ["other"], memberRoles: { other: "seeker" } });
    writePlayerLocation.mockResolvedValue(undefined);

    renderPublisher(readingAt(53.1));

    expect(writePlayerLocation).not.toHaveBeenCalled();
    expect(appendPlayerTrailPoint).not.toHaveBeenCalled();
  });

  it("keeps only the latest reading while offline with an unacked write", async () => {
    const first = deferred();
    writePlayerLocation.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    useSessionStore.setState({ networkReachable: false });

    const { rerender } = renderPublisher(readingAt(53.1));
    rerender({ reading: readingAt(53.2) });
    rerender({ reading: readingAt(53.3) });

    expect(writePlayerLocation).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve();
      await first.promise;
    });

    await waitFor(() => expect(writePlayerLocation).toHaveBeenCalledTimes(2));
    expect(writePlayerLocation).toHaveBeenLastCalledWith(
      "remote-session",
      expect.objectContaining({ lat: 53.3, role: "seeker" }),
    );
  });

  it("publishes every reading while online", () => {
    writePlayerLocation.mockReturnValue(new Promise(() => undefined));

    const { rerender } = renderPublisher(readingAt(53.1));
    rerender({ reading: readingAt(53.2) });

    expect(writePlayerLocation).toHaveBeenCalledTimes(2);
  });

  it("samples the trail without waiting for the location ack", () => {
    writePlayerLocation.mockReturnValue(new Promise(() => undefined));

    renderPublisher(readingAt(53.1));

    expect(appendPlayerTrailPoint).toHaveBeenCalledWith(
      "remote-session",
      expect.objectContaining({ uid: "user-1", lat: 53.1 }),
    );
  });

  it("reports non-permission failures without rethrowing", async () => {
    const failure = new Error("boom");
    writePlayerLocation.mockRejectedValue(failure);

    renderPublisher(readingAt(53.1));

    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));
    expect(captureFirestorePermissionDeniedOnce).not.toHaveBeenCalled();
  });

  it("does not let a stale heal overwrite a newer online publish", async () => {
    const error = new FirebaseError("permission-denied", "Missing or insufficient permissions.");
    const healGate = deferred();
    writePlayerLocation.mockRejectedValueOnce(error).mockResolvedValue(undefined);
    withSessionWriteAccess.mockImplementation(async ({ uid, write }) => {
      await healGate.promise;
      await write("remote-session", uid);
    });

    const { rerender } = renderPublisher(readingAt(53.1));
    await waitFor(() => expect(withSessionWriteAccess).toHaveBeenCalled());

    rerender({ reading: readingAt(53.9) });
    await waitFor(() => expect(writePlayerLocation).toHaveBeenCalledTimes(2));
    expect(writePlayerLocation).toHaveBeenLastCalledWith(
      "remote-session",
      expect.objectContaining({ lat: 53.9 }),
    );

    await act(async () => {
      healGate.resolve();
      await healGate.promise;
    });
    await flushMicrotasks();

    expect(writePlayerLocation).toHaveBeenCalledTimes(2);
    expect(
      writePlayerLocation.mock.calls.filter(
        ([, record]) => (record as { lat: number }).lat === 53.1,
      ),
    ).toHaveLength(1);
  });

  it("does not restore a healed session after the user left", async () => {
    const error = new FirebaseError("permission-denied", "Missing or insufficient permissions.");
    writePlayerLocation.mockRejectedValueOnce(error);
    withSessionWriteAccess.mockImplementation(async ({ onSessionChange, write }) => {
      useSessionStore.setState({ session: null, myUid: null });
      onSessionChange(
        {
          id: "remote-session",
          code: "ABCD",
          createdAt: "2026-01-01T00:00:00.000Z",
          gameArea: { type: "Polygon", coordinates: [] },
          memberUids: ["user-1"],
          memberRoles: { "user-1": "seeker" },
        } as never,
        "user-1",
      );
      await write("remote-session", "user-1");
    });

    renderPublisher(readingAt(53.1));
    await waitFor(() => expect(withSessionWriteAccess).toHaveBeenCalled());
    await flushMicrotasks();

    expect(useSessionStore.getState().session).toBeNull();
  });

  it("heals once on permission-denied then tags if still denied", async () => {
    const error = new FirebaseError("permission-denied", "Missing or insufficient permissions.");
    writePlayerLocation.mockRejectedValue(error);
    withSessionWriteAccess.mockRejectedValue(error);

    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      renderPublisher(readingAt(53.1));
      await waitFor(() => expect(withSessionWriteAccess).toHaveBeenCalled());
      await flushMicrotasks();
      await flushMicrotasks();

      expect(unhandled).not.toHaveBeenCalled();
      expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledExactlyOnceWith(
        "firestore_permission_denied_once",
        {
          firestore_op: "write:playerLocation",
          firebase_code: "permission-denied",
        },
      );
      expect(captureException).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("does not retag location permission-denied later in the same session", async () => {
    const error = new FirebaseError("permission-denied", "Missing or insufficient permissions.");
    writePlayerLocation.mockRejectedValue(error);
    withSessionWriteAccess.mockRejectedValue(error);

    const { rerender } = renderPublisher(readingAt(53.1));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();

    rerender({ reading: readingAt(53.2) });
    await flushMicrotasks();
    await flushMicrotasks();
    expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("retries location once-tag after a not-ready capture then latches", async () => {
    const error = new FirebaseError("permission-denied", "Missing or insufficient permissions.");
    writePlayerLocation.mockRejectedValue(error);
    withSessionWriteAccess.mockRejectedValue(error);
    captureFirestorePermissionDeniedOnce.mockReturnValueOnce(false).mockReturnValue(true);

    const { rerender } = renderPublisher(readingAt(53.1));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledTimes(1);

    rerender({ reading: readingAt(53.2) });
    await flushMicrotasks();
    await flushMicrotasks();
    expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledTimes(2);

    rerender({ reading: readingAt(53.3) });
    await flushMicrotasks();
    await flushMicrotasks();
    expect(captureFirestorePermissionDeniedOnce).toHaveBeenCalledTimes(2);
  });

  it("drops the held reading when unmounted before the ack", async () => {
    const { unmount, first } = await holdOneReadingOffline();

    unmount();
    first.resolve();
    await flushMicrotasks();

    expect(writePlayerLocation).toHaveBeenCalledTimes(1);
  });

  it("drops the held reading when publishes are blocked before the ack", async () => {
    const { first } = await holdOneReadingOffline();

    blockPlayerLocationPublishes();
    first.resolve();
    await flushMicrotasks();

    expect(writePlayerLocation).toHaveBeenCalledTimes(1);
  });

  it("flushes the held reading after a non-permission failure", async () => {
    const { first } = await holdOneReadingOffline();

    first.reject(new Error("unavailable"));
    await flushMicrotasks();

    expect(writePlayerLocation).toHaveBeenCalledTimes(2);
    expect(writePlayerLocation).toHaveBeenLastCalledWith(
      "remote-session",
      expect.objectContaining({ lat: 53.2 }),
    );
  });

  it("skips publishing while the uid prop lags live auth", async () => {
    bindLiveAuth({ currentUser: { uid: "user-2" } }, () => () => {});

    renderPublisher(readingAt(53.1));
    await flushMicrotasks();

    expect(writePlayerLocation).not.toHaveBeenCalled();
  });

  it("retries with the callback uid and stores it after a heal", async () => {
    writePlayerLocation
      .mockRejectedValueOnce(new FirebaseError("permission-denied", "denied"))
      .mockResolvedValue(undefined);
    withSessionWriteAccess.mockImplementation(async ({ session, onSessionChange, write }) => {
      onSessionChange(
        {
          ...session,
          memberUids: ["user-2"],
          memberRoles: { "user-2": "seeker" },
        },
        "user-2",
      );
      await write("remote-session", "user-2");
    });

    renderPublisher(readingAt(53.1));

    await waitFor(() => expect(writePlayerLocation).toHaveBeenCalledTimes(2));
    expect(writePlayerLocation).toHaveBeenLastCalledWith(
      "remote-session",
      expect.objectContaining({ uid: "user-2" }),
    );
    expect(useSessionStore.getState().myUid).toBe("user-2");
  });

  it("stops publishing and reports once after a failed heal", async () => {
    const failure = new Error("heal failed");
    markSessionHealFailure(failure);
    writePlayerLocation.mockRejectedValue(new FirebaseError("permission-denied", "denied"));
    withSessionWriteAccess.mockRejectedValue(failure);

    const { rerender } = renderPublisher(readingAt(53.1));
    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));

    rerender({ reading: readingAt(53.2) });
    await flushMicrotasks();

    expect(writePlayerLocation).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("publishes again after membership recovers for the same uid", async () => {
    const failure = new Error("heal failed");
    markSessionHealFailure(failure);
    writePlayerLocation.mockRejectedValue(new FirebaseError("permission-denied", "denied"));
    withSessionWriteAccess.mockRejectedValue(failure);

    const { rerender } = renderPublisher(readingAt(53.1));
    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));
    expect(writePlayerLocation).toHaveBeenCalledTimes(1);

    writePlayerLocation.mockResolvedValue(undefined);
    act(() => {
      seedMemberSession({
        memberUids: ["user-1", "user-2"],
        memberRoles: { "user-1": "seeker", "user-2": "hider" },
      });
    });
    rerender({ reading: readingAt(53.2) });

    await waitFor(() =>
      expect(writePlayerLocation).toHaveBeenLastCalledWith(
        "remote-session",
        expect.objectContaining({ uid: "user-1", lat: 53.2 }),
      ),
    );
    expect(writePlayerLocation.mock.calls.length).toBeGreaterThan(1);
  });

  it("keeps publishing after a transient heal failure", async () => {
    const failure = new Error("unavailable", {
      cause: new FirebaseError("functions/unavailable", "unavailable"),
    });
    markSessionHealFailure(failure);
    writePlayerLocation
      .mockRejectedValueOnce(new FirebaseError("permission-denied", "denied"))
      .mockResolvedValue(undefined);
    withSessionWriteAccess.mockRejectedValue(failure);

    const { rerender } = renderPublisher(readingAt(53.1));
    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));

    rerender({ reading: readingAt(53.2) });
    await waitFor(() => expect(writePlayerLocation).toHaveBeenCalledTimes(2));
  });
});
