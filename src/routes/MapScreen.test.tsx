import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "../state/sessionStore";
import { createTestSession } from "../test/fixtures/sessions";
import { renderWithRouter } from "../test/renderWithRouter";
import { MapScreen } from "./MapScreen";

const teardownSessionUiState = vi.hoisted(() => vi.fn());

vi.mock("../services/session/lifecycle/sessionCleanup", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/session/lifecycle/sessionCleanup")>();
  return {
    ...actual,
    teardownSessionUiState,
  };
});

vi.mock("../components/incident/HotfixGraceChip", () => ({
  HotfixGraceChip: () => null,
}));

vi.mock("../components/map/helpers/useMapLibreMap", () => ({
  useMapLibreMap: () => ({ current: null }),
  useMapLibreMapSafe: () => null,
}));

vi.mock("../components/map/chrome/MapView", () => ({
  MapView: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="map-screen-view">{children}</div>
  ),
}));

vi.mock("../components/map/chrome/MapViewportTracker", () => ({
  MapViewportTracker: () => null,
}));

vi.mock("../components/map/layers/GameAreaMask", () => ({
  GameAreaMask: () => null,
}));

vi.mock("../components/map/layers/LiveUserLocationLayer", () => ({
  LiveUserLocationLayer: () => null,
}));

vi.mock("../components/map/layers/AnnotationLayer", () => ({
  AnnotationLayer: () => null,
}));

vi.mock("../components/map/layers/GeometryEditLayer", () => ({
  GeometryEditLayer: () => null,
}));

vi.mock("../components/map/layers/MapDraftLayer", () => ({
  MapDraftLayer: () => null,
}));

vi.mock("../hooks/session/sync/useSessionSync", () => ({
  useSessionSync: () => undefined,
}));

vi.mock("../hooks/session/lifecycle/useSessionEndedRedirect", () => ({
  useSessionEndedRedirect: () => undefined,
}));

vi.mock("../hooks/location/useWakeLock", () => ({
  useWakeLock: () => undefined,
}));

vi.mock("../services/geo/matching/resolveSessionMatchingAreas", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/geo/matching/resolveSessionMatchingAreas")>();
  return {
    ...actual,
    resolveSessionMatchingAreas: vi.fn(async () => undefined),
    resolveSessionPlayArea: vi.fn(async (session) => session.gameArea),
  };
});

vi.mock("../services/session/map/gameAreaPreload", () => ({
  preloadGameAreaCaches: vi.fn(),
  preloadGameAreaCachesAsync: vi.fn(async () => undefined),
  gameAreaPreloadKey: () => "test-game-area",
  abortActiveGameAreaPreload: vi.fn(),
  abortCriticalGameAreaPreload: vi.fn(),
}));

vi.mock("../services/geo/elevation/seaLevelProgressive", () => ({
  startSeaLevelBackgroundSampling: vi.fn(),
}));

vi.mock("../services/core/firebase/firebase", () => ({
  isFirebaseConfigured: () => false,
  isFirestorePersistenceUnavailable: () => false,
  ensureAnonymousUser: vi.fn(),
}));

describe("MapScreen", () => {
  beforeEach(() => {
    teardownSessionUiState.mockClear();
  });

  function dismissMapToolsGuide() {
    const dismiss =
      screen.queryByRole("button", { name: "Got it" }) ??
      screen.queryByRole("button", { name: "Dismiss" });
    if (dismiss) {
      fireEvent.click(dismiss);
    }
  }

  it("redirects to create when no session game area exists", async () => {
    useSessionStore.getState().setSession(createTestSession({ gameArea: undefined }));

    renderWithRouter(
      <Routes>
        <Route path="/map" element={<MapScreen />} />
        <Route path="/create" element={<div>Create session landing</div>} />
      </Routes>,
      { route: "/map", resetStores: false },
    );

    await waitFor(() => {
      expect(screen.getByText("Create session landing")).toBeInTheDocument();
    });
  });

  it("renders the tool dock for an active session", () => {
    useSessionStore.getState().setSession(createTestSession());

    renderWithRouter(<MapScreen />, { route: "/map", resetStores: false });
    dismissMapToolsGuide();

    expect(screen.getByRole("button", { name: "Matching" })).toBeInTheDocument();
    expect(screen.getByTestId("map-screen-view")).toBeInTheDocument();
  });

  it("opens map settings from the tool dock", async () => {
    useSessionStore.getState().setSession(createTestSession());

    renderWithRouter(<MapScreen />, { route: "/map", resetStores: false });
    dismissMapToolsGuide();
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    });
  });

  it("does not tear down session UI when the map route unmounts", () => {
    useSessionStore.getState().setSession(createTestSession());

    const { unmount } = renderWithRouter(<MapScreen />, { route: "/map", resetStores: false });
    unmount();

    expect(teardownSessionUiState).not.toHaveBeenCalled();
  });
});
