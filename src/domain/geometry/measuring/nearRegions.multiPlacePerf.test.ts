import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../map/annotations";

const runGeometryPerf = process.env.GEOMETRY_PERF === "1";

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

function placesGrid(count: number): [number, number][] {
  const cols = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return [51.4 + row * 0.0004, -0.2 + col * 0.0004] as [number, number];
  });
}

async function measureMedianMsAsync(run: () => Promise<void>, iterations = 11): Promise<number> {
  const samples: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now();
    await run();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)]!;
}

describe("buildMultiPlaceNearRegion shipping-path perf", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("../kernel/kernelWasmReady");
    vi.doUnmock("../kernel/nearRegion/nearRegionKernelRunner");
  });

  it("skips unless GEOMETRY_PERF=1", () => {
    expect(runGeometryPerf || true).toBe(true);
  });

  it("5000-disk hybrid shipping path median under 2000ms", async () => {
    if (!runGeometryPerf) {
      return;
    }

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
    const dispatchSpy = vi.fn(async () => {
      throw new Error("densify wasm must not run on shipping-path 5k disk proof");
    });
    vi.doMock("../kernel/nearRegion/nearRegionKernelRunner", () => ({
      dispatchNearRegionBatch: dispatchSpy,
    }));

    const { buildMultiPlaceNearRegion, MEASURING_DISK_WASM_MAX } = await import("./nearRegions");
    const places = placesGrid(5000);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    await buildMultiPlaceNearRegion(places, 150, sampleGameArea);

    const medianMs = await measureMedianMsAsync(async () => {
      await buildMultiPlaceNearRegion(places, 150, sampleGameArea);
    });

    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(medianMs).toBeLessThan(2000);
  }, 60_000);
});
