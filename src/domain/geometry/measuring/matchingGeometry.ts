import intersect from "@turf/intersect";
import simplify from "@turf/simplify";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import {
  matchingFeaturesEligibleForNearest,
  matchingFeaturesToAdminDivisions,
} from "../../geo/matchingAdapters";
import type { MatchingFeature } from "../../geo/types";
import type { GameArea } from "../../map/annotations";
import type { MatchingAnswer } from "../../questions/matchingQuestions";
import {
  buildAdminDivisionBoundaryPreview,
  buildAdminDivisionEliminationRegion,
  findAdminDivisionById,
} from "../gameArea/adminDivisionGeometry";
import { gameAreaToPolygon, safeDifference } from "../gameArea/geometry";
import { getCachedVoronoiCellsAsync, matchingSitesFingerprint } from "../voronoi/voronoiCellCache";
import { voronoiCellSiteId } from "../voronoi/voronoiCellSiteId";

const SIMPLIFY_TOLERANCE = 0.000012;

function clipToGameArea(
  feature: Feature<Polygon | MultiPolygon>,
  gameArea: GameArea,
): Feature<Polygon | MultiPolygon> | null {
  const gameFeature = gameAreaToPolygon(gameArea);
  try {
    const clipped = intersect({
      type: "FeatureCollection",
      features: [gameFeature, feature],
    });

    if (
      clipped &&
      (clipped.geometry.type === "Polygon" || clipped.geometry.type === "MultiPolygon")
    ) {
      return clipped as Feature<Polygon | MultiPolygon>;
    }
  } catch {
    /* polyclip / intersect can throw on complex polygons */
  }

  return null;
}

async function buildSameNearestRegionFromVoronoi(
  features: MatchingFeature[],
  seekerFeatureId: string,
  gameArea: GameArea,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  const fingerprint = matchingSitesFingerprint(features);
  const cells = await getCachedVoronoiCellsAsync(
    fingerprint,
    features.map((feature) => ({
      lng: feature.point[1],
      lat: feature.point[0],
      properties: { featureId: feature.id },
    })),
  );

  const seekerCell = cells.features.find(
    (cell) => voronoiCellSiteId(cell, ["featureId"]) === seekerFeatureId,
  );

  if (
    !seekerCell ||
    (seekerCell.geometry.type !== "Polygon" && seekerCell.geometry.type !== "MultiPolygon")
  ) {
    return null;
  }

  const clipped = clipToGameArea(seekerCell as Feature<Polygon | MultiPolygon>, gameArea);
  if (!clipped) {
    return null;
  }

  try {
    return simplify(clipped, {
      tolerance: SIMPLIFY_TOLERANCE,
      highQuality: true,
    }) as Feature<Polygon | MultiPolygon>;
  } catch {
    return clipped;
  }
}

export async function buildSameNearestRegion(
  features: MatchingFeature[],
  seekerFeatureId: string,
  gameArea: GameArea,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  const adminDivisions = matchingFeaturesToAdminDivisions(features);
  if (adminDivisions) {
    const division = findAdminDivisionById(adminDivisions, seekerFeatureId);
    if (!division) {
      return null;
    }

    return buildAdminDivisionBoundaryPreview(division, gameArea);
  }

  const eligible = matchingFeaturesEligibleForNearest(features);
  if (eligible.length === 0) {
    return null;
  }

  const seeker =
    eligible.find((site) => site.id === seekerFeatureId) ??
    features.find((feature) => feature.id === seekerFeatureId);
  if (!seeker) {
    return null;
  }

  const sites = eligible.some((site) => site.id === seekerFeatureId)
    ? eligible
    : [...eligible, seeker];

  if (sites.length === 1) {
    return gameAreaToPolygon(gameArea);
  }

  return buildSameNearestRegionFromVoronoi(sites, seekerFeatureId, gameArea);
}

export async function buildMatchingEliminationRegion(
  features: MatchingFeature[],
  seekerFeatureId: string,
  gameArea: GameArea,
  answer: MatchingAnswer,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  const adminDivisions = matchingFeaturesToAdminDivisions(features);
  if (adminDivisions) {
    const division = findAdminDivisionById(adminDivisions, seekerFeatureId);
    if (!division) {
      return null;
    }

    return buildAdminDivisionEliminationRegion(division, gameArea, answer);
  }

  const sameNearestRegion = await buildSameNearestRegion(features, seekerFeatureId, gameArea);

  if (!sameNearestRegion) {
    return null;
  }

  return matchingEliminationFromSameNearestRegion(sameNearestRegion, gameArea, answer);
}

const EMPTY_MATCHING_ELIMINATION: Feature<MultiPolygon> = {
  type: "Feature",
  properties: {},
  geometry: { type: "MultiPolygon", coordinates: [] },
};

export function matchingEliminationFromSameNearestRegion(
  sameNearestRegion: Feature<Polygon | MultiPolygon>,
  gameArea: GameArea,
  answer: MatchingAnswer,
): Feature<Polygon | MultiPolygon> {
  if (answer === "no") {
    return sameNearestRegion;
  }

  // Sole in-area site: same-nearest is the whole play area, so outside-the-cell
  // difference is empty (valid yes elimination, nothing to shade).
  return (
    safeDifference(gameAreaToPolygon(gameArea), sameNearestRegion) ?? EMPTY_MATCHING_ELIMINATION
  );
}
