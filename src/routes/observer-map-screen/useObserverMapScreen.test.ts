import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../domain/map/annotations";
import { DEFAULT_MAP_CENTER } from "../../domain/map/basemap/defaultMapCenter";
import { JOIN_PREVIEW_PLACEHOLDER_AREA } from "../../domain/session/join/joinPreviewGameArea";
import { useObserverMapScreen } from "./useObserverMapScreen";

const ZERO_GAME_AREA: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  ],
};

const mockUseResolvedSessionRules = vi.fn();

vi.mock("../../hooks/session/play/useResolvedSessionRules", () => ({
  useResolvedSessionRules: (...args: unknown[]) => mockUseResolvedSessionRules(...args),
}));

vi.mock("../../hooks/session/lifecycle/useSharedSessionScreen", () => ({
  useSharedSessionScreen: () => ({
    uid: "observer-1",
    sessionId: "session-1",
    timer: null,
    pendingQuestions: [],
    hidingZones: [],
    seekerLocations: [],
    hiderLocations: [],
    chatMessages: [],
    syncStatus: "synced",
    authReady: true,
  }),
}));

vi.mock("../../hooks/map/useSessionAnnotations", () => ({
  useSessionAnnotations: () => [],
}));

vi.mock("../../hooks/location/useActiveThermometerWalk", () => ({
  useActiveThermometerWalk: () => ({ start: null, end: null }),
}));

vi.mock("../../hooks/map/useMapOverlayState", () => ({
  useMapOverlayState: () => ({
    isChatOpen: false,
    closeSheet: vi.fn(),
    openChat: vi.fn(),
    openLog: vi.fn(),
    isLogOpen: false,
    closeLog: vi.fn(),
    isSettingsOpen: false,
    openSettings: vi.fn(),
    closeSettings: vi.fn(),
    isCodesOpen: false,
    openCodes: vi.fn(),
  }),
}));

vi.mock("../../hooks/session/play/useSessionDistanceUnit", () => ({
  useSessionDistanceUnit: () => "km",
}));

vi.mock("../../state/sessionStore", () => ({
  useSessionStore: (selector: (state: { session: unknown; myRole: string }) => unknown) =>
    selector({
      session: { id: "session-1", gameArea: null },
      myRole: "observer",
    }),
  useMapStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      mapStyle: "voyager",
      lowPowerMode: false,
      layerVisibility: {},
      setMapStyle: vi.fn(),
      setLowPowerMode: vi.fn(),
    }),
}));

const REAL_GAME_AREA = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-6.3, 53.3],
      [-6.2, 53.3],
      [-6.2, 53.4],
      [-6.3, 53.4],
      [-6.3, 53.3],
    ],
  ],
};

describe("useObserverMapScreen", () => {
  it("keeps map focus bounds null until play area is ready", () => {
    mockUseResolvedSessionRules.mockReturnValue({
      gameArea: null,
      sessionRules: null,
      playAreaReady: false,
    });

    const { result } = renderHook(() => useObserverMapScreen());

    expect(result.current.mapFocusBounds).toBeNull();
    expect(result.current.playAreaReady).toBe(false);
    expect(result.current.center).toEqual(DEFAULT_MAP_CENTER);
  });

  it("keeps map focus bounds null for join-preview placeholder gameArea", () => {
    mockUseResolvedSessionRules.mockReturnValue({
      gameArea: JOIN_PREVIEW_PLACEHOLDER_AREA,
      sessionRules: null,
      playAreaReady: true,
    });

    const { result } = renderHook(() => useObserverMapScreen());

    expect(result.current.mapFocusBounds).toBeNull();
    expect(result.current.playAreaReady).toBe(false);
    expect(result.current.gameArea).toBeNull();
  });

  it("keeps map focus bounds null for zero fallback gameArea", () => {
    mockUseResolvedSessionRules.mockReturnValue({
      gameArea: ZERO_GAME_AREA,
      sessionRules: null,
      playAreaReady: true,
    });

    const { result } = renderHook(() => useObserverMapScreen());

    expect(result.current.mapFocusBounds).toBeNull();
    expect(result.current.playAreaReady).toBe(false);
  });

  it("frames the map when a real play area resolves", () => {
    mockUseResolvedSessionRules.mockReturnValue({
      gameArea: REAL_GAME_AREA,
      sessionRules: null,
      playAreaReady: true,
    });

    const { result } = renderHook(() => useObserverMapScreen());

    expect(result.current.mapFocusBounds).not.toBeNull();
    expect(result.current.playAreaReady).toBe(true);
    expect(result.current.gameArea).toEqual(REAL_GAME_AREA);
    expect(result.current.center).not.toEqual(DEFAULT_MAP_CENTER);
    expect(result.current.center[0]).toBeCloseTo(53.35, 5);
    expect(result.current.center[1]).toBeCloseTo(-6.25, 5);
    expect(result.current.mapFocusBounds).toEqual([
      [53.3, -6.3],
      [53.4, -6.2],
    ]);
  });
});
