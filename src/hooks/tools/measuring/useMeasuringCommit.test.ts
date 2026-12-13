import { act, renderHook } from "@testing-library/react";
import type { Feature, Polygon } from "geojson";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeasuringPlace } from "@/domain/geo/types";
import * as measuringGeometryBudgets from "@/domain/geometry/measuring/measuringGeometryBudgets";
import { MEASURING_PERSIST_OVER_BUDGET_MESSAGE } from "@/domain/geometry/measuring/measuringGeometryBudgets";
import { MEASURING_ALL_PLACES_SOFT_CAP } from "@/domain/geometry/measuring/measuringPlaceBudget";
import { describeCastleSiegeOracleCommit } from "../castleSiegeOracleCommit.testHarness";
import { useMeasuringCommit } from "./useMeasuringCommit";
import type { MeasuringDraftState } from "./useMeasuringDraftState";
import type { MeasuringPreviews } from "./useMeasuringPreviews";

const buildMeasuringRegions = vi.hoisted(() => vi.fn());

vi.mock("@/domain/geometry/measuring/measuringRegions", () => ({
  buildMeasuringRegions: (...args: unknown[]) => buildMeasuringRegions(...args),
}));

vi.mock("@/services/session/chrome/emitSessionActivity", () => ({
  emitQuestionAnsweredActivity: vi.fn(),
}));

function samplePolygon(): Feature<Polygon> {
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
    },
  };
}

function draftStub(overrides: Record<string, unknown> = {}): MeasuringDraftState {
  return {
    adminDivisionCounts: null,
    regionPackId: null,
    previewBeforeSend: false,
    measureFromKind: "museum",
    usesAllPlacesInArea: false,
    measuringSeekerPoint: [51.45, -0.15],
    measuringDistanceMeters: 1000,
    measuringSubject: "location",
    measuringLocationCategory: "museum",
    measuringTargetPoint: [51.44, -0.14],
    measuringPlaces: [],
    measuringSeaLevelNearRegion: null,
    measuringAnchorElevationMeters: null,
    measuringTargetPlaceName: "Museum",
    measuringAnswer: "further",
    measuringSeaLevelNote: null,
    measuringLoading: false,
    setMeasuringError: vi.fn(),
    setPreviewOpen: vi.fn(),
    resetDraft: vi.fn(),
    resolvedCoastSegments: [],
    ...overrides,
  } as unknown as MeasuringDraftState;
}

