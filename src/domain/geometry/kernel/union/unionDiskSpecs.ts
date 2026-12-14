import { CircleUnion } from "circle-union";
import { createYieldBudget, yieldToMain } from "../../../../services/core/progress/yieldToMain";
import type { DiskSpec, PolygonFeature } from "../types";

const MEASURING_DISK_UNION_BATCH = 128;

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

export async function unionDiskSpecsWithYield(
  disks: readonly DiskSpec[],
  options?: { batchSize?: number; budgetMs?: number },
): Promise<PolygonFeature | null> {
  if (disks.length === 0) {
    return null;
  }

  const batchSize = options?.batchSize ?? MEASURING_DISK_UNION_BATCH;
  const yieldBudget = createYieldBudget(options?.budgetMs);
  const circleUnion = new CircleUnion(disks.length);
  for (let start = 0; start < disks.length; start += batchSize) {
    const end = Math.min(start + batchSize, disks.length);
    for (let index = start; index < end; index += 1) {
      const disk = disks[index]!;
      circleUnion.add(disk.center[1], disk.center[0], disk.radiusMeters / 1000);
    }
    await yieldBudget();
  }

  // ponytail: circle-union defers compute to geojson(); always yield so chrome can paint before that sync stall
  await yieldToMain();

  return {
    type: "Feature",
    properties: {},
    geometry: circleUnion.geojson(),
  };
}
