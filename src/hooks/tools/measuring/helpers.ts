import type { Feature, LineString, MultiPolygon, Polygon } from "geojson";
import type { MeasuringPlace } from "@/domain/geo/types";
import type { LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import {
  type MeasuringFromKind,
  type MeasuringLocationCategory,
  type MeasuringSubject,
  measuringTargetKind,
  measuringUsesAllPlacesInArea,
} from "@/domain/questions";
import type { SessionRulesInput } from "@/domain/session/rules";

export function measuringCommitReady(input: {
  measuringSubject: MeasuringSubject;
  measuringLoading: boolean;
  resolvedCoastSegmentsLength: number;
}): boolean {
  if (input.measuringLoading) {
    return false;
  }
  if (input.measuringSubject !== "coastline") {
    return true;
  }
  return input.resolvedCoastSegmentsLength > 0;
}

export function usesDebouncedSeekerResolve(
  subject: MeasuringSubject,
  kind: MeasuringFromKind,
  session?: SessionRulesInput,
): boolean {
  const targetKind = measuringTargetKind(kind, session);
  return (
    subject === "coastline" ||
    subject === "sea_level" ||
    measuringUsesAllPlacesInArea(kind, session) ||
    targetKind === "linear" ||
    targetKind === "polygon"
  );
}

export function buildStoredMeasuringRegionInput(input: {
  measuringSubject: MeasuringSubject;
  measuringLocationCategory: MeasuringLocationCategory | null;
  measuringDistanceMeters: number | null;
  measuringTargetPoint: LatLngTuple | null;
  measuringPlaces: MeasuringPlace[];
  measuringCoastSegments: Feature<LineString>[];
  measuringSeaLevelNearRegion: Feature<Polygon | MultiPolygon> | null;
  usesAllPlacesInArea: boolean;
}) {
  return {
    measuringSubject: input.measuringSubject,
    measuringLocationCategory: input.measuringLocationCategory,
    measuringDistanceMeters: input.measuringDistanceMeters,
    measuringTargetPoint: input.measuringTargetPoint,
    measuringPlaces: input.usesAllPlacesInArea ? [] : input.measuringPlaces,
    measuringCoastSegments: input.measuringCoastSegments,
    measuringSeaLevelNearRegion: input.measuringSeaLevelNearRegion,
    usesAllPlacesInArea: input.usesAllPlacesInArea,
  };
}
