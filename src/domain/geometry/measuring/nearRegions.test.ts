import turfArea from "@turf/area";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import turfCircle from "@turf/circle";
import turfDestination from "@turf/destination";
import { point as turfPoint } from "@turf/helpers";
import intersect from "@turf/intersect";
import { CircleUnion } from "circle-union";
import type { Feature, LineString, MultiPolygon, Polygon } from "geojson";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../map/annotations";
import { gameAreaToPolygon } from "../gameArea/geometryCore";
import { unionDiskSpecs } from "../kernel/union/unionDiskSpecs";
import {
  buildLocationNearRegion,
  coastlineSegmentsFingerprint,
  distanceBetweenPoints,
  nearestPointToCoastlines,
  prepareMeasuringLineSegments,
} from "./nearRegions";

function shortSegment(lng: number, lat: number, dLng = 0.01): Feature<LineString> {
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [
        [lng, lat],
        [lng + dLng, lat],
      ],
    },
  };
}

function polygonAround(west: number, south: number, east: number, north: number): GameArea {
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}

const sampleGameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-0.3, 51.3],
      [0.1, 51.3],
      [0.1, 51.6],
      [-0.3, 51.6],
      [-0.3, 51.3],
    ],
  ],
};

async function mockMeasuringDiskWorkerDelegatingToCore(): Promise<void> {
  vi.doMock("./measuringDiskUnionWorkerClient", async () => {
    const core = await import("./measuringDiskUnionCore");
    return {
      unionMeasuringDisksNearRegion: (
        places: readonly [number, number][],
        distanceMeters: number,
        gameArea: GameArea,
      ) => core.buildMultiPlaceNearRegionFromDisks(places, distanceMeters, gameArea, true),
      resetMeasuringDiskUnionWorkerForTests: () => {},
    };
  });
}

describe("buildLocationNearRegion disk steps", () => {
  it("includes a geodesic-inside point that a 16-step chord would exclude", () => {
    const target: [number, number] = [51.45, -0.15];
    const distanceMeters = 4_147;
    const center = turfPoint([-0.15, 51.45]);

    const bearingMidChordDegrees = 360 / 16 / 2;
    const coarseChordFraction = Math.cos(Math.PI / 16);
    const probeFraction = (coarseChordFraction + Math.cos(Math.PI / 64)) / 2;
    const probe = turfDestination(
      center,
      (distanceMeters * probeFraction) / 1000,
      bearingMidChordDegrees,
      { units: "kilometers" },
    );
    const probeLngLat = probe.geometry.coordinates;
    const probeLatLng: [number, number] = [probeLngLat[1], probeLngLat[0]];

    expect(distanceBetweenPoints(target, probeLatLng)).toBeLessThan(distanceMeters);

    const coarseDisk = turfCircle(center, distanceMeters / 1000, {
      steps: 16,
      units: "kilometers",
    });
    expect(booleanPointInPolygon(probe, coarseDisk)).toBe(false);

    const nearRegion = buildLocationNearRegion(target, distanceMeters, sampleGameArea);
    expect(nearRegion).not.toBeNull();
    expect(booleanPointInPolygon(probe, nearRegion!)).toBe(true);
  });
});

describe("coastlineSegmentsFingerprint", () => {
  it("differs for same-count polylines with different geometry", () => {
    const left: Feature<LineString>[] = [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-0.2, 51.4],
            [-0.1, 51.4],
          ],
        },
      },
    ];
    const right: Feature<LineString>[] = [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-0.2, 51.5],
            [-0.1, 51.5],
          ],
        },
      },
    ];

    expect(left).toHaveLength(right.length);
    expect(coastlineSegmentsFingerprint(left)).not.toBe(coastlineSegmentsFingerprint(right));
  });
});

