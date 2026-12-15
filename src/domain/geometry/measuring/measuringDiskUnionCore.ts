import turfCircle from "@turf/circle";
import { point as turfPoint } from "@turf/helpers";
import intersect from "@turf/intersect";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { GameArea } from "../../map/annotations";
import { gameAreaToPolygon, type LatLngTuple } from "../gameArea/geometryCore";
import { wasmUnionDisksArc } from "../kernel/diskUnion/diskUnionWasm";
import {
  diskUnionNeedsLngFrame,
  placesMidLng,
  shiftGameArea,
  shiftLatLngTuples,
  unshiftGeoJsonFeature,
} from "./diskUnionLngFrame";

const NEAR_REGION_DISK_STEPS = 64;

export type MeasuringDiskUnionInput = {
  places: LatLngTuple[];
  distanceMeters: number;
  gameArea: GameArea;
};

export function buildLocationNearRegion(
  target: LatLngTuple,
  distanceMeters: number,
  gameArea: GameArea,
): Feature<Polygon | MultiPolygon> | null {
  if (distanceMeters <= 0) {
    return null;
  }

  const buffered = turfCircle(turfPoint([target[1], target[0]]), distanceMeters / 1000, {
    steps: NEAR_REGION_DISK_STEPS,
    units: "kilometers",
  });

  if (
    !buffered ||
    (buffered.geometry.type !== "Polygon" && buffered.geometry.type !== "MultiPolygon")
  ) {
    return null;
  }

  const gameFeature = gameAreaToPolygon(gameArea);
  const clipped = intersect({
    type: "FeatureCollection",
    features: [gameFeature, buffered as Feature<Polygon | MultiPolygon>],
  });

  if (
    !clipped ||
    (clipped.geometry.type !== "Polygon" && clipped.geometry.type !== "MultiPolygon")
  ) {
    return null;
  }

  return clipped as Feature<Polygon | MultiPolygon>;
}

export async function buildMultiPlaceNearRegionFromDisks(
  places: readonly LatLngTuple[],
  distanceMeters: number,
  gameArea: GameArea,
  _chunked: boolean,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  if (places.length === 0 || distanceMeters <= 0) {
    return null;
  }

  if (places.length === 1) {
    return buildLocationNearRegion(places[0], distanceMeters, gameArea);
  }

  let unionPlaces = places;
  let clipArea = gameArea;
  let refLng: number | null = null;
  if (diskUnionNeedsLngFrame(gameArea, places, distanceMeters)) {
    refLng = placesMidLng(places);
    unionPlaces = shiftLatLngTuples(places, refLng);
    clipArea = shiftGameArea(gameArea, refLng);
  }

  const disks = unionPlaces.map((center) => ({
    center,
    radiusMeters: distanceMeters,
  }));

  let nearRegion: Feature<Polygon | MultiPolygon> | null;
  try {
    nearRegion = await wasmUnionDisksArc(disks);
  } catch (error) {
    console.warn("[geometry] measuring disk union wasm failed; returning null", error);
    return null;
  }

  if (
    !nearRegion ||
    (nearRegion.geometry.type !== "Polygon" && nearRegion.geometry.type !== "MultiPolygon")
  ) {
    return null;
  }

  const gameFeature = gameAreaToPolygon(clipArea);
  const clipped = intersect({
    type: "FeatureCollection",
    features: [gameFeature, nearRegion],
  });

  if (
    !clipped ||
    (clipped.geometry.type !== "Polygon" && clipped.geometry.type !== "MultiPolygon")
  ) {
    return null;
  }

  const clippedFeature = clipped as Feature<Polygon | MultiPolygon>;
  if (refLng === null) {
    return clippedFeature;
  }

  return unshiftGeoJsonFeature(clippedFeature, refLng, places[0][1]);
}
