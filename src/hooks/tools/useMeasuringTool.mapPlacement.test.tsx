import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as previewBasemapPoisModule from "@/services/geo/maplibre/previewBasemapPois";
import { jetlagTheme } from "@/theme/theme";
import { useMapStore } from "../../state/mapStore";
import { DUBLIN_CITY_GAME_AREA } from "../../test/fixtures/dublinGameArea";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import { fetchMeasuringCoastlineContext } from "./measuringToolResolvers";
import { useMeasuringTool } from "./useMeasuringTool";

vi.mock("../../services/core/location/geolocation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/core/location/geolocation")>();
  return {
    ...actual,
    queryGeolocationPermission: vi.fn(async () => "prompt" as const),
  };
});

vi.mock("../../services/geo/overpass/coastline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/geo/overpass/coastline")>();
  return {
    ...actual,
    resolveCoastlineContextFromCache: vi.fn(() => null),
  };
});

vi.mock("./measuringToolResolvers", () => ({
  fetchMeasuringCoastlineContext: vi.fn(async () => ({
    ok: true as const,
    coastPoint: [53.34, -6.27] as [number, number],
    distanceMeters: 1200,
    segments: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "LineString" as const,
          coordinates: [
            [-6.27, 53.34],
            [-6.26, 53.35],
          ],
        },
      },
    ],
  })),
  fetchMeasuringLinearContext: vi.fn(async () => ({
    ok: false as const,
    message: "unused",
  })),
  fetchMeasuringMapTarget: vi.fn(async () => ({
    ok: false as const,
    message: "unused",
  })),
  fetchMeasuringSeaLevelContext: vi.fn(async () => ({
    ok: false as const,
    message: "unused",
  })),
  fetchNearestMeasuringPlace: vi.fn(async () => ({
    ok: false as const,
    message: "unused",
  })),
}));

function renderMeasuringCoastline() {
  vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);
  const mocks = createToolHookMocks();
  const rendered = renderHook(() =>
    useMeasuringTool({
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
      refreshGps: mocks.refreshGps,
      ensurePointInGameArea: mocks.ensurePointInGameArea,
      awaitHiderAnswer: false,
    }),
  );
  act(() => {
    (
      rendered.result.current.hud.modeBody as {
        props: { model: { onMeasureFromChange: (kind: string) => void } };
      }
    ).props.model.onMeasureFromChange("coastline");
  });
  return rendered;
}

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