describe("buildCoastlineNearRegion fail-closed", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../kernel/kernelWasmReady");
    vi.doUnmock("../kernel/nearRegion/nearRegionKernelRunner");
  });

  const coastSegment: Feature<LineString> = {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [
        [-0.2, 51.4],
        [-0.1, 51.4],
      ],
    },
  };

  it("returns null when wasm nearRegionBatch throws (no TS distance-threshold)", async () => {
    vi.resetModules();
    vi.doMock("../kernel/kernelWasmReady", async () => {
      const actual = await vi.importActual<typeof import("../kernel/kernelWasmReady")>(
        "../kernel/kernelWasmReady",
      );
      return {
        ...actual,
        KERNEL_WASM_READY: {
          ...actual.KERNEL_WASM_READY,
          nearRegionBatch: true,
        },
        shouldUseWasm: (entrypoint: string) => {
          if (entrypoint === "nearRegionBatch") {
            return true;
          }
          return actual.shouldUseWasm(entrypoint as never);
        },
      };
    });
    vi.doMock("../kernel/nearRegion/nearRegionKernelRunner", () => ({
      dispatchNearRegionBatch: vi.fn(async () => {
        throw new Error("wasm boom");
      }),
    }));

    const { buildCoastlineNearRegion, clearCoastlineNearRegionCacheForTests } = await import(
      "./nearRegions"
    );
    clearCoastlineNearRegionCacheForTests();

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await buildCoastlineNearRegion([coastSegment], 1_000, sampleGameArea);
    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[geometry] coastline near-region wasm failed; returning null",
      expect.any(Error),
    );
    warn.mockRestore();
  });

  it("returns null when nearRegionBatch wasm is disabled (no TS path)", async () => {
    vi.resetModules();
    vi.doMock("../kernel/kernelWasmReady", async () => {
      const actual = await vi.importActual<typeof import("../kernel/kernelWasmReady")>(
        "../kernel/kernelWasmReady",
      );
      return {
        ...actual,
        KERNEL_WASM_READY: {
          ...actual.KERNEL_WASM_READY,
          nearRegionBatch: false,
        },
        shouldUseWasm: (entrypoint: string) => {
          if (entrypoint === "nearRegionBatch") {
            return false;
          }
          return actual.shouldUseWasm(entrypoint as never);
        },
      };
    });

    const { buildCoastlineNearRegion, clearCoastlineNearRegionCacheForTests } = await import(
      "./nearRegions"
    );
    clearCoastlineNearRegionCacheForTests();

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await buildCoastlineNearRegion([coastSegment], 1_000, sampleGameArea);
    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[geometry] coastline near-region wasm failed; returning null",
      expect.any(Error),
    );
    warn.mockRestore();
  });
});

describe("unionBufferedFeaturesInSlices fail-closed", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../progressive/unionSlices");
    vi.doUnmock("./geodesicLineBuffer");
  });

  it("returns null when buffered union wasm throws (no MultiPolygon shell)", async () => {
    vi.resetModules();
    vi.doMock("./geodesicLineBuffer", () => ({
      dispatchGeodesicLineBuffer: vi.fn(async () => ({
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-0.15, 51.45],
              [-0.14, 51.45],
              [-0.14, 51.46],
              [-0.15, 51.46],
              [-0.15, 51.45],
            ],
          ],
        },
      })),
    }));
    vi.doMock("../progressive/unionSlices", () => ({
      POLYGON_UNION_SLICE_BATCH: 8,
      unionPolygonFeaturesInSlices: vi.fn(async () => {
        throw new Error("wasm boom");
      }),
    }));

    const { buildCoastlineNearRegionUnionBufferForTests, clearCoastlineNearRegionCacheForTests } =
      await import("./nearRegions");
    clearCoastlineNearRegionCacheForTests();

    const segments: Feature<LineString>[] = [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-0.2, 51.45],
            [-0.19, 51.45],
          ],
        },
      },
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-0.18, 51.45],
            [-0.17, 51.45],
          ],
        },
      },
    ];

    const result = await buildCoastlineNearRegionUnionBufferForTests(
      segments,
      1_000,
      sampleGameArea,
    );
    expect(result).toBeNull();
  });
});