describe("useMeasuringCommit solo persist-or-defer", () => {
  beforeEach(() => {
    buildMeasuringRegions.mockReset();
    buildMeasuringRegions.mockResolvedValue({
      near: samplePolygon(),
      elimination: samplePolygon(),
    });
  });

  it("defers to Point with region JSON when persist-slim fails", async () => {
    const slimSpy = vi
      .spyOn(measuringGeometryBudgets, "persistSlimMeasuringGeometry")
      .mockReturnValue({
        ok: false,
        message: MEASURING_PERSIST_OVER_BUDGET_MESSAGE,
      });

    const createAnnotation = vi.fn(async (annotation) => ({
      ...annotation,
      id: "ann-1",
      sessionId: "s1",
      status: "active" as const,
    }));
    const setMeasuringError = vi.fn();
    const draft = draftStub({ setMeasuringError });
    const previews = {
      resolvedCoastSegments: [],
      measuringRegionInput: {
        measuringSubject: "location",
        measuringLocationCategory: "museum",
        measuringDistanceMeters: 1000,
        measuringTargetPoint: [51.44, -0.14],
        measuringPlaces: [],
        measuringCoastSegments: [],
        measuringSeaLevelNearRegion: null,
        usesAllPlacesInArea: false,
        measuringAnswer: "further",
        gameArea: {
          type: "Polygon",
          coordinates: [
            [
              [-1, 50],
              [1, 50],
              [1, 52],
              [-1, 52],
              [-1, 50],
            ],
          ],
        },
      },
    } as unknown as MeasuringPreviews;

    const { result } = renderHook(() =>
      useMeasuringCommit({
        annotations: [],
        pendingQuestions: [],
        createAnnotation,
        awaitHiderAnswer: false,
        finishPlacement: vi.fn(),
        canSubmitQuestion: true,
        draft,
        previews,
      }),
    );

    await act(async () => {
      await result.current.performCommit();
    });

    expect(setMeasuringError).not.toHaveBeenCalled();
    expect(createAnnotation).toHaveBeenCalledTimes(1);
    const created = createAnnotation.mock.calls[0]![0];
    expect(created.geometry.geometry.type).toBe("Point");
    expect(created.geometry.geometry.coordinates).toEqual([-0.15, 51.45]);
    expect(typeof created.metadata.measuringRegionInputJson).toBe("string");
    expect(created.metadata.measuringAnswer).toBe("further");

    slimSpy.mockRestore();
  });

  it("builds regions and places JSON with at most the soft-cap places", async () => {
    const places = gridPlaces(2000);
    const createAnnotation = vi.fn(async (annotation) => ({
      ...annotation,
      id: "ann-1",
      sessionId: "s1",
      status: "active" as const,
    }));
    const draft = draftStub({
      usesAllPlacesInArea: true,
      measuringPlaces: places,
      measuringLocationCategory: "rail_station",
      measuringTargetPlaceName: "rail stations",
      measureFromKind: "rail_station",
    });
    const regionInput = {
      ...measuringPreviews().measuringRegionInput,
      usesAllPlacesInArea: true,
      measuringPlaces: places,
      measuringLocationCategory: "rail_station",
    };
    const previews = {
      resolvedCoastSegments: [],
      measuringRegionInput: regionInput,
    } as unknown as MeasuringPreviews;

    const { result } = renderHook(() =>
      useMeasuringCommit({
        annotations: [],
        pendingQuestions: [],
        createAnnotation,
        awaitHiderAnswer: false,
        finishPlacement: vi.fn(),
        canSubmitQuestion: true,
        draft,
        previews,
      }),
    );

    await act(async () => {
      await result.current.performCommit();
    });

    expect(buildMeasuringRegions).toHaveBeenCalled();
    const geometryInput = buildMeasuringRegions.mock.calls.at(-1)?.[0] as {
      measuringPlaces: MeasuringPlace[];
    };
    expect(geometryInput.measuringPlaces.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(geometryInput.measuringPlaces.length).toBeGreaterThan(1);

    expect(createAnnotation).toHaveBeenCalledTimes(1);
    const created = createAnnotation.mock.calls[0]![0];
    const stored = JSON.parse(created.metadata.measuringPlacesJson as string) as unknown[];
    expect(stored.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(stored.length).toBeGreaterThan(1);
  });
});

function gridPlaces(count: number): MeasuringPlace[] {
  const side = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / side);
    const col = index % side;
    return {
      id: `p${index}`,
      name: `Place ${index}`,
      point: [53 + row * 0.001, -6.3 + col * 0.001],
    };
  });
}

function measuringPreviews(): MeasuringPreviews {
  return {
    resolvedCoastSegments: [],
    measuringRegionInput: {
      measuringSubject: "location",
      measuringLocationCategory: "museum",
      measuringDistanceMeters: 1000,
      measuringTargetPoint: [51.44, -0.14],
      measuringPlaces: [],
      measuringCoastSegments: [],
      measuringSeaLevelNearRegion: null,
      usesAllPlacesInArea: false,
      measuringAnswer: null,
      gameArea: {
        type: "Polygon",
        coordinates: [
          [
            [-1, 50],
            [1, 50],
            [1, 52],
            [-1, 52],
            [-1, 50],
          ],
        ],
      },
    },
  } as unknown as MeasuringPreviews;
}

const finishPlacement = vi.fn();

describeCastleSiegeOracleCommit({
  name: "useMeasuringCommit",
  oracleKind: "measuring",
  run: async (input) => {
    const { result } = renderHook(() =>
      useMeasuringCommit(input as Parameters<typeof useMeasuringCommit>[0]),
    );
    await act(async () => {
      await result.current.performCommit();
    });
    return result.current;
  },
  baseInput: (overrides) => {
    buildMeasuringRegions.mockResolvedValue({
      near: samplePolygon(),
      elimination: samplePolygon(),
    });
    finishPlacement.mockReset();
    return {
      annotations: [],
      pendingQuestions: [],
      awaitHiderAnswer: true,
      finishPlacement,
      canSubmitQuestion: true,
      draft: draftStub({ measuringAnswer: null }),
      previews: measuringPreviews(),
      sessionId: "s1",
      senderUid: "u1",
      defenderTeamId: "teamA",
      ...overrides,
    };
  },
  expectFirstPassAsk: (callOracle) => {
    expect(callOracle).toHaveBeenCalledWith({
      sessionId: "s1",
      defenderTeamId: "teamA",
      ask: {
        kind: "measuring",
        seekerPoint: { lat: 51.45, lng: -0.15 },
        targetPoint: { lat: 51.44, lng: -0.14 },
      },
    });
  },
  expectConfirmAnnotation: (createAnnotation) => {
    expect(createAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "measuring",
        metadata: expect.objectContaining({ measuringAnswer: "further" }),
      }),
    );
    expect(finishPlacement).toHaveBeenCalled();
  },
});
