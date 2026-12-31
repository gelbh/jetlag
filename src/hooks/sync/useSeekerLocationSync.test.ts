import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SESSION_ID } from "../../domain/map/annotations";
import { useSessionStore } from "../../state/sessionStore";
import { useSeekerLocationSync } from "./useSeekerLocationSync";

const { writePlayerLocation, appendPlayerTrailPoint, isFirebaseConfigured } = vi.hoisted(() => ({
  writePlayerLocation: vi.fn(async () => undefined),
  appendPlayerTrailPoint: vi.fn(async () => undefined),
  isFirebaseConfigured: vi.fn(() => true),
}));

vi.mock("../../services/core/firebase/firebase", () => ({
  isFirebaseConfigured,
}));

vi.mock("../../services/firestore/firestoreSessionExtras", () => ({
  writePlayerLocation,
  appendPlayerTrailPoint,
}));

vi.mock("../../services/firestore/sessionMembershipHeal", () => ({
  withSessionWriteAccess: vi.fn(
    async ({ uid, write }: { uid: string; write: (id: string, uid: string) => Promise<void> }) => {
      await write("remote-session", uid);
    },
  ),
}));

vi.mock("../location/useLiveLocation", () => ({
  useLiveLocation: vi.fn(() => ({
    reading: { lat: 53.35, lng: -6.26, accuracy: 12 },
    error: null,
  })),
}));

vi.mock("../../state/mapStore", () => ({
  useMapStore: vi.fn((selector: (state: { lowPowerMode: boolean }) => unknown) =>
    selector({ lowPowerMode: false }),
  ),
}));

describe("useSeekerLocationSync", () => {
  beforeEach(() => {
    writePlayerLocation.mockClear();
    appendPlayerTrailPoint.mockClear();
    useSessionStore.setState({
      session: {
        id: "remote-session",
        code: "ABCD",
        createdAt: "2026-01-01T00:00:00.000Z",
        gameArea: { type: "Polygon", coordinates: [] },
        memberUids: ["user-1"],
        memberRoles: { "user-1": "seeker" },
      } as never,
      myUid: "user-1",
    });
  });

  it("skips writes for local sessions", () => {
    renderHook(() =>
      useSeekerLocationSync({
        sessionId: LOCAL_SESSION_ID,
        uid: "user-1",
        enabled: true,
      }),
    );

    expect(writePlayerLocation).not.toHaveBeenCalled();
  });

  it("writes seeker location for remote sessions", async () => {
    renderHook(() =>
      useSeekerLocationSync({
        sessionId: "remote-session",
        uid: "user-1",
        enabled: true,
      }),
    );

    await waitFor(() => {
      expect(writePlayerLocation).toHaveBeenCalledWith(
        "remote-session",
        expect.objectContaining({
          uid: "user-1",
          lat: 53.35,
          lng: -6.26,
          role: "seeker",
        }),
      );
    });

    await waitFor(() => {
      expect(appendPlayerTrailPoint).toHaveBeenCalledWith(
        "remote-session",
        expect.objectContaining({
          uid: "user-1",
          lat: 53.35,
          lng: -6.26,
          role: "seeker",
        }),
      );
    });
  });
});
