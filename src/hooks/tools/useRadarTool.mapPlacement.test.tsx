import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { jetlagTheme } from "@/theme/theme";
import { milesToMeters } from "../../domain/map/distance";
import {
  type GeolocationReading,
  queryGeolocationPermission,
} from "../../services/core/location/geolocation";
import { useMapStore } from "../../state/mapStore";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import { useRadarTool } from "./useRadarTool";

vi.mock("../../services/core/location/geolocation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/core/location/geolocation")>();
  return {
    ...actual,
    queryGeolocationPermission: vi.fn(async () => "prompt" as const),
  };
});

describe("useRadarTool map-first", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("radar");
  });

  it("suppresses the Ask sheet after a distance is chosen", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useRadarTool({
        active: true,
        annotations: mocks.annotations,
        gameSize: "medium",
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
    expect(result.current.hud.modeBody).not.toBeNull();

    const oneMile = milesToMeters(1);
    act(() => {
      (
        result.current.panel as {
          props: { onPresetSelect: (meters: number) => void };
        }
      ).props.onPresetSelect(oneMile);
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(result.current.hud.mapOverlay).not.toBeNull();
    expect(result.current.hud.modeBody).toBeNull();

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    expect(result.current.draft.radarCenter).toEqual([53.35, -6.26]);
    expect(result.current.hud.suppressSheet).toBe(true);
  });

  it("re-pins on map tap while answering and clears solo answer", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useRadarTool({
        active: true,
        annotations: mocks.annotations,
        gameSize: "medium",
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

    const oneMile = milesToMeters(1);
    act(() => {
      (
        result.current.panel as {
          props: { onPresetSelect: (meters: number) => void };
        }
      ).props.onPresetSelect(oneMile);
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    expect(result.current.draft.radarCenter).toEqual([53.35, -6.26]);

    act(() => {
      (
        result.current.panel as {
          props: { onAnswerChange: (answer: "yes" | "no") => void };
        }
      ).props.onAnswerChange("yes");
    });

    expect(result.current.draft.radarAnswer).toBe("yes");

    let accepted = false;
    act(() => {
      accepted = result.current.handleMapClick([53.36, -6.25]);
    });

    expect(accepted).toBe(true);
    expect(result.current.draft.radarCenter).toEqual([53.36, -6.25]);
    expect(result.current.draft.radarAnswer).toBeNull();
  });

  it("keeps a map tap made while the auto GPS fix is loading", async () => {
    vi.mocked(queryGeolocationPermission).mockResolvedValueOnce("granted");
    let resolveGps: (reading: GeolocationReading) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<GeolocationReading>((resolve) => {
          resolveGps = resolve;
        }),
    );
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useRadarTool({
        active: true,
        annotations: mocks.annotations,
        gameSize: "medium",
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
      (
        result.current.panel as {
          props: { onPresetSelect: (meters: number) => void };
        }
      ).props.onPresetSelect(milesToMeters(1));
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });
    await act(async () => {
      resolveGps({ lat: 53.4, lng: -6.3, accuracy: 5, heading: null });
    });

    expect(result.current.draft.radarCenter).toEqual([53.35, -6.26]);
  });

  it("shows an outside map error instead of a GPS timeout", async () => {
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ gpsError, mapError }: { gpsError: string | null; mapError: string | null }) =>
        useRadarTool({
          active: true,
          annotations: mocks.annotations,
          gameSize: "medium",
          createAnnotation: mocks.createAnnotation,
          distanceUnit: mocks.distanceUnit,
          finishPlacement: mocks.finishPlacement,
          setMapError: mocks.setMapError,
          mapError,
          gpsLoading: mocks.gpsLoading,
          gpsError,
          awaitingPlacement: false,
          setAwaitingPlacement: mocks.setAwaitingPlacement,
          refreshGps: mocks.refreshGps,
          ensurePointInGameArea: mocks.ensurePointInGameArea,
          armPlacement: vi.fn(),
          awaitHiderAnswer: true,
        }),
      {
        initialProps: {
          gpsError: null as string | null,
          mapError: null as string | null,
        },
      },
    );

    act(() => {
      (
        result.current.panel as {
          props: { onPresetSelect: (meters: number) => void };
        }
      ).props.onPresetSelect(milesToMeters(1));
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    rerender({
      gpsError: "Timed out while waiting for your location.",
      mapError: "That point is outside the play area.",
    });

    await waitFor(() => {
      const overlay = result.current.hud.mapOverlay;
      expect(isValidElement(overlay)).toBe(true);
      if (!isValidElement(overlay)) {
        return;
      }
      expect((overlay.props as { phase?: string }).phase).toBe("failed");
    });

    render(
      <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
        {result.current.hud.mapOverlay}
      </MantineProvider>,
    );

    expect(screen.getByText("Outside the play area")).toBeInTheDocument();
    expect(screen.queryByText("Location timed out")).not.toBeInTheDocument();
  });

  it("does not apply a manual GPS fix after the tool is no longer active", async () => {
    let resolveGps: (reading: GeolocationReading) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<GeolocationReading>((resolve) => {
          resolveGps = resolve;
        }),
    );
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) =>
        useRadarTool({
          active,
          annotations: mocks.annotations,
          gameSize: "medium",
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
      result.current.panel.props.onUseGps();
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    rerender({ active: false });
    mocks.setMapError.mockClear();
    mocks.ensurePointInGameArea.mockClear();

    await act(async () => {
      resolveGps({ lat: 53.4, lng: -6.3, accuracy: 5, heading: null });
    });

    expect(mocks.ensurePointInGameArea).not.toHaveBeenCalled();
    expect(mocks.setMapError).not.toHaveBeenCalled();
    expect(result.current.draft.radarCenter).toBeNull();
  });

  it("does not set mapError when GPS fails after the tool is no longer active", async () => {
    let rejectGps: (error: Error) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<GeolocationReading>((_resolve, reject) => {
          rejectGps = reject;
        }),
    );
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) =>
        useRadarTool({
          active,
          annotations: mocks.annotations,
          gameSize: "medium",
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
      result.current.panel.props.onUseGps();
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    rerender({ active: false });
    mocks.setMapError.mockClear();

    await act(async () => {
      rejectGps(new Error("Timed out while waiting for your location."));
    });

    expect(mocks.setMapError).not.toHaveBeenCalled();
    expect(mocks.ensurePointInGameArea).not.toHaveBeenCalled();
  });

  it("does not set mapError when a superseded GPS fix fails", async () => {
    vi.mocked(queryGeolocationPermission).mockResolvedValueOnce("granted");
    let rejectGps: (error: Error) => void = () => {};
    const refreshGps = vi.fn(
      () =>
        new Promise<GeolocationReading>((_resolve, reject) => {
          rejectGps = reject;
        }),
    );
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useRadarTool({
        active: true,
        annotations: mocks.annotations,
        gameSize: "medium",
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
      (
        result.current.panel as {
          props: { onPresetSelect: (meters: number) => void };
        }
      ).props.onPresetSelect(milesToMeters(1));
    });
    await waitFor(() => {
      expect(refreshGps).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });
    mocks.setMapError.mockClear();

    await act(async () => {
      rejectGps(new Error("Timed out while waiting for your location."));
    });

    expect(mocks.setMapError).not.toHaveBeenCalled();
    expect(mocks.ensurePointInGameArea).not.toHaveBeenCalled();
    expect(result.current.draft.radarCenter).toEqual([53.35, -6.26]);
  });
});
