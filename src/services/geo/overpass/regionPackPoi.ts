import {
  distanceBetweenPoints,
  isPointInGameArea,
  type LatLngTuple,
} from "@/domain/geometry/gameArea/geometry";
import type { GameArea, TentaclePoi } from "@/domain/map/annotations";
import type { MeasuringLocationCategory, TentacleExtendedCategoryId } from "@/domain/questions";
import {
  isPackGeoPointCategory,
  isPackGeoTentacleCategory,
  PACK_GEO_PACK_IDS,
  packGeoPoiUrl,
} from "@/domain/regions/packGeoManifest";
import type { RegionPackId } from "@/domain/regions/regionPack";
import {
  fetchAndReadWithTimeout,
  GEO_FETCH_TIMEOUT_MS,
  isTransientFetchError,
} from "@/services/core/network/fetchWithTimeout";
import { isWikidataQid } from "../parseWikidataId";
import {
  BUNDLED_POI_DEDUPE_PROXIMITY_METERS,
  collapsePoiPlaceName,
  sanitizeBundledPoiPlaces,
} from "./bundledPoiHygiene";
import type { MeasuringPlace } from "./measuringPlaces";

export interface BundledPoiPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface BundledPoiCategory {
  category: string;
  source: string;
  places: BundledPoiPlace[];
}

type MergeablePlace = {
  id: string;
  name: string;
  wikidataId?: string;
  lat?: number;
  lng?: number;
  point?: LatLngTuple;
};

const BUNDLED_POI_PACKS = new Set<RegionPackId>(PACK_GEO_PACK_IDS);

const bundleCache = new Map<string, BundledPoiCategory | null>();

function placeQid(place: { id: string; wikidataId?: string }): string | undefined {
  if (place.wikidataId && isWikidataQid(place.wikidataId)) {
    return place.wikidataId;
  }
  if (isWikidataQid(place.id)) {
    return place.id;
  }
  return undefined;
}

function mergePlacePoint(place: MergeablePlace): LatLngTuple | null {
  if (place.point) {
    return place.point;
  }
  if (typeof place.lat === "number" && typeof place.lng === "number") {
    return [place.lat, place.lng];
  }
  return null;
}

function mergePlacesByIdentity<T extends MergeablePlace>(
  overpassPlaces: T[],
  bundledPlaces: T[],
): T[] {
  const bundledByQid = new Map<string, T>();
  for (const place of bundledPlaces) {
    if (isWikidataQid(place.id)) {
      bundledByQid.set(place.id, place);
    }
  }

  const seenIds = new Set<string>();
  const seenNames: { name: string; point: LatLngTuple }[] = [];
  const seenQids = new Set<string>();
  const merged: T[] = [];

  const hasSeenNameNearby = (place: T): boolean => {
    const normalizedName = collapsePoiPlaceName(place.name);
    const point = mergePlacePoint(place);
    if (!point) {
      return false;
    }
    return seenNames.some(
      (existing) =>
        existing.name === normalizedName &&
        distanceBetweenPoints(existing.point, point) <= BUNDLED_POI_DEDUPE_PROXIMITY_METERS,
    );
  };

  const markSeen = (place: T, qid?: string) => {
    seenIds.add(place.id);
    const point = mergePlacePoint(place);
    if (point) {
      seenNames.push({ name: collapsePoiPlaceName(place.name), point });
    }
    if (qid) {
      seenQids.add(qid);
    }
  };

  for (const place of overpassPlaces) {
    const qid = placeQid(place);
    if (qid && bundledByQid.has(qid)) {
      if (!seenQids.has(qid)) {
        const bundled = bundledByQid.get(qid)!;
        merged.push(bundled);
        markSeen(bundled, qid);
      }
      continue;
    }

    merged.push(place);
    markSeen(place, qid);
  }

  for (const place of bundledPlaces) {
    if (seenIds.has(place.id)) {
      continue;
    }

    if (hasSeenNameNearby(place)) {
      continue;
    }

    const qid = placeQid(place);
    if (qid && seenQids.has(qid)) {
      continue;
    }

    markSeen(place, qid);
    merged.push(place);
  }

  return merged;
}

