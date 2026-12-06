import type { PolygonFeature } from "../kernel/types";
import { dispatchUnionPolygonFeatures } from "../kernel/union/unionKernelRunner";

export const POLYGON_UNION_SLICE_BATCH = 8;

export async function unionPolygonFeaturesInSlices(
  features: readonly PolygonFeature[],
  options?: { batchSize?: number; yieldFn?: () => Promise<void> },
): Promise<PolygonFeature | null> {
  const batchSize = options?.batchSize ?? POLYGON_UNION_SLICE_BATCH;
  const yieldFn = options?.yieldFn;

  if (features.length === 0) {
    return null;
  }
  if (features.length === 1) {
    return features[0] ?? null;
  }

  let running: PolygonFeature | null = null;
  for (let i = 0; i < features.length; i += batchSize) {
    const batch = features.slice(i, i + batchSize);
    const batchUnion = await dispatchUnionPolygonFeatures(batch);
    if (running && batchUnion) {
      running = await dispatchUnionPolygonFeatures([running, batchUnion]);
    } else {
      running = running ?? batchUnion;
    }
    if (i + batchSize < features.length && yieldFn) {
      await yieldFn();
    }
  }
  return running;
}
