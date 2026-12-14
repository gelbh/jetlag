import { renderHook, waitFor } from "@testing-library/react";
import type { Feature, Polygon } from "geojson";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeasuringPlace } from "@/domain/geo/types";
import type { LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import { MEASURING_ALL_PLACES_SOFT_CAP } from "@/domain/geometry/measuring/measuringPlaceBudget";
import type { GameArea } from "@/domain/map/annotations";
import type { MeasuringDraftState } from "./useMeasuringDraftState";
import { useMeasuringPreviews } from "./useMeasuringPreviews";

const buildMultiPlaceNearRegion = vi.hoisted(() => vi.fn());
const buildCoarsePolygonFeature = vi.hoisted(() => vi.fn());
const refinePolygonFeatureStep = vi.hoisted(() => vi.fn());

vi.mock("@/domain/geometry/measuring/geometryMeasuring", async () => {
  const actual = await vi.importActual<
    typeof import("@/domain/geometry/measuring/geometryMeasuring")
  >("@/domain/geometry/measuring/geometryMeasuring");
  return {
    ...actual,
    buildMultiPlaceNearRegion: (...args: unknown[]) => buildMultiPlaceNearRegion(...args),
  };
});

vi.mock("@/domain/geometry/progressive/polygonLod", async () => {
  const actual = await vi.importActual<typeof import("@/domain/geometry/progressive/polygonLod")>(
    "@/domain/geometry/progressive/polygonLod",
  );
  return {
    ...actual,
    buildCoarsePolygonFeature: (...args: unknown[]) => buildCoarsePolygonFeature(...args),
    refinePolygonFeatureStep: (...args: unknown[]) => refinePolygonFeatureStep(...args),
  };
});

vi.mock("@/services/geo/overpass/coastline", () => ({
  getCachedPreparedCoastlineSegments: () => undefined,
}));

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

function samplePreview(): Feature<Polygon> {
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-0.2, 51.4],
          [-0.1, 51.4],
          [-0.1, 51.5],
          [-0.2, 51.5],
          [-0.2, 51.4],
        ],
      ],
    },
  };
}

const gameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-6.5, 53.2],
      [-6.1, 53.2],
      [-6.1, 53.5],
      [-6.5, 53.5],
      [-6.5, 53.2],
    ],
  ],
};

describe("useMeasuringPreviews place budget", () => {
  beforeEach(() => {
    buildMultiPlaceNearRegion.mockReset();
    buildCoarsePolygonFeature.mockReset();
    refinePolygonFeatureStep.mockReset();
    const near = samplePreview();
    buildMultiPlaceNearRegion.mockResolvedValue(near);
    buildCoarsePolygonFeature.mockReturnValue(near);
    refinePolygonFeatureStep.mockReturnValue({ feature: near, done: true });
  });

  it("invokes multi-place geometry with at most the soft-cap places", async () => {
    const draft = {
      coastlineContextVersion: 0,
      measuringAnswer: null,
      measuringCoastSegments: [],
      measuringDistanceMeters: 1_000,
      measuringLocationCategory: "rail_station",
      measuringPlaces: gridPlaces(6000),
      measuringSeaLevelNearRegion: null,
      measuringSubject: "location",
      measuringTargetPoint: null,
      setMeasuringError: vi.fn(),
      usesAllPlacesInArea: true,
    } as unknown as MeasuringDraftState;

    renderHook(() => useMeasuringPreviews(gameArea, draft));

    await waitFor(() => {
      expect(buildMultiPlaceNearRegion).toHaveBeenCalled();
    });

    const points = buildMultiPlaceNearRegion.mock.calls[0]?.[0] as LatLngTuple[];
    expect(points.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(points.length).toBeGreaterThan(1);
  });
});
