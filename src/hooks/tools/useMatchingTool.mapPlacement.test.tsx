import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as previewBasemapPoisModule from "@/services/geo/maplibre/previewBasemapPois";
import { matchingEmptyPlayAreaMessage } from "@/services/geo/matching";
import { useMapStore } from "@/state/mapStore";
import { jetlagTheme } from "@/theme/theme";
import type { AnnotationRecord } from "../../domain/map/annotations";
import { resetAllStores } from "../../test/helpers/storeReset";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import type { ResolveMatchingAnchorResult } from "./matching/resolveMatchingAnchor";
import { useMatchingTool } from "./useMatchingTool";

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

const resolveMatchingAnchor = vi.hoisted(() => {
  const defaultResult = {
    features: [
      {
        id: "f-0",
        name: "Dublin Airport",
        point: [53.42, -6.27] as [number, number],
        inPlayArea: true,
      },
    ],
    featureCount: 1,
    inPlayAreaFeatureCount: 1,
    nearestFeatureId: "f-0" as string | null,
    nearestFeatureName: "Dublin Airport" as string | null,
    nearestFeaturePoint: [53.42, -6.27] as [number, number] | null,
    distanceMeters: 1200 as number | null,
    nearestOutsidePlayArea: false,
    nullAnswer: false,
    error: null as string | null,
  } satisfies ResolveMatchingAnchorResult;
  return vi.fn(async (): Promise<ResolveMatchingAnchorResult> => defaultResult);
});

vi.mock("./matching/resolveMatchingAnchor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./matching/resolveMatchingAnchor")>();
  return {
    ...actual,
    resolveMatchingAnchor: (() => resolveMatchingAnchor()) as typeof actual.resolveMatchingAnchor,
  };
});

const commitMatchingHang = vi.hoisted(() => {
  let release: (() => void) | null = null;
  const fn = vi.fn(async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  return {
    fn,
    release: () => {
      release?.();
      release = null;
    },
  };
});

vi.mock("./matching/commitMatching", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./matching/commitMatching")>();
  return {
    ...actual,
    commitMatching: () => commitMatchingHang.fn(),
  };
});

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