describe("nearestPointToCoastlines indexed vs brute parity", () => {
  it("keeps a geodesic-near line that planar neighbors would drop at high latitude", () => {
    const query: [number, number] = [70, 0];
    const gameArea = polygonAround(-1, 69, 1, 71);
    // Planar-far / geodesic-near (~3.8 km): excluded by Flatbush.neighbors top-32.
    const trueNearest: Feature<LineString> = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [
          [0.1, 70],
          [0.11, 70],
        ],
      },
    };
    // 40 planar-closer / geodesic-farther fillers (~5.6 km+).
    const fillers = Array.from({ length: 40 }, (_, i) => {
      const lat = 70.05 + i * 0.0001;
      return {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "LineString" as const,
          coordinates: [
            [0, lat],
            [0.01, lat],
          ],
        },
      };
    });
    const segments = [trueNearest, ...fillers];
    expect(segments.length).toBeGreaterThan(32);

    const prepared = prepareMeasuringLineSegments(segments, gameArea);
    expect(prepared.segments.length).toBeGreaterThan(32);

    const indexed = nearestPointToCoastlines(query, segments, prepared);
    const brute = nearestPointToCoastlines(query, segments);
    expect(indexed).not.toBeNull();
    expect(brute).not.toBeNull();
    expect(indexed!.distanceMeters).toBeLessThan(5_000);
    expect(indexed!.distanceMeters).toBeCloseTo(brute!.distanceMeters, 6);
    expect(indexed!.point[0]).toBeCloseTo(brute!.point[0], 6);
    expect(indexed!.point[1]).toBeCloseTo(brute!.point[1], 6);
  });

  it("matches across the antimeridian when the nearest line is on the opposite side", () => {
    const query: [number, number] = [0, 179.7];
    const gameArea: GameArea = {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [170, -5],
            [180, -5],
            [180, 5],
            [170, 5],
            [170, -5],
          ],
        ],
        [
          [
            [-180, -5],
            [-170, -5],
            [-170, 5],
            [-180, 5],
            [-180, -5],
          ],
        ],
      ],
    };
    const trueNearest = shortSegment(-179.8, 0.01, 0.05);
    const fillers = Array.from({ length: 40 }, (_, i) => shortSegment(171 + i * 0.15, 2));
    const segments = [trueNearest, ...fillers];
    expect(segments.length).toBeGreaterThan(32);

    const prepared = prepareMeasuringLineSegments(segments, gameArea);
    expect(prepared.segments.length).toBeGreaterThan(32);

    const indexed = nearestPointToCoastlines(query, segments, prepared);
    const brute = nearestPointToCoastlines(query, segments);
    expect(indexed).not.toBeNull();
    expect(brute).not.toBeNull();
    expect(indexed!.distanceMeters).toBeCloseTo(brute!.distanceMeters, 6);
    expect(indexed!.point[0]).toBeCloseTo(brute!.point[0], 6);
    expect(indexed!.point[1]).toBeCloseTo(brute!.point[1], 6);
  });
});

