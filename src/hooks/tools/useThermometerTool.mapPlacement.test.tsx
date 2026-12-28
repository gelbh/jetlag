import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { isValidElement } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { jetlagTheme } from "@/theme/theme";
import { useMapStore } from "../../state/mapStore";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import { useThermometerTool } from "./useThermometerTool";

describe("useThermometerTool map-first", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("thermometer");
  });

  it("suppresses the Ask sheet after choosing a distance", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useThermometerTool({
        active: true,
        annotations: mocks.annotations,
        sessionRules: { gameSize: "large" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        awaitHiderAnswer: false,
      }),
    );

    expect(result.current.hud.suppressSheet).toBeFalsy();

    act(() => {
      (() => {
        const panel = result.current.panel;
        if (!isValidElement(panel)) throw new Error("expected panel element");
        (panel.props as { onDistanceChange: (n: number) => void }).onDistanceChange(1609.344);
      })();
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });
    expect(result.current.hud.mapOverlay).not.toBeNull();
    expect(result.current.hud.modeBody).toBeNull();

    act(() => {
      (() => {
        const overlay = result.current.hud.mapOverlay;
        if (!isValidElement(overlay)) throw new Error("expected overlay");
        (overlay.props as { onPlacementModeChange: (m: "manual") => void }).onPlacementModeChange(
          "manual",
        );
      })();
    });
    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });
    act(() => {
      result.current.handleMapClick([53.36, -6.25]);
    });

    await waitFor(() => {
      expect(result.current.draft.thermoA).toEqual([53.35, -6.26]);
      expect(result.current.draft.thermoB).toEqual([53.36, -6.25]);
    });
  });

  it("returns to distance sheet when change-setup clears pins", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useThermometerTool({
        active: true,
        annotations: mocks.annotations,
        sessionRules: { gameSize: "large" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        awaitHiderAnswer: false,
      }),
    );

    act(() => {
      (() => {
        const panel = result.current.panel;
        if (!isValidElement(panel)) throw new Error("expected panel element");
        (panel.props as { onDistanceChange: (n: number) => void }).onDistanceChange(1609.344);
      })();
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      (() => {
        const overlay = result.current.hud.mapOverlay;
        if (!isValidElement(overlay)) throw new Error("expected overlay");
        (overlay.props as { onChangeSetup: () => void }).onChangeSetup();
      })();
    });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBeFalsy();
    });
    expect(result.current.hud.modeBody).not.toBeNull();
  });

  it("threads GPS/commit errors into the map overlay while suppressSheet", async () => {
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ gpsError }: { gpsError: string | null }) =>
        useThermometerTool({
          active: true,
          annotations: mocks.annotations,
          sessionRules: { gameSize: "large" },
          createAnnotation: mocks.createAnnotation,
          distanceUnit: mocks.distanceUnit,
          finishPlacement: mocks.finishPlacement,
          setMapError: mocks.setMapError,
          awaitHiderAnswer: false,
          gpsError,
        }),
      { initialProps: { gpsError: null as string | null } },
    );

    act(() => {
      (() => {
        const panel = result.current.panel;
        if (!isValidElement(panel)) throw new Error("expected panel element");
        (panel.props as { onDistanceChange: (n: number) => void }).onDistanceChange(1609.344);
      })();
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    expect(result.current.hud.error).toBeNull();
    expect(
      (result.current.hud.mapOverlay as { props: { error?: string | null } } | null)?.props.error ??
        null,
    ).toBeNull();

    rerender({ gpsError: "Current location is unavailable." });

    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
      expect(result.current.hud.error).toBeNull();
      const overlay = result.current.hud.mapOverlay;
      if (!isValidElement(overlay)) throw new Error("expected overlay");
      expect((overlay.props as { error?: string | null }).error).toBe(
        "Current location is unavailable.",
      );
    });
  });

  it("shows an outside map error instead of a GPS timeout", async () => {
    const mocks = createToolHookMocks();
    const { result, rerender } = renderHook(
      ({ gpsError, mapError }: { gpsError: string | null; mapError: string | null }) =>
        useThermometerTool({
          active: true,
          annotations: mocks.annotations,
          sessionRules: { gameSize: "large" },
          createAnnotation: mocks.createAnnotation,
          distanceUnit: mocks.distanceUnit,
          finishPlacement: mocks.finishPlacement,
          setMapError: mocks.setMapError,
          awaitHiderAnswer: false,
          gpsError,
          mapError,
        }),
      {
        initialProps: {
          gpsError: null as string | null,
          mapError: null as string | null,
        },
      },
    );

    act(() => {
      (() => {
        const panel = result.current.panel;
        if (!isValidElement(panel)) throw new Error("expected panel element");
        (panel.props as { onDistanceChange: (n: number) => void }).onDistanceChange(1609.344);
      })();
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
    });

    render(
      <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
        {result.current.hud.mapOverlay}
      </MantineProvider>,
    );

    expect(screen.getByText("Outside the play area")).toBeInTheDocument();
    expect(screen.queryByText("Location timed out")).not.toBeInTheDocument();
  });

  it("clears a stale outside mapError when a manual pin is accepted", async () => {
    const mocks = createToolHookMocks();
    const { result } = renderHook(() =>
      useThermometerTool({
        active: true,
        annotations: mocks.annotations,
        sessionRules: { gameSize: "large" },
        createAnnotation: mocks.createAnnotation,
        distanceUnit: mocks.distanceUnit,
        finishPlacement: mocks.finishPlacement,
        setMapError: mocks.setMapError,
        awaitHiderAnswer: false,
        mapError: "That point is outside the play area.",
      }),
    );

    act(() => {
      (() => {
        const panel = result.current.panel;
        if (!isValidElement(panel)) throw new Error("expected panel element");
        (panel.props as { onDistanceChange: (n: number) => void }).onDistanceChange(1609.344);
      })();
    });
    await waitFor(() => {
      expect(result.current.hud.suppressSheet).toBe(true);
    });

    act(() => {
      (() => {
        const overlay = result.current.hud.mapOverlay;
        if (!isValidElement(overlay)) throw new Error("expected overlay");
        (overlay.props as { onPlacementModeChange: (m: "manual") => void }).onPlacementModeChange(
          "manual",
        );
      })();
    });

    mocks.setMapError.mockClear();
    act(() => {
      expect(result.current.handleMapClick([53.35, -6.26])).toBe(true);
    });

    expect(mocks.setMapError).toHaveBeenCalledWith(null);
  });
});
