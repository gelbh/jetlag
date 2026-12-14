import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as previewBasemapPoisModule from "@/services/geo/maplibre/previewBasemapPois";
import { jetlagTheme } from "@/theme/theme";
import { queryGeolocationPermission } from "../../services/core/location/geolocation";
import { useMapStore } from "../../state/mapStore";
import { DUBLIN_CITY_GAME_AREA } from "../../test/fixtures/dublinGameArea";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import { useTentacleTool } from "./useTentacleTool";

vi.mock("../forms/useDebouncedValue", () => ({
  useDebouncedValue: <T,>(value: T) => value,
}));

vi.mock("../../services/core/location/geolocation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/core/location/geolocation")>();
  return {
    ...actual,
    queryGeolocationPermission: vi.fn(async () => "prompt" as const),
  };
});

vi.mock("../../services/geo/overpass/tentacleOverpass", () => ({
  fetchTentaclePois: vi.fn(async () => [
    {
      id: "osm-1",
      name: "City Museum",
      lat: 53.35,
      lng: -6.26,
      category: "museum",
      confirmStatus: "confirmed",
      source: "overpass",
    },
  ]),
}));

const GPS_TIMEOUT = "Timed out while waiting for your location.";
const OUTSIDE_PLAY_AREA = "That point is outside the play area.";

function placementChromeError(overlay: unknown): string | null {
  if (!isValidElement(overlay)) {
    return null;
  }
  return (overlay.props as { error?: string | null }).error ?? null;
}

function renderPlacementOverlay(overlay: ReactNode) {
  return render(<MantineProvider theme={jetlagTheme}>{overlay}</MantineProvider>);
}

describe("useTentacleTool map-first", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("tentacle");
  });

  it("suppresses the Ask sheet after a category is chosen", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: true,
      }),
    );

    expect(result.current.hud.suppressSheet).toBeFalsy();

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("train_station");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(result.current.hud.mapOverlay).not.toBeNull();
    expect(result.current.hud.modeBody).toBeNull();
  });

  it("re-pins on map tap while answering and clears POI selection", async () => {
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);

    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: false,
      }),
    );

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("museum");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
      expect(result.current.draft.tentaclePois.length).toBeGreaterThan(0);
    });

    act(() => {
      result.current.selectDraftPoi("osm-1");
    });

    expect(result.current.draft.tentacleSelectedPoiId).toBe("osm-1");
    expect(result.current.draft.tentacleOutOfReach).toBe(false);

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.tentacleCenter).toEqual([53.36, -6.25]);
    expect(result.current.draft.tentacleSelectedPoiId).toBeNull();
    expect(result.current.draft.tentacleOutOfReach).toBe(false);
  });

  it("re-pins on map tap while answering and clears out-of-reach", async () => {
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);

    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: false,
      }),
    );

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("museum");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
      expect(result.current.hud.mapOverlay).not.toBeNull();
    });

    act(() => {
      (
        result.current.hud.mapOverlay as {
          props: { onOutOfReachChange: (next: boolean) => void };
        }
      ).props.onOutOfReachChange(true);
    });

    expect(result.current.draft.tentacleOutOfReach).toBe(true);

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.tentacleCenter).toEqual([53.36, -6.25]);
    expect(result.current.draft.tentacleOutOfReach).toBe(false);
    expect(result.current.draft.tentacleSelectedPoiId).toBeNull();
  });

  it("shows an outside map error ahead of a GPS timeout", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: OUTSIDE_PLAY_AREA,
        gpsLoading: mocks.gpsLoading,
        gpsError: GPS_TIMEOUT,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: true,
      }),
    );

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("train_station");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(placementChromeError(result.current.hud.mapOverlay)).toBe(OUTSIDE_PLAY_AREA);
  });

  it("shows a soft notice when the placed anchor is outside the play area", async () => {
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: true,
      }),
    );

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("train_station");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.5, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.tentacleCenter).toEqual([53.5, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    const notice = screen.getByText("Anchor outside play area");
    expect(notice).toHaveAttribute("role", "status");
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
    expect(screen.queryByTestId("ask-inline-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the soft notice when the placed anchor is inside the play area", async () => {
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: true,
      }),
    );

    act(() => {
      (
        result.current.panel as {
          props: { model: { onCategoryChange: (id: string) => void } };
        }
      ).props.model.onCategoryChange("train_station");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.tentacleCenter).toEqual([53.35, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    expect(screen.queryByText("Anchor outside play area")).toBeNull();
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
  });

  it("does not set mapError when GPS fails after the tool is no longer active", async () => {
    let rejectGps: (error: Error) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<{ lat: number; lng: number }>((_resolve, reject) => {
          rejectGps = reject;
        }),
    );
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) =>
        useTentacleTool({
          active,
          annotations: mocks.annotations,
          gameArea: DUBLIN_CITY_GAME_AREA,
          sessionRules: { gameSize: "medium" },
          createAnnotation: mocks.createAnnotation,
          distanceUnit: mocks.distanceUnit,
          finishPlacement: mocks.finishPlacement,
          setMapError: mocks.setMapError,
          mapError: mocks.mapError,
          gpsLoading: mocks.gpsLoading,
          awaitingPlacement: false,
          setAwaitingPlacement: mocks.setAwaitingPlacement,
          refreshGps,
          ensurePointInGameArea: mocks.ensurePointInGameArea,
          armPlacement: vi.fn(),
          awaitHiderAnswer: true,
        }),
      { initialProps: { active: true } },
    );

    act(() => {
      result.current.panel.props.model.onUseGps();
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    rerender({ active: false });
    mocks.setMapError.mockClear();

    await act(async () => {
      rejectGps(new Error(GPS_TIMEOUT));
    });

    expect(mocks.setMapError).not.toHaveBeenCalled();
    expect(result.current.draft.tentacleCenter).toBeNull();
  });

  it("does not set mapError when a superseded GPS fix fails", async () => {
    vi.mocked(queryGeolocationPermission).mockResolvedValueOnce("granted");
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);
    let rejectGps: (error: Error) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<{ lat: number; lng: number }>((_resolve, reject) => {
          rejectGps = reject;
        }),
    );
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useTentacleTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: DUBLIN_CITY_GAME_AREA,
        sessionRules: { gameSize: "medium" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        mapError: mocks.mapError,
        gpsLoading: mocks.gpsLoading,
        awaitingPlacement: false,
        setAwaitingPlacement: mocks.setAwaitingPlacement,
        refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        armPlacement: vi.fn(),
        awaitHiderAnswer: true,
      }),
    );

    act(() => {
      result.current.panel.props.model.onCategoryChange("museum");
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });
    mocks.setMapError.mockClear();

    await act(async () => {
      rejectGps(new Error(GPS_TIMEOUT));
    });

    expect(mocks.setMapError).not.toHaveBeenCalled();
    expect(result.current.draft.tentacleCenter).toEqual([53.35, -6.26]);
  });
});
