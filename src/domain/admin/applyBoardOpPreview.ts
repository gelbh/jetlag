import type { Feature, LineString } from "geojson";
import { distanceBetweenPoints } from "../geometry/gameArea/distance";
import { lineEndpointsFromFeature } from "../geometry/gameArea/geometryParsing";
import type { AnnotationRecord } from "../map/annotations";
import {
  type ThermometerAnswer,
  thermometerHotterTowards,
} from "../questions/thermometerQuestions";

export const BULK_BOARD_OP_CAP = 20;

export type BoardOpPreviewAction =
  | "softDeleteAnnotation"
  | "restoreAnnotation"
  | "recomputeThermometerFromHide"
  | "softDeleteAnnotations"
  | "restoreAnnotations";

export type BoardOpPreview =
  | {
      action: "softDeleteAnnotation" | "restoreAnnotation";
      annotationId: string;
    }
  | {
      action: "recomputeThermometerFromHide";
      annotationId: string;
      hide?: { lat: number; lng: number };
    }
  | {
      action: "softDeleteAnnotations" | "restoreAnnotations";
      annotationIds: readonly string[];
    };

/**
 * Ops recompute: same A/B hotter rule as `truthThermometer` (end = B), without the
 * near-edge unavailable bailout so admin can always rewrite shade from the hide.
 */
export function computeThermometerAnswerFromHide(
  pointA: { lng: number; lat: number },
  pointB: { lng: number; lat: number },
  hide: { lng: number; lat: number },
): { answer: ThermometerAnswer; hotterTowards: "a" | "b" } {
  const distanceToA = distanceBetweenPoints([hide.lat, hide.lng], [pointA.lat, pointA.lng]);
  const distanceToB = distanceBetweenPoints([hide.lat, hide.lng], [pointB.lat, pointB.lng]);
  const answer: ThermometerAnswer = distanceToB + 1e-6 < distanceToA ? "hotter" : "colder";
  return { answer, hotterTowards: thermometerHotterTowards(answer) };
}

export function thermometerEndpointsFromAnnotation(
  annotation: AnnotationRecord,
): { pointA: { lng: number; lat: number }; pointB: { lng: number; lat: number } } | null {
  if (annotation.type !== "thermometer" || annotation.geometry.geometry?.type !== "LineString") {
    return null;
  }
  const endpoints = lineEndpointsFromFeature(annotation.geometry as Feature<LineString>);
  if (!endpoints) {
    return null;
  }
  return {
    pointA: { lat: endpoints.start[0], lng: endpoints.start[1] },
    pointB: { lat: endpoints.end[0], lng: endpoints.end[1] },
  };
}

function previewIds(op: BoardOpPreview): ReadonlySet<string> {
  if (op.action === "softDeleteAnnotations" || op.action === "restoreAnnotations") {
    return new Set(op.annotationIds);
  }
  return new Set([op.annotationId]);
}

export function applyBoardOpPreview(
  annotations: readonly AnnotationRecord[],
  op: BoardOpPreview,
): AnnotationRecord[] {
  const ids = previewIds(op);
  return annotations.map((annotation) => {
    if (!ids.has(annotation.id)) {
      return annotation;
    }

    switch (op.action) {
      case "softDeleteAnnotation":
      case "softDeleteAnnotations":
        return { ...annotation, status: "deleted" };
      case "restoreAnnotation":
      case "restoreAnnotations":
        return { ...annotation, status: "active" };
      case "recomputeThermometerFromHide": {
        if (!op.hide) {
          return annotation;
        }
        const endpoints = thermometerEndpointsFromAnnotation(annotation);
        if (!endpoints) {
          return annotation;
        }
        const { answer, hotterTowards } = computeThermometerAnswerFromHide(
          endpoints.pointA,
          endpoints.pointB,
          op.hide,
        );
        return {
          ...annotation,
          status: "active",
          metadata: {
            ...annotation.metadata,
            thermometerAnswer: answer,
            hotterTowards,
          },
        };
      }
      default: {
        const _exhaustive: never = op;
        return _exhaustive;
      }
    }
  });
}