describe("useMeasuringTool map-first", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("measuring");
  });

  it("suppresses the Ask sheet after a measure category is chosen", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMeasuringTool({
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
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    expect(result.current.hud.suppressSheet).toBeFalsy();
    expect(result.current.hud.modeBody).not.toBeNull();

    act(() => {
      (
        result.current.hud.modeBody as {
          props: {
            model: { onMeasureFromChange: (kind: string) => void };
          };
        }
      ).props.model.onMeasureFromChange("rail_station");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(result.current.hud.mapOverlay).not.toBeNull();
    expect(result.current.hud.modeBody).toBeNull();
  });

  it("re-pins seeker on map tap while answering and clears answer", async () => {
    vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([]);

    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMeasuringTool({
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
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: false,
      }),
    );

    act(() => {
      (
        result.current.hud.modeBody as {
          props: {
            model: { onMeasureFromChange: (kind: string) => void };
          };
        }
      ).props.model.onMeasureFromChange("coastline");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.measuringSeekerPoint).toEqual([53.35, -6.26]);
      expect(result.current.draft.measuringTargetPoint).toEqual([53.34, -6.27]);
      expect(result.current.draft.seekerResolving).toBe(false);
    });

    act(() => {
      (
        result.current.hud.mapOverlay as {
          props: { onAnswerChange: (answer: "closer" | "farther") => void };
        }
      ).props.onAnswerChange("closer");
    });

    await waitFor(() => {
      expect(
        (
          result.current.hud.mapOverlay as {
            props: { answer: "closer" | "farther" | null };
          }
        ).props.answer,
      ).toBe("closer");
    });

    const targetBeforeRepin = result.current.draft.measuringTargetPoint;
    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.measuringSeekerPoint).toEqual([53.36, -6.25]);
    expect(
      (
        result.current.hud.mapOverlay as {
          props: { answer: "closer" | "farther" | null };
        }
      ).props.answer,
    ).toBeNull();
    // Seeker re-pin path clears target for re-resolve; must not treat ask tap as target-only.
    expect(result.current.draft.measuringTargetPoint).toBeNull();
    expect(targetBeforeRepin).toEqual([53.34, -6.27]);
  });
  it("moves the anchor on map tap after the target fails to resolve", async () => {
    vi.mocked(fetchMeasuringCoastlineContext).mockResolvedValueOnce({
      ok: false,
      message: "Coastline lookup failed.",
    });
    const { result } = renderMeasuringCoastline();

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
    });
    expect(result.current.draft.measuringTargetPoint).toBeNull();

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.measuringSeekerPoint).toEqual([53.36, -6.25]);
  });

  it("moves the anchor on map tap while the target is still resolving", async () => {
    type CoastlineResult = Awaited<ReturnType<typeof fetchMeasuringCoastlineContext>>;
    let settleFirst: (value: CoastlineResult) => void = () => undefined;
    vi.mocked(fetchMeasuringCoastlineContext).mockImplementationOnce(
      () =>
        new Promise<CoastlineResult>((resolve) => {
          settleFirst = resolve;
        }),
    );
    const { result } = renderMeasuringCoastline();

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(true);
    });

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.measuringSeekerPoint).toEqual([53.36, -6.25]);

    await waitFor(() => {
      expect(result.current.draft.measuringTargetPoint).toEqual([53.34, -6.27]);
    });

    // The first tap's stale response must not overwrite the second tap's target.
    await act(async () => {
      settleFirst({ ok: false, message: "stale" });
    });
    expect(result.current.draft.measuringSeekerPoint).toEqual([53.36, -6.25]);
    expect(result.current.draft.measuringTargetPoint).toEqual([53.34, -6.27]);
  });

  it("keeps the raw tap as the seeker anchor when a basemap POI is nearby", async () => {
    const { result } = renderMeasuringCoastline();
    const previewSpy = vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([
      {
        id: "tile:park",
        name: "St Mark's Churchyard",
        point: [53.3502, -6.2602],
        source: "tile",
        confirmStatus: "provisional",
      },
    ]);

    try {
      await waitFor(() => {
        expect(result.current.hud.suppressSheet).toBe(true);
      });

      act(() => {
        result.current.handleMapClick([53.35, -6.26]);
      });

      await waitFor(() => {
        expect(result.current.draft.measuringSeekerPoint).toEqual([53.35, -6.26]);
      });
    } finally {
      previewSpy.mockRestore();
    }
  });

  it("shows an outside map error ahead of a GPS timeout", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMeasuringTool({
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
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    act(() => {
      (
        result.current.hud.modeBody as {
          props: {
            model: { onMeasureFromChange: (kind: string) => void };
          };
        }
      ).props.model.onMeasureFromChange("rail_station");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(placementChromeError(result.current.hud.mapOverlay)).toBe(OUTSIDE_PLAY_AREA);
  });

  it("shows a soft notice when the placed anchor is outside the play area", async () => {
    const { result } = renderMeasuringCoastline();

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.5, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.measuringSeekerPoint).toEqual([53.5, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    const notice = screen.getByText("Anchor outside play area");
    expect(notice).toHaveAttribute("role", "status");
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
    expect(screen.queryByTestId("ask-inline-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the soft notice when the placed anchor is inside the play area", async () => {
    const { result } = renderMeasuringCoastline();

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.measuringSeekerPoint).toEqual([53.35, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    expect(screen.queryByText("Anchor outside play area")).toBeNull();
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
  });
});