describe("buildMultiPlaceNearRegion hybrid disk dispatch", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../kernel/kernelWasmReady");
    vi.doUnmock("../kernel/nearRegion/nearRegionKernelRunner");
    vi.doUnmock("../kernel/union/unionDiskSpecs");
    vi.doUnmock("../../../services/core/progress/yieldToMain");
    vi.doUnmock("./measuringDiskUnionWorkerClient");
    vi.restoreAllMocks();
  });

  function placesGrid(count: number): [number, number][] {
    const cols = Math.ceil(Math.sqrt(count));
    return Array.from({ length: count }, (_, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      return [51.4 + row * 0.0004, -0.2 + col * 0.0004] as [number, number];
    });
  }

  async function loadWithWasmReady(
    dispatchSpy: ReturnType<typeof vi.fn>,
    options?: { delegateWorkerToCore?: boolean },
  ) {
    vi.resetModules();
    vi.doMock("../kernel/kernelWasmReady", async () => {
      const actual = await vi.importActual<typeof import("../kernel/kernelWasmReady")>(
        "../kernel/kernelWasmReady",
      );
      return {
        ...actual,
        KERNEL_WASM_READY: {
          ...actual.KERNEL_WASM_READY,
          nearRegionBatch: true,
        },
        shouldUseWasm: (entrypoint: string) => {
          if (entrypoint === "nearRegionBatch") {
            return true;
          }
          return actual.shouldUseWasm(entrypoint as never);
        },
      };
    });
    vi.doMock("../kernel/nearRegion/nearRegionKernelRunner", () => ({
      dispatchNearRegionBatch: dispatchSpy,
    }));
    if (options?.delegateWorkerToCore !== false) {
      await mockMeasuringDiskWorkerDelegatingToCore();
    }
    return import("./nearRegions");
  }

  async function mockUnionDiskSpecsRecording(
    unionSpy: (...args: unknown[]) => unknown,
    unionYieldSpy: (...args: unknown[]) => unknown,
  ) {
    vi.doMock("../kernel/union/unionDiskSpecs", async () => {
      const actual = await vi.importActual<typeof import("../kernel/union/unionDiskSpecs")>(
        "../kernel/union/unionDiskSpecs",
      );
      return {
        ...actual,
        unionDiskSpecs: (...args: Parameters<typeof actual.unionDiskSpecs>) => {
          unionSpy(...args);
          return actual.unionDiskSpecs(...args);
        },
        unionDiskSpecsWithYield: (...args: Parameters<typeof actual.unionDiskSpecsWithYield>) => {
          unionYieldSpy(...args);
          return actual.unionDiskSpecsWithYield(...args);
        },
      };
    });
  }

  it("calls the worker client once for large-N and does not run CircleUnion.geojson on the main thread", async () => {
    const workerStubFeature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [-0.21, 51.39],
            [-0.19, 51.39],
            [-0.19, 51.41],
            [-0.21, 51.41],
            [-0.21, 51.39],
          ],
        ],
      },
    };
    const workerSpy = vi.fn(async () => workerStubFeature);
    const unionSpy = vi.fn();
    const unionYieldSpy = vi.fn();
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for large disk-only batches");
    });
    vi.resetModules();
    vi.doMock("./measuringDiskUnionWorkerClient", () => ({
      unionMeasuringDisksNearRegion: workerSpy,
      resetMeasuringDiskUnionWorkerForTests: () => {},
    }));
    await mockUnionDiskSpecsRecording(unionSpy, unionYieldSpy);
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await loadWithWasmReady(
      dispatchSpy,
      { delegateWorkerToCore: false },
    );
    const geojsonSpy = vi.spyOn(CircleUnion.prototype, "geojson");
    geojsonSpy.mockClear();
    unionSpy.mockClear();
    unionYieldSpy.mockClear();

    const places = placesGrid(MEASURING_DISK_WASM_MAX + 1);
    const result = await buildMultiPlaceNearRegion(places, 200, sampleGameArea);

    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(workerSpy).toHaveBeenCalledTimes(1);
    expect(workerSpy).toHaveBeenCalledWith(places, 200, sampleGameArea);
    expect(geojsonSpy).not.toHaveBeenCalled();
    expect(unionSpy).not.toHaveBeenCalled();
    expect(unionYieldSpy).not.toHaveBeenCalled();
    expect(result).toBe(workerStubFeature);
  });

  it("returns null when the worker client returns null and does not fall back to CircleUnion.geojson", async () => {
    const workerSpy = vi.fn(async () => null);
    const unionSpy = vi.fn();
    const unionYieldSpy = vi.fn();
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for large disk-only batches");
    });
    vi.resetModules();
    vi.doMock("./measuringDiskUnionWorkerClient", () => ({
      unionMeasuringDisksNearRegion: workerSpy,
      resetMeasuringDiskUnionWorkerForTests: () => {},
    }));
    await mockUnionDiskSpecsRecording(unionSpy, unionYieldSpy);
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await loadWithWasmReady(
      dispatchSpy,
      { delegateWorkerToCore: false },
    );
    const geojsonSpy = vi.spyOn(CircleUnion.prototype, "geojson");
    geojsonSpy.mockClear();
    unionSpy.mockClear();
    unionYieldSpy.mockClear();

    const places = placesGrid(MEASURING_DISK_WASM_MAX + 1);
    const result = await buildMultiPlaceNearRegion(places, 200, sampleGameArea);

    expect(workerSpy).toHaveBeenCalledTimes(1);
    expect(geojsonSpy).not.toHaveBeenCalled();
    expect(unionSpy).not.toHaveBeenCalled();
    expect(unionYieldSpy).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it("keeps a sample center for soft-cap multi-place disks without densify", async () => {
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for large disk-only batches");
    });
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } =
      await loadWithWasmReady(dispatchSpy);

    const places = placesGrid(MEASURING_DISK_WASM_MAX + 1);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    const result = await buildMultiPlaceNearRegion(places, 200, sampleGameArea);

    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(result).not.toBeNull();
    const center = places[0]!;
    expect(booleanPointInPolygon(turfPoint([center[1], center[0]]), result!)).toBe(true);
  });

  it("skips densify wasm for disk-only batches above MEASURING_DISK_WASM_MAX", async () => {
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for large disk-only batches");
    });
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } =
      await loadWithWasmReady(dispatchSpy);
    expect(MEASURING_DISK_WASM_MAX).toBe(64);

    const places = placesGrid(500);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    const result = await buildMultiPlaceNearRegion(places, 200, sampleGameArea);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(result).not.toBeNull();
    expect(result!.geometry.type === "Polygon" || result!.geometry.type === "MultiPolygon").toBe(
      true,
    );
  });

  it("routes disk-only batches at or below MEASURING_DISK_WASM_MAX through the worker, not densify", async () => {
    const workerStubFeature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: [
          [
            [-0.21, 51.39],
            [-0.19, 51.39],
            [-0.19, 51.41],
            [-0.21, 51.41],
            [-0.21, 51.39],
          ],
        ],
      },
    };
    const workerSpy = vi.fn(async () => workerStubFeature);
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for Measuring multi-place disks");
    });
    vi.resetModules();
    vi.doMock("./measuringDiskUnionWorkerClient", () => ({
      unionMeasuringDisksNearRegion: workerSpy,
      resetMeasuringDiskUnionWorkerForTests: () => {},
    }));
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await loadWithWasmReady(
      dispatchSpy,
      { delegateWorkerToCore: false },
    );

    const places = placesGrid(MEASURING_DISK_WASM_MAX);
    const result = await buildMultiPlaceNearRegion(places, 200, sampleGameArea);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(workerSpy).toHaveBeenCalledTimes(1);
    expect(workerSpy).toHaveBeenCalledWith(places, 200, sampleGameArea);
    expect(result).toBe(workerStubFeature);
  });

  it("agrees with circle-union reference on sample centers for 8 disks", async () => {
    vi.resetModules();
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for Measuring multi-place disks");
    });
    vi.doMock("../kernel/nearRegion/nearRegionKernelRunner", () => ({
      dispatchNearRegionBatch: dispatchSpy,
    }));
    await mockMeasuringDiskWorkerDelegatingToCore();
    const { buildMultiPlaceNearRegion } = await import("./nearRegions");

    const places = placesGrid(8);
    const distanceMeters = 200;
    const result = await buildMultiPlaceNearRegion(places, distanceMeters, sampleGameArea);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(result).not.toBeNull();

    const reference = unionDiskSpecs(
      places.map((center) => ({
        center,
        radiusMeters: distanceMeters,
      })),
    );
    expect(reference).not.toBeNull();
    const clipped = intersect({
      type: "FeatureCollection",
      features: [gameAreaToPolygon(sampleGameArea), reference!],
    });
    expect(clipped).not.toBeNull();
    const clippedFeature = clipped as Feature<Polygon | MultiPolygon>;

    for (const center of [places[0]!, places[3]!, places[7]!]) {
      const sample = turfPoint([center[1], center[0]]);
      expect(booleanPointInPolygon(sample, result!)).toBe(
        booleanPointInPolygon(sample, clippedFeature),
      );
    }
  });

  it("large-N worker wasm path agrees with circle-union reference on sample centers", async () => {
    const places = placesGrid(128);
    const distanceMeters = 200;
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run on Measuring multi-place path");
    });
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } =
      await loadWithWasmReady(dispatchSpy);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    const result = await buildMultiPlaceNearRegion(places, distanceMeters, sampleGameArea);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(result).not.toBeNull();

    const reference = unionDiskSpecs(
      places.map((center) => ({
        center,
        radiusMeters: distanceMeters,
      })),
    );
    expect(reference).not.toBeNull();
    const clipped = intersect({
      type: "FeatureCollection",
      features: [gameAreaToPolygon(sampleGameArea), reference!],
    });
    expect(clipped).not.toBeNull();
    const clippedFeature = clipped as Feature<Polygon | MultiPolygon>;

    for (const center of [places[0]!, places[64]!, places[127]!]) {
      const sample = turfPoint([center[1], center[0]]);
      expect(booleanPointInPolygon(sample, result!)).toBe(
        booleanPointInPolygon(sample, clippedFeature),
      );
    }
  });

  it("keeps sample centers inside a 5000-disk hybrid union and beats a 400-subset area", async () => {
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run for 5k disk-only batches");
    });
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } =
      await loadWithWasmReady(dispatchSpy);

    const places = placesGrid(5000);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);
    const distanceMeters = 150;
    const full = await buildMultiPlaceNearRegion(places, distanceMeters, sampleGameArea);
    const subset = await buildMultiPlaceNearRegion(
      places.slice(0, 400),
      distanceMeters,
      sampleGameArea,
    );

    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(full).not.toBeNull();
    expect(subset).not.toBeNull();
    expect(turfArea(full!)).toBeGreaterThanOrEqual(turfArea(subset!));

    for (const center of [places[0]!, places[2500]!, places[4999]!]) {
      expect(booleanPointInPolygon(turfPoint([center[1], center[0]]), full!)).toBe(true);
    }
  }, 30_000);
});

