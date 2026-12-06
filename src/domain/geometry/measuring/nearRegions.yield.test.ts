import type { Feature, LineString } from "geojson";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../map/annotations";

vi.mock("./geodesicLineBuffer", () => ({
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

function lineSegment(index: number): Feature<LineString> {
  const offset = index * 0.01;
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [
        [-0.2 + offset, 51.45],
        [-0.19 + offset, 51.45],
      ],
    },
  };
}

describe("buildCoastlineNearRegion cooperative yield", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../kernel/kernelWasmReady");
    vi.doUnmock("../kernel/nearRegion/nearRegionKernelRunner");
  });

  it("yields to the event loop on the test-only buffer-union helper", async () => {
    vi.resetModules();

    const {
      buildCoastlineNearRegionUnionBufferForTests,
      clearCoastlineNearRegionCacheForTests,
      COASTLINE_NEAR_REGION_YIELD_EVERY,
      setCoastlineNearRegionYieldHookForTests,
    } = await import("./nearRegions");

    let yieldCount = 0;
    setCoastlineNearRegionYieldHookForTests(async () => {
      yieldCount += 1;
    });

    const segments = Array.from({ length: COASTLINE_NEAR_REGION_YIELD_EVERY + 1 }, (_, index) =>
      lineSegment(index),
    );

    await buildCoastlineNearRegionUnionBufferForTests(segments, 5_000, sampleGameArea);

    expect(yieldCount).toBeGreaterThanOrEqual(1);

    clearCoastlineNearRegionCacheForTests();
    setCoastlineNearRegionYieldHookForTests(null);
  });

  it("skips cooperative yield when nearRegionBatch wasm path is used", async () => {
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
      dispatchNearRegionBatch: vi.fn(async () => ({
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

    const {
      buildCoastlineNearRegion,
      clearCoastlineNearRegionCacheForTests,
      COASTLINE_NEAR_REGION_YIELD_EVERY,
      setCoastlineNearRegionYieldHookForTests,
    } = await import("./nearRegions");

    let yieldCount = 0;
    setCoastlineNearRegionYieldHookForTests(async () => {
      yieldCount += 1;
    });

    const segments = Array.from({ length: COASTLINE_NEAR_REGION_YIELD_EVERY + 1 }, (_, index) =>
      lineSegment(index),
    );

    await buildCoastlineNearRegion(segments, 5_000, sampleGameArea);
    expect(yieldCount).toBe(0);

    clearCoastlineNearRegionCacheForTests();
    setCoastlineNearRegionYieldHookForTests(null);
  });
});
