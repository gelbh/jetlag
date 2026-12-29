import Flatbush from "flatbush";
import { describe, expect, it } from "vitest";
import { geoAroundFlatbush } from "./geoAroundFlatbush";

describe("geoAroundFlatbush", () => {
  it("keeps a geodesic-near box that planar neighbors would drop at high latitude", () => {
    const boxes = [
      { west: 0.1, south: 70, east: 0.11, north: 70 },
      ...Array.from({ length: 40 }, (_, i) => {
        const lat = 70.05 + i * 0.0001;
        return { west: 0, south: lat, east: 0.01, north: lat };
      }),
    ];
    const index = new Flatbush(boxes.length);
    for (const box of boxes) {
      index.add(box.west, box.south, box.east, box.north);
    }
    index.finish();

    expect(index.neighbors(0, 70, 32).includes(0)).toBe(false);
    expect(geoAroundFlatbush(index, 0, 70, 32)[0]).toBe(0);
  });

  it("returns every box nearest first across repeated queries", () => {
    const count = 500;
    const index = new Flatbush(count);
    for (let i = 0; i < count; i++) {
      const lng = ((i * 37) % count) / 10;
      index.add(lng, 0, lng, 0);
    }
    index.finish();
    const byDistance = Array.from({ length: count }, (_, i) => i).sort(
      (a, b) => ((a * 37) % count) - ((b * 37) % count),
    );

    expect(geoAroundFlatbush(index, 0, 0, 32)).toEqual(byDistance.slice(0, 32));
    expect(geoAroundFlatbush(index, 0, 0)).toEqual(byDistance);
  });
});
