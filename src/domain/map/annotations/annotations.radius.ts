import { DEFAULT_RADIUS_METERS } from "../distance";
import type { AnnotationMetadata } from "./annotations";

export function pointToolRadiusFromMetadata(
  metadata: Pick<AnnotationMetadata, "radiusMeters" | "tentacleAnswerRadiusMeters">,
  fallbackMeters: number = DEFAULT_RADIUS_METERS,
): number {
  const radius = metadata.radiusMeters;
  if (typeof radius === "number" && Number.isFinite(radius) && radius > 0) {
    return radius;
  }

  const answerRadius = metadata.tentacleAnswerRadiusMeters;
  if (typeof answerRadius === "number" && Number.isFinite(answerRadius) && answerRadius > 0) {
    return answerRadius;
  }

  return fallbackMeters;
}
