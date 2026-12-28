import { existsSync } from "node:fs";
import { resolve } from "node:path";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import { describe, expect, it } from "vitest";
import { destinationPoint } from "../../core/geodesicPrimitives";
import type { DiskSpec, PolygonFeature } from "../types";

const pkgEntry = resolve(
  import.meta.dirname,
  "../../../../../crates/jetlag-geometry-kernel/pkg/jetlag_geometry_kernel.js",
);
const wasmPkgReady = existsSync(pkgEntry);

const origin: [number, number] = [53.3498, -6.2603];

function overlappingDisks(count: number): DiskSpec[] {
  return Array.from({ length: count }, (_, index) => ({
    center: destinationPoint(origin, index * 400, 90),
    radiusMeters: 500,
  }));
}

function contains(feature: PolygonFeature, lat: number, lng: number): boolean {
  return booleanPointInPolygon(turfPoint([lng, lat]), feature);
}

describe.skipIf(!wasmPkgReady)("arc-native disk union wasm", () => {
  it("contains each center and excludes a far point for unions of 2 to 8 disks", async () => {
    const { wasmUnionDisksArc } = await import("./diskUnionWasm");
    for (const count of [2, 3, 4, 5, 6, 7, 8]) {
      const disks = overlappingDisks(count);
      const feature = await wasmUnionDisksArc(disks);
      expect(feature).not.toBeNull();
      for (const disk of disks) {
        const [lat, lng] = disk.center;
        expect(contains(feature!, lat, lng)).toBe(true);
      }
      const [farLat, farLng] = destinationPoint(disks[0]!.center, 8_000, 180);
      expect(contains(feature!, farLat, farLng)).toBe(false);
    }
  });
});
