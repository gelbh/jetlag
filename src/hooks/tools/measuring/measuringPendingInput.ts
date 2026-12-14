import type { Feature, LineString, MultiPolygon, Point, Polygon } from "geojson";
import { closerFurtherAnswerOptions } from "@/components/tools/shared/answers/binaryAnswerOptions";
import type { MeasuringPlace } from "@/domain/geo/types";
import type { LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import { applyMeasuringPlaceBudget } from "@/domain/geometry/measuring/measuringPlaceBudget";
import {
  type MeasuringLocationCategory,
  type MeasuringSubject,
  measuringQuestionFor,
} from "@/domain/questions";
import type { SessionRulesInput } from "@/domain/session/rules";
import type { ToolPendingInput } from "../matching/matchingPendingInput";
import { buildStoredMeasuringRegionInput } from "./helpers";

// ponytail: re-apply soft cap so a skipped fetch cap cannot reach JSON or geometry
export function budgetedMeasuringPlaces(places: readonly MeasuringPlace[]): MeasuringPlace[] {
  return applyMeasuringPlaceBudget(places).places;
}

/** Soft ceiling under Firestore's 1,048,487-byte string field limit. */
export const MEASURING_PLACES_JSON_MAX_BYTES = 900_000;

const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).length;

export function measuringPlacesJson(places: readonly MeasuringPlace[]): string {
  const budgeted = budgetedMeasuringPlaces(places);
  const encode = (maxNameLen: number | null): string =>
    JSON.stringify(
      budgeted.map((place) => ({
        id: place.id,
        name: maxNameLen === null ? place.name : place.name.slice(0, maxNameLen),
        lat: place.point[0],
        lng: place.point[1],
      })),
    );

  const full = encode(null);
  if (utf8ByteLength(full) <= MEASURING_PLACES_JSON_MAX_BYTES) {
    return full;
  }

  let lo = 0;
  let hi = budgeted.reduce((max, place) => Math.max(max, place.name.length), 0);
  let best = encode(0);
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = encode(mid);
    if (utf8ByteLength(candidate) <= MEASURING_PLACES_JSON_MAX_BYTES) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function buildMeasuringPendingInput(input: {
  seekerPoint: LatLngTuple;
  subject: MeasuringSubject;
  locationCategory: MeasuringLocationCategory;
  distanceMeters: number;
  targetPoint: LatLngTuple | null;
  targetName: string | null;
  places: MeasuringPlace[];
  coastSegments: Feature<LineString>[];
  seaLevelNearRegion: Feature<Polygon | MultiPolygon> | null;
  anchorElevationMeters: number | null;
  usesAllPlacesInArea: boolean;
  cardDraw: number | undefined;
  cardKeep: number | undefined;
  session?: SessionRulesInput;
}): ToolPendingInput {
  const { seekerPoint, subject, locationCategory, targetPoint, places, usesAllPlacesInArea } =
    input;
  const question = measuringQuestionFor(
    subject,
    subject === "location" ? locationCategory : undefined,
    input.session,
  );
  const regionInputWithoutAnswer = buildStoredMeasuringRegionInput({
    measuringSubject: subject,
    measuringLocationCategory: locationCategory,
    measuringDistanceMeters: input.distanceMeters,
    measuringTargetPoint: targetPoint,
    measuringPlaces: places,
    measuringCoastSegments: input.coastSegments,
    measuringSeaLevelNearRegion: input.seaLevelNearRegion,
    usesAllPlacesInArea,
  });

  const geometry: Feature<Point> = {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Point",
      coordinates: [seekerPoint[1], seekerPoint[0]],
    },
  };

  const metadata: Record<string, unknown> = {
    measuringSubject: subject,
    measuringLocationCategory: subject === "location" ? locationCategory : undefined,
    measuringDistanceMeters: input.distanceMeters,
    measuringAnchor: {
      lat: seekerPoint[0],
      lng: seekerPoint[1],
    },
    measuringAnchorAltitudeMeters:
      subject === "sea_level" ? (input.anchorElevationMeters ?? undefined) : undefined,
    measuringCoastPoint:
      subject === "sea_level"
        ? {
            lat: seekerPoint[0],
            lng: seekerPoint[1],
          }
        : targetPoint
          ? {
              lat: targetPoint[0],
              lng: targetPoint[1],
            }
          : undefined,
    measuringTargetName: subject === "sea_level" ? "Sea level" : (input.targetName ?? undefined),
    measuringRegionInputJson: JSON.stringify(regionInputWithoutAnswer),
  };

  if (usesAllPlacesInArea) {
    metadata.measuringPlacesJson = measuringPlacesJson(places);
  }

  return {
    promptText: question.prompt,
    replyOptions: closerFurtherAnswerOptions.map((option) => ({
      id: option.value,
      label: option.label,
    })),
    placement: {
      geometryJson: JSON.stringify(geometry),
      metadata,
    },
    cardDraw: input.cardDraw,
    cardKeep: input.cardKeep,
  };
}
