import { deserializeMatchingFeatures } from "@/domain/geo/matchingAdapters";
import {
  buildMatchingEliminationRegion,
  buildSameNearestRegion,
} from "../../geometry/measuring/matchingGeometry";
import { persistEliminationOrDeferPoint } from "../../geometry/progressive/persistEliminationOrDeferPoint";
import { persistSlimPolygonFeature } from "../../geometry/progressive/persistSlim";
import type { AnnotationRecord, GameArea } from "../../map/annotations";
import { MAP_ANNOTATION_COLORS } from "../../map/annotations/mapAnnotationColors";
import type { PendingQuestionRecord } from "../../session/activity/sessionChat";
import { deferredPointFromPendingPlacement } from "../deferredSeekerPoint";
import type { MatchingAnswer } from "../matchingQuestions";

export type MatchingPendingReply = MatchingAnswer | "null";

export function matchingAnswerFromReplyId(replyId: string): MatchingPendingReply | null {
  if (replyId === "yes" || replyId === "no" || replyId === "null") {
    return replyId;
  }

  return null;
}

export async function resolveMatchingPendingQuestion(
  pending: PendingQuestionRecord,
  answer: MatchingPendingReply,
  gameArea: GameArea,
): Promise<Omit<AnnotationRecord, "id" | "sessionId" | "status"> | null> {
  const metadata = pending.placement.metadata;
  const featuresJson = metadata.matchingFeaturesJson;
  const matchingNullAnswer = metadata.matchingNullAnswer === true || answer === "null";

  if (typeof featuresJson !== "string") {
    return null;
  }

  const geometry = JSON.parse(pending.placement.geometryJson) as AnnotationRecord["geometry"];

  if (matchingNullAnswer) {
    return {
      type: "matching",
      geometry,
      metadata: {
        ...metadata,
        createdAt: new Date().toISOString(),
        ...(answer === "yes" || answer === "no" ? { matchingAnswer: answer } : {}),
        matchingNullAnswer: true,
        color: MAP_ANNOTATION_COLORS.elimination,
      },
    };
  }

  if (answer !== "yes" && answer !== "no") {
    return null;
  }

  const seekerFeatureId = metadata.matchingNearestFeatureId;
  if (typeof seekerFeatureId !== "string") {
    return null;
  }

  const features = deserializeMatchingFeatures(featuresJson);

  const boundaryRegion = await buildSameNearestRegion(features, seekerFeatureId, gameArea);
  const eliminationRegion = await buildMatchingEliminationRegion(
    features,
    seekerFeatureId,
    gameArea,
    answer,
  );

  if (!boundaryRegion || !eliminationRegion) {
    return null;
  }

  const slimmedBoundary = persistSlimPolygonFeature(boundaryRegion);
  const persisted = persistEliminationOrDeferPoint({
    elimination: eliminationRegion,
    deferPoint: deferredPointFromPendingPlacement(pending),
  });

  if (persisted.kind === "unavailable") {
    return null;
  }

  return {
    type: "matching",
    geometry: persisted.geometry,
    metadata: {
      ...metadata,
      createdAt: new Date().toISOString(),
      matchingAnswer: answer,
      ...(slimmedBoundary.ok
        ? { matchingBoundaryJson: JSON.stringify(slimmedBoundary.feature) }
        : {}),
      color: MAP_ANNOTATION_COLORS.elimination,
    },
  };
}