describe("buildMultiPlaceNearRegion antimeridian large-N", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../kernel/kernelWasmReady");
    vi.doUnmock("../kernel/nearRegion/nearRegionKernelRunner");
    vi.doUnmock("./measuringDiskUnionWorkerClient");
  });

  function datelineGameArea(): GameArea {
    return {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [179.5, -0.4],
            [180, -0.4],
            [180, 0.4],
            [179.5, 0.4],
            [179.5, -0.4],
          ],
        ],
        [
          [
            [-180, -0.4],
            [-179.5, -0.4],
            [-179.5, 0.4],
            [-180, 0.4],
            [-180, -0.4],
          ],
        ],
      ],
    };
  }

  function datelinePlaces(count: number): [number, number][] {
    const cols = 8;
    return Array.from({ length: count }, (_, index) => {
      const row = Math.floor(index / cols);
      const col = index % cols;
      return [row * 0.002, 179.9 + col * 0.002];
    });
  }

  it("keeps east-only dateline disk centers inside after local lng framing", async () => {
    vi.resetModules();
    await mockMeasuringDiskWorkerDelegatingToCore();
    const { buildMultiPlaceNearRegion } = await import("./nearRegions");
    const gameArea: GameArea = {
      type: "Polygon",
      coordinates: [
        [
          [179.5, -0.5],
          [179.99, -0.5],
          [179.99, 0.5],
          [179.5, 0.5],
          [179.5, -0.5],
        ],
      ],
    };
    const places: [number, number][] = [
      [-0.3, 179.95],
      [0.3, 179.95],
    ];

    const result = await buildMultiPlaceNearRegion(places, 10_000, gameArea);

    expect(result).not.toBeNull();
    for (const center of places) {
      expect(booleanPointInPolygon(turfPoint([center[1], center[0]]), result!)).toBe(true);
    }
  });

  it("keeps wide Greenwich places inside without dateline framing", async () => {
    vi.resetModules();
    await mockMeasuringDiskWorkerDelegatingToCore();
    const { buildMultiPlaceNearRegion } = await import("./nearRegions");
    const gameArea: GameArea = {
      type: "Polygon",
      coordinates: [
        [
          [-100, -10],
          [100, -10],
          [100, 10],
          [-100, 10],
          [-100, -10],
        ],
      ],
    };

    for (const places of [
      [
        [0, 20],
        [1, 20],
      ],
      [
        [0, 90],
        [1, 90],
      ],
    ] as [number, number][][]) {
      const result = await buildMultiPlaceNearRegion(places, 10_000, gameArea);
      expect(result).not.toBeNull();
      for (const center of places) {
        expect(booleanPointInPolygon(turfPoint([center[1], center[0]]), result!)).toBe(true);
      }
    }
  });

  it("keeps dateline centers inside a large-N antimeridian union and excludes the far side", async () => {
    vi.resetModules();
    await mockMeasuringDiskWorkerDelegatingToCore();
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await import("./nearRegions");
    const places = datelinePlaces(MEASURING_DISK_WASM_MAX + 1);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    const result = await buildMultiPlaceNearRegion(places, 20_000, datelineGameArea());

    expect(result).not.toBeNull();
    for (const center of [places[0]!, places[32]!, places[64]!]) {
      expect(booleanPointInPolygon(turfPoint([center[1], center[0]]), result!)).toBe(true);
    }
    expect(booleanPointInPolygon(turfPoint([0, 0]), result!)).toBe(false);
  });

  it("agrees with wasm inside/outside on the antimeridian for large-N and small-N", async () => {
    vi.resetModules();
    vi.doMock("../kernel/kernelWasmReady", async () => {
      const actual = await vi.importActual<typeof import("../kernel/kernelWasmReady")>(
        "../kernel/kernelWasmReady",
      );
      return {
        ...actual,
        KERNEL_WASM_READY: {
          ...actual.KERNEL_WASM_READY,
          nearRegionBatch: true,
        },
        shouldUseWasm: (entrypoint: string) => {
          if (entrypoint === "nearRegionBatch") {
            return true;
          }
          return actual.shouldUseWasm(entrypoint as never);
        },
      };
    });
    await mockMeasuringDiskWorkerDelegatingToCore();
    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await import("./nearRegions");
    const distanceMeters = 20_000;
    const gameArea = datelineGameArea();
    const wasmPlaces = datelinePlaces(MEASURING_DISK_WASM_MAX);
    const largePlaces = datelinePlaces(MEASURING_DISK_WASM_MAX + 1);
    const wasmResult = await buildMultiPlaceNearRegion(wasmPlaces, distanceMeters, gameArea);
    const largeResult = await buildMultiPlaceNearRegion(largePlaces, distanceMeters, gameArea);

    expect(wasmResult).not.toBeNull();
    expect(largeResult).not.toBeNull();
    const samples = [
      turfPoint([wasmPlaces[0]![1], wasmPlaces[0]![0]]),
      turfPoint([wasmPlaces[32]![1], wasmPlaces[32]![0]]),
      turfPoint([0, 0]),
    ];
    for (const sample of samples) {
      expect(booleanPointInPolygon(sample, largeResult!)).toBe(
        booleanPointInPolygon(sample, wasmResult!),
      );
    }
  }, 60_000);
});
