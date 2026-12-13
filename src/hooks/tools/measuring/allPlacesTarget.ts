import type { MeasuringPlace } from "@/domain/geo/types";
import { distanceBetweenPoints, type LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import {
  applyMeasuringPlaceBudget,
  MEASURING_ALL_PLACES_SOFT_CAP,
} from "@/domain/geometry/measuring/measuringPlaceBudget";
import type { AnnotationRecord } from "@/domain/map/annotations";
import { poiPinsForCategory } from "@/domain/map/annotations/poiPinCategories";
import {
  type MeasuringFromKind,
  type MeasuringLocationCategory,
  measuringBudgetedMultiPlaceTargetLabel,
} from "@/domain/questions";
import {
  manualPinAsMeasuringPlace,
  setupPinsForCategory,
} from "@/domain/session/catalog/sessionCustomCatalog";
import type { SessionCustomLocationPin } from "@/domain/session/catalog/sessionCustomContent";
import type { SessionRulesInput } from "@/domain/session/rules";

export function resolveAllPlacesTarget(input: {
  seekerPoint: LatLngTuple;
  fetched: MeasuringPlace[];
  customLocationPins: readonly SessionCustomLocationPin[];
  annotations: readonly AnnotationRecord[];
  category: MeasuringLocationCategory;
  kind: MeasuringFromKind;
  session?: SessionRulesInput;
  placesTotal?: number;
  mustKeep?: { id: string; name?: string; point: LatLngTuple };
}): {
  places: MeasuringPlace[];
  targetPoint: LatLngTuple;
  targetPlaceId: string;
  targetName: string;
  distanceMeters: number;
} | null {
  const { fetched, category } = input;
  const pinPlaces = [
    ...setupPinsForCategory(input.customLocationPins, category).map(manualPinAsMeasuringPlace),
    ...poiPinsForCategory(input.annotations, category),
  ];
  const fetchedIds = new Set(fetched.map((place) => place.id));
  const extraPins = pinPlaces.filter((place) => !fetchedIds.has(place.id));
  const merged = [...fetched, ...extraPins];
  const keptPlace = placeForMustKeep(merged, input.mustKeep);
  const pool =
    keptPlace && !merged.some((place) => place.id === keptPlace.id)
      ? [...merged, keptPlace]
      : merged;

  const nearest = nearestPlace(pool, input.seekerPoint);
  if (!nearest) {
    return null;
  }
  const pinsAlreadyFetched = pinPlaces.flatMap((pin) => {
    const match = fetched.find((place) => place.id === pin.id);
    return match ? [match] : [];
  });
  const mustKeep = uniqueById([
    ...extraPins,
    ...pinsAlreadyFetched,
    nearest.place,
    ...(keptPlace ? [keptPlace] : []),
  ]);
  const places = capMergedPlaces(pool, mustKeep);
  const total = (input.placesTotal ?? fetched.length) + extraPins.length;

  return {
    places,
    targetPoint: nearest.place.point,
    targetPlaceId: nearest.place.id,
    targetName: measuringBudgetedMultiPlaceTargetLabel(
      places.length,
      total,
      input.kind,
      input.session,
    ),
    distanceMeters: nearest.distanceMeters,
  };
}

function placeForMustKeep(
  merged: readonly MeasuringPlace[],
  mustKeep: { id: string; name?: string; point: LatLngTuple } | undefined,
): MeasuringPlace | null {
  if (!mustKeep) {
    return null;
  }
  const byId = merged.find((place) => place.id === mustKeep.id);
  if (byId) {
    return byId;
  }
  const byPoint = merged.find(
    (place) => place.point[0] === mustKeep.point[0] && place.point[1] === mustKeep.point[1],
  );
  if (byPoint) {
    return byPoint;
  }
  return {
    id: mustKeep.id,
    name: mustKeep.name ?? mustKeep.id,
    point: mustKeep.point,
  };
}

function nearestPlace(
  places: readonly MeasuringPlace[],
  seekerPoint: LatLngTuple,
): { place: MeasuringPlace; distanceMeters: number } | null {
  const first = places[0];
  if (!first) {
    return null;
  }
  let place = first;
  let distanceMeters = distanceBetweenPoints(seekerPoint, place.point);
  for (const candidate of places) {
    const candidateDistance = distanceBetweenPoints(seekerPoint, candidate.point);
    if (candidateDistance < distanceMeters) {
      place = candidate;
      distanceMeters = candidateDistance;
    }
  }
  return { place, distanceMeters };
}

function uniqueById(places: readonly MeasuringPlace[]): MeasuringPlace[] {
  const seen = new Set<string>();
  const unique: MeasuringPlace[] = [];
  for (const place of places) {
    if (seen.has(place.id)) {
      continue;
    }
    seen.add(place.id);
    unique.push(place);
  }
  return unique;
}

function capMergedPlaces(
  pool: readonly MeasuringPlace[],
  mustKeep: readonly MeasuringPlace[],
): MeasuringPlace[] {
  const mustKeepIds = new Set(mustKeep.map((place) => place.id));
  const poolIds = new Set(pool.map((place) => place.id));
  if (
    pool.length <= MEASURING_ALL_PLACES_SOFT_CAP &&
    mustKeep.every((place) => poolIds.has(place.id))
  ) {
    return [...pool];
  }

  const leftover = pool.filter((place) => !mustKeepIds.has(place.id));
  const slots = Math.max(0, MEASURING_ALL_PLACES_SOFT_CAP - mustKeep.length);
  const locked = mustKeep.map((place) =>
    place.budgetLocked ? place : { ...place, budgetLocked: true as const },
  );
  if (slots === 0 || leftover.length === 0) {
    return locked;
  }
  if (leftover.length <= slots) {
    return [...locked, ...leftover];
  }
  return [...locked, ...applyMeasuringPlaceBudget(leftover, slots).places];
}
