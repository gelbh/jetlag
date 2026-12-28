import { matchingFeaturesEligibleForNearest } from "@/domain/geo/matchingAdapters";
import type { LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import type { GameArea } from "@/domain/map/annotations";
import {
  getMatchingCategory,
  isMatchingCategoryAvailable,
  isMatchingCategoryEnabled,
  type MatchingCategoryId,
} from "@/domain/questions";
import { isAbortError } from "@/services/core/network/anySignal";
import { overpassErrorMessage } from "@/services/core/overpass/overpassClient";
import {
  countMatchingFeaturesInPlayArea,
  fetchMatchingFeaturesInArea,
  type MatchingFeature,
  type MatchingFetchOptions,
  matchingResolveFailureMessage,
  pickMatchingFeatureForAnchor,
} from "@/services/geo/matching";

export interface ResolveMatchingAnchorResult {
  features: MatchingFeature[];
  featureCount: number;
  inPlayAreaFeatureCount: number;
  nearestFeatureId: string | null;
  nearestFeatureName: string | null;
  nearestFeaturePoint: LatLngTuple | null;
  distanceMeters: number | null;
  nearestOutsidePlayArea: boolean;
  nullAnswer: boolean;
  error: string | null;
}

export function shouldApplyMatchingAnchorPhase(lastAppliedPhase: number, phase: 0 | 1): boolean {
  return phase >= lastAppliedPhase;
}

export function reconcileLockedMatchingNearest(
  features: MatchingFeature[],
  lockedId: string | null,
  lockedName: string | null,
): {
  nearestFeatureId: string;
  nearestFeatureName: string;
  nearestFeaturePoint: LatLngTuple;
} | null {
  if (!lockedId) {
    return null;
  }

  const candidates = matchingFeaturesEligibleForNearest(features);

  const stillPresent = candidates.find((feature) => feature.id === lockedId);
  if (stillPresent) {
    return {
      nearestFeatureId: stillPresent.id,
      nearestFeatureName: stillPresent.name,
      nearestFeaturePoint: stillPresent.point,
    };
  }

  const normalized = lockedName?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  if (!normalized) {
    return null;
  }

  const byName = candidates.find(
    (feature) => feature.name.trim().toLowerCase().replace(/\s+/g, " ") === normalized,
  );
  if (!byName) {
    return null;
  }

  return {
    nearestFeatureId: byName.id,
    nearestFeatureName: byName.name,
    nearestFeaturePoint: byName.point,
  };
}

export function buildResolveMatchingAnchorResult(
  seekerPoint: LatLngTuple,
  categoryId: MatchingCategoryId,
  features: MatchingFeature[],
): ResolveMatchingAnchorResult {
  const featureCount = features.length;
  const inPlayAreaFeatureCount = countMatchingFeaturesInPlayArea(features);

  if (features.length === 0) {
    return {
      features,
      featureCount,
      inPlayAreaFeatureCount,
      nearestFeatureId: null,
      nearestFeatureName: null,
      nearestFeaturePoint: null,
      distanceMeters: null,
      nearestOutsidePlayArea: false,
      nullAnswer: true,
      error: null,
    };
  }

  const category = getMatchingCategory(categoryId);
  const usesContainment =
    category.resolver === "reverseGeocodeAdmin" || category.resolver === "landmass";

  const nearest = pickMatchingFeatureForAnchor(seekerPoint, features, categoryId);

  if (!nearest) {
    if (!usesContainment) {
      return {
        features,
        featureCount,
        inPlayAreaFeatureCount,
        nearestFeatureId: null,
        nearestFeatureName: null,
        nearestFeaturePoint: null,
        distanceMeters: null,
        nearestOutsidePlayArea: false,
        nullAnswer: true,
        error: null,
      };
    }

    return {
      features,
      featureCount,
      inPlayAreaFeatureCount,
      nearestFeatureId: null,
      nearestFeatureName: null,
      nearestFeaturePoint: null,
      distanceMeters: null,
      nearestOutsidePlayArea: false,
      nullAnswer: features.length === 0,
      error: matchingResolveFailureMessage(categoryId, features.length),
    };
  }

  return {
    features,
    featureCount,
    inPlayAreaFeatureCount,
    nearestFeatureId: nearest.id,
    nearestFeatureName: nearest.name,
    nearestFeaturePoint: nearest.point,
    distanceMeters: usesContainment ? null : nearest.distanceMeters,
    nearestOutsidePlayArea: false,
    nullAnswer: false,
    error: null,
  };
}

export async function resolveMatchingAnchor(input: {
  seekerPoint: LatLngTuple;
  categoryId: MatchingCategoryId;
  gameArea: GameArea;
  matchingFetchOptions: MatchingFetchOptions;
  onEnrich?: (result: ResolveMatchingAnchorResult) => void;
}): Promise<ResolveMatchingAnchorResult> {
  const { seekerPoint, categoryId, gameArea, matchingFetchOptions, onEnrich } = input;

  if (!isMatchingCategoryEnabled(categoryId) || !isMatchingCategoryAvailable(categoryId)) {
    return {
      features: [],
      featureCount: 0,
      inPlayAreaFeatureCount: 0,
      nearestFeatureId: null,
      nearestFeatureName: null,
      nearestFeaturePoint: null,
      distanceMeters: null,
      nearestOutsidePlayArea: false,
      nullAnswer: false,
      error: "This matching category is not available yet.",
    };
  }

  try {
    const features = await fetchMatchingFeaturesInArea(gameArea, categoryId, {
      ...matchingFetchOptions,
      onEnrich: onEnrich
        ? (enrichedFeatures) => {
            onEnrich(buildResolveMatchingAnchorResult(seekerPoint, categoryId, enrichedFeatures));
          }
        : undefined,
    });

    return buildResolveMatchingAnchorResult(seekerPoint, categoryId, features);
  } catch (error) {
    // Cancelled or superseded: the caller resets its own UI, so no error text.
    if (isAbortError(error)) {
      throw error;
    }
    return {
      features: [],
      featureCount: 0,
      inPlayAreaFeatureCount: 0,
      nearestFeatureId: null,
      nearestFeatureName: null,
      nearestFeaturePoint: null,
      distanceMeters: null,
      nearestOutsidePlayArea: false,
      nullAnswer: false,
      error: overpassErrorMessage(error, "Couldn't resolve nearest feature."),
    };
  }
}
