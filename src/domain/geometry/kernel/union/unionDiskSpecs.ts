import { CircleUnion } from "circle-union";
import type { DiskSpec, PolygonFeature } from "../types";

export function unionDiskSpecs(disks: readonly DiskSpec[]): PolygonFeature | null {
  if (disks.length === 0) {
    return null;
  }

  const circleUnion = new CircleUnion(disks.length);
  for (const disk of disks) {
    circleUnion.add(disk.center[1], disk.center[0], disk.radiusMeters / 1000);
  }

  return {
    type: "Feature",
    properties: {},
    geometry: circleUnion.geojson(),
  };
}
