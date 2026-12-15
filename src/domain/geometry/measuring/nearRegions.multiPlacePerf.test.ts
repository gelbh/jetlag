import { describe, expect, it } from "vitest";
import type { GameArea } from "../../map/annotations";
import { buildMultiPlaceNearRegionFromDisks } from "./measuringDiskUnionCore";
import { MEASURING_DISK_WASM_MAX } from "./nearRegions";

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

describe("buildMultiPlaceNearRegionFromDisks arc-native wasm perf", () => {
  it("skips unless GEOMETRY_PERF=1", () => {
    expect(runGeometryPerf || true).toBe(true);
  });

  it("5000-disk arc-native core median under 2000ms", async () => {
    if (!runGeometryPerf) {
      return;
    }

    // jsdom has no Worker, so Comlink hop wall-time is out of band.
    const places = placesGrid(5000);
    expect(places.length).toBeGreaterThan(MEASURING_DISK_WASM_MAX);

    const warmed = await buildMultiPlaceNearRegionFromDisks(places, 150, sampleGameArea, true);
    expect(warmed?.geometry.type === "Polygon" || warmed?.geometry.type === "MultiPolygon").toBe(
      true,
    );

    const medianMs = await measureMedianMsAsync(async () => {
      await buildMultiPlaceNearRegionFromDisks(places, 150, sampleGameArea, true);
    });

    console.info(`GEOMETRY_PERF 5000-disk arc-native core median ${medianMs.toFixed(1)}ms`);
    expect(medianMs).toBeLessThan(2000);
  }, 60_000);
});