describe("useMatchingTool preset", () => {
  beforeEach(() => {
    resetAllStores();
    useMapStore.getState().setActiveTool("matching");
  });

  function renderMatching(annotations: AnnotationRecord[] = []) {
    const mocks = createToolHookMocks();
    return renderHook(() =>
      useMatchingTool({
        active: true,
        annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );
  }

  it("opens to the pending preset category", async () => {
    useMapStore.getState().openToolPreset("matching", "park");

    const { result } = renderMatching();

    await waitFor(() => expect(useMapStore.getState().toolPreset).toBeNull());
    expect(result.current.panel.props.model.categoryId).toBe("park");
    expect(result.current.panel.props.model.categoryChosen).toBe(true);
  });

  it("ignores a preset to an already-used category but still consumes it", async () => {
    useMapStore.getState().openToolPreset("matching", "park");
    const usedPark: AnnotationRecord = {
      id: "match-park",
      sessionId: "local",
      type: "matching",
      status: "active",
      geometry: {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [0, 0] },
      },
      metadata: {
        createdAt: "2026-01-01T00:00:00.000Z",
        matchingCategory: "park",
        matchingAnswer: "yes",
      },
    };

    const { result } = renderMatching([usedPark]);

    await waitFor(() => expect(useMapStore.getState().toolPreset).toBeNull());
    expect(result.current.panel.props.model.categoryId).toBeNull();
    expect(result.current.panel.props.model.categoryChosen).toBe(false);
  });
});

describe("useMatchingTool map-first answer", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("matching");
  });

  it("keeps the Ask sheet suppressed and reaches answer phase on the map", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
    });

    expect(result.current.hud.suppressSheet).toBe(true);
    expect(result.current.hud.mapOverlay).not.toBeNull();
    expect(result.current.hud.modeBody).toBeNull();
  });

  it("marks category unavailable and reopens catalog on empty play area", async () => {
    resolveMatchingAnchor.mockResolvedValueOnce({
      features: [],
      featureCount: 0,
      inPlayAreaFeatureCount: 0,
      nearestFeatureId: null,
      nearestFeatureName: null,
      nearestFeaturePoint: null,
      distanceMeters: null,
      nearestOutsidePlayArea: false,
      nullAnswer: true,
      error: null,
    });

    const mocks = createToolHookMocks();
    const submitPendingQuestion = vi.fn();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
        submitPendingQuestion,
        sessionId: "s1",
        senderUid: "u1",
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("landmass");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(false);
    });

    expect(result.current.hud.mapOverlay).toBeNull();
    expect(result.current.hud.modeBody).not.toBeNull();
    expect(submitPendingQuestion).not.toHaveBeenCalled();

    render(
      <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
        {result.current.hud.modeBody}
      </MantineProvider>,
    );

    expect(screen.getByText(matchingEmptyPlayAreaMessage("landmass"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /landmass/i })).toBeDisabled();
  });

  it("re-pins on map tap while answering and clears solo answer", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: false,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
      expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
    });

    act(() => {
      result.current.panel.props.model.onAnswerChange("yes");
    });

    expect(result.current.panel.props.model.matchingAnswer).toBe("yes");

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.matchingSeekerPoint).toEqual([53.36, -6.25]);
    expect(result.current.panel.props.model.matchingAnswer).toBeNull();
  });

  it("re-pins on map tap while answering in multiplayer", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
      expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
    });

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.matchingSeekerPoint).toEqual([53.36, -6.25]);
  });

  it("ignores map relocate while submitting", async () => {
    commitMatchingHang.fn.mockClear();
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
        canSubmitQuestion: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    await waitFor(() => {
      expect(result.current.draft.seekerResolving).toBe(false);
      expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
    });

    let commitPromise: Promise<void> | undefined;
    act(() => {
      commitPromise = result.current.commit();
    });

    await waitFor(() => {
      expect(commitMatchingHang.fn).toHaveBeenCalled();
    });

    let accepted = true;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });
    expect(accepted).toBe(false);
    expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);

    await act(async () => {
      commitMatchingHang.release();
      await commitPromise;
    });
  });

  it("keeps the raw tap as the seeker anchor when a basemap POI is nearby", async () => {
    const previewSpy = vi.spyOn(previewBasemapPoisModule, "previewBasemapPois").mockReturnValue([
      {
        id: "tile:airport",
        name: "Snapped Airport",
        point: [53.3502, -6.2602],
        source: "tile",
        confirmStatus: "provisional",
      },
    ]);
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: false,
      }),
    );

    try {
      await act(async () => {
        result.current.panel.props.model.onCategoryChange("commercial_airport");
      });

      act(() => {
        result.current.handleMapClick([53.35, -6.26]);
      });

      await waitFor(() => {
        expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
      });
    } finally {
      previewSpy.mockRestore();
    }
  });

  it("clears a GPS timeout after a map place", async () => {
    const mocks = createToolHookMocks();
    mocks.refreshGps.mockRejectedValueOnce(new Error(GPS_TIMEOUT));
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        gpsError: null,
        mapError: null,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.panel.props.model.onUseGps();
    });
    await waitFor(() => {
      expect(placementChromeError(result.current.hud.mapOverlay)).toBe(GPS_TIMEOUT);
    });

    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });

    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
  });

  it("shows an outside map error ahead of a GPS timeout", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        gpsError: GPS_TIMEOUT,
        mapError: OUTSIDE_PLAY_AREA,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(placementChromeError(result.current.hud.mapOverlay)).toBe(OUTSIDE_PLAY_AREA);
  });

  it("shows a soft notice when the placed anchor is outside the play area", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.5, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.matchingSeekerPoint).toEqual([53.5, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    const notice = screen.getByText("Anchor outside play area");
    expect(notice).toHaveAttribute("role", "status");
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
    expect(screen.queryByTestId("ask-inline-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hides the soft notice when the placed anchor is inside the play area", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useMatchingTool({
        active: true,
        annotations: mocks.annotations,
        gameArea: mocks.gameArea,
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        gpsLoading: mocks.gpsLoading,
        mapError: mocks.mapError,
        refreshGps: mocks.refreshGps,
        ensurePointInGameArea: mocks.ensurePointInGameArea,
        awaitHiderAnswer: true,
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
    });

    renderPlacementOverlay(result.current.hud.mapOverlay);

    expect(screen.queryByText("Anchor outside play area")).toBeNull();
    expect(placementChromeError(result.current.hud.mapOverlay)).toBeNull();
  });
});