async function fetchPoiCategoryUrl(
  url: string,
  category: MeasuringLocationCategory,
): Promise<BundledPoiCategory | null> {
  try {
    const payload = await fetchAndReadWithTimeout(
      url,
      undefined,
      GEO_FETCH_TIMEOUT_MS,
      async (response) => (response.ok ? ((await response.json()) as BundledPoiCategory) : null),
    );
    if (!payload || !Array.isArray(payload.places)) {
      return null;
    }
    return {
      ...payload,
      places: sanitizeBundledPoiPlaces(payload.places, category),
    };
  } catch (error) {
    if (isTransientFetchError(error)) {
      throw error;
    }
    return null;
  }
}

async function loadBundledPoiCategory(
  regionPackId: RegionPackId,
  category: MeasuringLocationCategory,
  subregionId?: string,
): Promise<BundledPoiCategory | null> {
  if (!BUNDLED_POI_PACKS.has(regionPackId)) {
    return null;
  }

  const cacheKey = `${regionPackId}:${subregionId ?? ""}:${category}`;
  if (bundleCache.has(cacheKey)) {
    return bundleCache.get(cacheKey) ?? null;
  }

  try {
    if (regionPackId === "australia" && subregionId) {
      const sliced = await fetchPoiCategoryUrl(
        packGeoPoiUrl(regionPackId, category, subregionId),
        category,
      );
      if (sliced) {
        bundleCache.set(cacheKey, sliced);
        return sliced;
      }
    }

    const national = await fetchPoiCategoryUrl(packGeoPoiUrl(regionPackId, category), category);
    bundleCache.set(cacheKey, national);
    return national;
  } catch (error) {
    // Timeouts / offline say nothing about the asset; leave uncached so the next call retries.
    if (!isTransientFetchError(error)) {
      bundleCache.set(cacheKey, null);
    }
    return null;
  }
}

export function mergeTentaclePois(
  overpassPois: TentaclePoi[],
  bundledPois: TentaclePoi[],
): TentaclePoi[] {
  return mergePlacesByIdentity(overpassPois, bundledPois);
}

export async function fetchBundledTentaclePois(
  center: LatLngTuple,
  radiusMeters: number,
  categoryId: TentacleExtendedCategoryId,
  regionPackId?: RegionPackId,
  subregionId?: string,
): Promise<TentaclePoi[]> {
  if (
    !regionPackId ||
    !isPackGeoTentacleCategory(categoryId) ||
    !isPackGeoPointCategory(categoryId)
  ) {
    return [];
  }

  const bundle = await loadBundledPoiCategory(
    regionPackId,
    categoryId as MeasuringLocationCategory,
    subregionId,
  );
  if (!bundle) {
    return [];
  }

  return bundle.places
    .map((place): TentaclePoi | null => {
      const point: LatLngTuple = [place.lat, place.lng];
      const distanceMeters = distanceBetweenPoints(center, point);
      if (distanceMeters > radiusMeters) {
        return null;
      }

      return {
        id: place.id,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        category: categoryId,
      };
    })
    .filter((poi): poi is TentaclePoi => poi !== null);
}

export function mergeMeasuringPlaces(
  overpassPlaces: MeasuringPlace[],
  bundledPlaces: MeasuringPlace[],
): MeasuringPlace[] {
  return mergePlacesByIdentity(overpassPlaces, bundledPlaces);
}

export async function fetchBundledMeasuringPlaces(
  gameArea: GameArea,
  category: MeasuringLocationCategory,
  regionPackId?: RegionPackId,
  subregionId?: string,
): Promise<MeasuringPlace[]> {
  if (!regionPackId || !isPackGeoPointCategory(category)) {
    return [];
  }

  const bundle = await loadBundledPoiCategory(regionPackId, category, subregionId);
  if (!bundle) {
    return [];
  }

  return bundle.places
    .map((place) => {
      const point: LatLngTuple = [place.lat, place.lng];
      if (!isPointInGameArea(point, gameArea)) {
        return null;
      }

      return {
        id: place.id,
        name: place.name,
        point,
      } satisfies MeasuringPlace;
    })
    .filter((place): place is MeasuringPlace => place !== null);
}

export function clearBundledPoiCacheForTests(): void {
  bundleCache.clear();
}
