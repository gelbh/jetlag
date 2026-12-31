// Build-time fill scripts import this module via jiti (e.g. scripts/geo/fill-pack.mjs).

import { haversineMeters } from "@/domain/geometry/gameArea/distance";
import { isWikidataQid } from "../parseWikidataId";

export interface BundledPoiPlaceLike {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export const BUNDLED_POI_DEDUPE_PROXIMITY_METERS = 150;

const REJECTED_BUNDLED_POI_QIDS = new Set(["Q3062726", "Q15267452"]);

const TYPO_FIXES: readonly [RegExp, string][] = [[/\bsqaure\b/g, "square"]];

const PARK_NOISE_SUFFIX = /\s+(park|playground|square|plaza|playfield)$/;

const STREET_SUFFIX = /\b(st|rd|dr|ave|blvd|boulevard|road|street|avenue|drive)\.?$/;

const FORMER_FACILITY_NAME = /^(ancien(ne)?|former|ehemalig\w*)\b/;

const THEATER_VENUE_NAME = /\bth[eé][aâ]tre\b/;

const PARK_EXCLUSIONS: readonly RegExp[] = [
  /school/,
  /\b(stadium|arena|ballfield)\b/,
  /hadlock/,
  /snow storage/,
  /open ?space/,
  /\bpaths\b/,
  /\bpromenade\b/,
  /\bplayfield\b/,
  /\bshoreway\b/,
  /\bpreserve\b/,
  /\bsanctuary\b/,
  /\boutdoor gym\b/,
  /\b(industrial|business|office|retail|science)\s+park\b/,
  /parc d['']activit/,
  /parc international d['']entreprises/,
  /\bd['']entreprises\b/,
  /\bgolf\b/,
  /\bcountry club\b/,
  /\bcemetery\b/,
  /\bbeach\b/,
  THEATER_VENUE_NAME,
  /\baquarium\b/,
];

const HOSPITAL_EXCLUSIONS: readonly RegExp[] = [/\bclinic\b/, /\bdental\b/, /\bveterinar/];

const MUSEUM_EXCLUSIONS: readonly RegExp[] = [
  /\boutdoor gym\b/,
  /\bcar park\b/,
  /\bindustrial estate\b/,
  /\bwarehouse\b/,
];

const AIRPORT_EXCLUSIONS: readonly RegExp[] = [/\baerodrome\b/, /\bheliport\b/, /\bairfield\b/];

const ZOO_EXCLUSIONS: readonly RegExp[] = [
  /\bpetting\b/,
  /\bfarm\b/,
  /\bmini\s*zoo\b/,
  /\banimal\s+shelter\b/,
  /\bgare\b/,
  /\bembarcad/,
  THEATER_VENUE_NAME,
  /\bdolphinarium\b/,
];

const AQUARIUM_EXCLUSIONS: readonly RegExp[] = [THEATER_VENUE_NAME, /\bdolphinarium\b/];

const AMUSEMENT_PARK_EXCLUSIONS: readonly RegExp[] = [THEATER_VENUE_NAME, /\bdolphinarium\b/];

const BODY_OF_WATER_EXCLUSIONS: readonly RegExp[] = [
  /\baqueduc\b/,
  /\beaux de\b/,
  /\bwading pool\b/,
  /\(historical\)/,
];

export function collapsePoiPlaceName(name: string): string {
  let collapsed = name.trim().toLowerCase().replace(/\s+/g, " ");
  collapsed = collapsed.replace(/[''`´’]/g, "'");
  collapsed = collapsed.replace(/&/g, " and ").replace(/\s+/g, " ");
  collapsed = collapsed.replace(/\./g, "");
  for (const [pattern, replacement] of TYPO_FIXES) {
    collapsed = collapsed.replace(pattern, replacement);
  }
  return collapsed;
}

export function normalizeBundledPoiName(name: string, category: string): string {
  const collapsed = collapsePoiPlaceName(name);
  if (category === "park") {
    return collapsed.replace(PARK_NOISE_SUFFIX, "");
  }
  return collapsed;
}

function isBareSquareOrPlaza(name: string): boolean {
  if (/\bsquare park\b/.test(name) || /\bplaza park\b/.test(name)) {
    return false;
  }
  if (/\bstate park\b/.test(name)) {
    return false;
  }
  return /\b(square|plaza)\b/.test(name) && !/\bpark\b/.test(name);
}

function isBareMemorial(name: string): boolean {
  return /\bmemorial\b/.test(name) && !/\bpark\b/.test(name);
}

function isNonStateParkBeach(name: string): boolean {
  return /\bbeach\b/.test(name) && !/\bstate park\b/.test(name);
}

function matchesExclusions(name: string, patterns: readonly RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(name));
}

function isEligiblePark(name: string): boolean {
  if (!name || STREET_SUFFIX.test(name)) {
    return false;
  }
  if (isBareSquareOrPlaza(name) || isBareMemorial(name)) {
    return false;
  }
  if (isNonStateParkBeach(name)) {
    return false;
  }
  return !matchesExclusions(name, PARK_EXCLUSIONS);
}

function isEligibleMuseum(name: string): boolean {
  if (matchesExclusions(name, MUSEUM_EXCLUSIONS) && !/\bmuseum\b/.test(name)) {
    return false;
  }
  if (/\barchive\b/.test(name) && !/\bmuseum\b/.test(name)) {
    return false;
  }
  if (/\bgallery\b/.test(name) && !/\bmuseum\b/.test(name)) {
    return false;
  }
  return true;
}

export function isEligibleBundledPoi(place: BundledPoiPlaceLike, category: string): boolean {
  if (REJECTED_BUNDLED_POI_QIDS.has(place.id)) {
    return false;
  }

  const name = collapsePoiPlaceName(place.name);

  // Museums often keep "Former …" in the title of an active venue.
  if (category !== "museum" && FORMER_FACILITY_NAME.test(name)) {
    return false;
  }

  switch (category) {
    case "park":
      return isEligiblePark(name);
    case "hospital":
      return !matchesExclusions(name, HOSPITAL_EXCLUSIONS);
    case "museum":
      return isEligibleMuseum(name);
    case "commercial_airport":
      return !matchesExclusions(name, AIRPORT_EXCLUSIONS);
    case "zoo":
      return !matchesExclusions(name, ZOO_EXCLUSIONS);
    case "aquarium":
      return !matchesExclusions(name, AQUARIUM_EXCLUSIONS);
    case "amusement_park":
      return !matchesExclusions(name, AMUSEMENT_PARK_EXCLUSIONS);
    case "body_of_water":
      return !matchesExclusions(name, BODY_OF_WATER_EXCLUSIONS);
    default:
      return true;
  }
}

function preferenceRank(id: string): number {
  return isWikidataQid(id) ? 0 : 1;
}

function withinProximity(a: BundledPoiPlaceLike, b: BundledPoiPlaceLike): boolean {
  return haversineMeters([a.lat, a.lng], [b.lat, b.lng]) <= BUNDLED_POI_DEDUPE_PROXIMITY_METERS;
}

function tokensSubset(candidate: string, existing: string): boolean {
  const candidateTokens = candidate.split(" ");
  const existingTokens = new Set(existing.split(" "));
  return (
    candidateTokens.every((token) => existingTokens.has(token)) ||
    existing.split(" ").every((token) => new Set(candidateTokens).has(token))
  );
}

/**
 * Two-pass dedup modeled on dedupeTransitStations:
 * 1. Exact normalized name: keep the preferred entry. rail_station keeps
 *    distant same-name stations (Jamaica exists at several locations);
 *    other categories keep one entry per name.
 * 2. Fuzzy (non-rail): drop entries whose name tokens are a subset of a kept
 *    entry (or vice versa) within 150 m, e.g. GIS "Payson" next to Wikidata
 *    "Edward Payson Park".
 */
export function dedupeBundledPoiPlaces<T extends BundledPoiPlaceLike>(
  places: readonly T[],
  category: string,
): T[] {
  const buckets = new Map<string, T[]>();
  for (const place of places) {
    const key = normalizeBundledPoiName(place.name, category);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(place);
    } else {
      buckets.set(key, [place]);
    }
  }

  const exactDeduped: T[] = [];
  for (const bucket of buckets.values()) {
    const sorted = [...bucket].sort((a, b) => preferenceRank(a.id) - preferenceRank(b.id));
    const kept: T[] = [];
    for (const place of sorted) {
      if (!kept.some((existing) => withinProximity(existing, place))) {
        kept.push(place);
      }
    }
    exactDeduped.push(...kept);
  }

  if (category === "rail_station") {
    return exactDeduped;
  }

  const sortedByPreference = [...exactDeduped].sort(
    (a, b) => preferenceRank(a.id) - preferenceRank(b.id),
  );
  const fuzzyKept: T[] = [];
  for (const place of sortedByPreference) {
    const key = normalizeBundledPoiName(place.name, category);
    const duplicate = fuzzyKept.some(
      (existing) =>
        withinProximity(existing, place) &&
        tokensSubset(key, normalizeBundledPoiName(existing.name, category)),
    );
    if (!duplicate) {
      fuzzyKept.push(place);
    }
  }

  const keptIds = new Set(fuzzyKept.map((place) => place.id));
  return exactDeduped.filter((place) => keptIds.has(place.id));
}

export function sanitizeBundledPoiPlaces<T extends BundledPoiPlaceLike>(
  places: readonly T[],
  category: string,
): T[] {
  const eligible = places.filter((place) => isEligibleBundledPoi(place, category));
  return dedupeBundledPoiPlaces(eligible, category);
}
