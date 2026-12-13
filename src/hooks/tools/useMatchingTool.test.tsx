import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useMapStore } from "../../state/mapStore";
import { createToolHookMocks } from "../../test/helpers/toolHookMocks";
import { useMatchingTool } from "./useMatchingTool";

describe("useMatchingTool", () => {
  beforeEach(() => {
    useMapStore.getState().setActiveTool("matching");
  });

  it("stores the seeker anchor from map taps", () => {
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
      }),
    );

    act(() => {
      result.current.panel.props.model.onCategoryChange("commercial_airport");
    });

    act(() => {
      result.current.handleMapClick([53.35, -6.26]);
    });

    expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
  });

  it("accepts a GPS anchor outside the play area", async () => {
    const mocks = createToolHookMocks();
    mocks.ensurePointInGameArea.mockReturnValue(false);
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
      }),
    );

    await act(async () => {
      result.current.panel.props.model.onUseGps();
      await mocks.refreshGps.mock.results.at(-1)?.value;
    });

    expect(mocks.refreshGps).toHaveBeenCalled();
    expect(mocks.ensurePointInGameArea).not.toHaveBeenCalled();
    expect(result.current.draft.matchingSeekerPoint).toEqual([53.35, -6.26]);
    expect(result.current.panel.props.model.error).toBeNull();
  });
});
