import type { Feature, MultiPolygon, Polygon, Position } from "geojson";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";

function wrapLng(lng: number): number {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

export function shiftLng(lng: number, refLng: number): number {
  return wrapLng(lng - refLng);
}

export function unshiftLng(lng: number, refLng: number): number {
  return wrapLng(lng + refLng);
}

function polygonCoordinates(gameArea: GameArea): number[][][][] {
  switch (gameArea.type) {
    case "Polygon":
      return [gameArea.coordinates];
    case "MultiPolygon":
      return gameArea.coordinates;
    default: {
      const exhaustive: never = gameArea;
      return exhaustive;
    }
  }
}

function occupiedLngArc(lngs: readonly number[]): { start: number; span: number } | null {
  const unique = [
    ...new Set(lngs.flatMap((lng) => (Number.isFinite(lng) ? [wrapLng(lng)] : []))),
  ].sort((a, b) => a - b);
  const first = unique[0];
  if (first === undefined) {
    return null;
  }

  let maxGap = 0;
  let gapStartIndex = 0;
  for (let index = 0; index < unique.length; index += 1) {
    const current = unique[index] ?? first;
    const following = unique[index + 1];
    const next = following === undefined ? first + 360 : following;
    const gap = next - current;
    if (gap > maxGap) {
      maxGap = gap;
      gapStartIndex = index;
    }
  }

  const start = unique[(gapStartIndex + 1) % unique.length] ?? first;
  return { start, span: 360 - maxGap };
}

function gameAreaLngs(gameArea: GameArea): number[] {
  return polygonCoordinates(gameArea).flatMap((polygon) =>
    polygon.flatMap((ring) => ring.flatMap(([lng]) => (lng === undefined ? [] : [lng]))),
  );
}

export function gameAreaMidLng(gameArea: GameArea): number {
  const arc = occupiedLngArc(gameAreaLngs(gameArea));
  if (arc === null) {
    return 0;
  }
  return wrapLng(arc.start + arc.span / 2);
}

export function placesMidLng(places: readonly LatLngTuple[]): number {
  const arc = occupiedLngArc(places.map(([, lng]) => lng));
  if (arc === null) {
    return 0;
  }
  return wrapLng(arc.start + arc.span / 2);
}

function shiftRing(ring: number[][], refLng: number): number[][] {
  return ring.map(([lng, lat]) => [shiftLng(lng, refLng), lat]);
}

export function shiftPolygonCoordinates(coordinates: number[][][], refLng: number): number[][][] {
  return coordinates.map((ring) => shiftRing(ring, refLng));
}

export function shiftMultiPolygonCoordinates(
  coordinates: number[][][][],
  refLng: number,
): number[][][][] {
  return coordinates.map((polygon) => shiftPolygonCoordinates(polygon, refLng));
}

export function shiftLatLngTuples(points: readonly LatLngTuple[], refLng: number): LatLngTuple[] {
  return points.map(([lat, lng]) => [lat, shiftLng(lng, refLng)]);
}

export function shiftGameArea(gameArea: GameArea, refLng: number): GameArea {
  switch (gameArea.type) {
    case "Polygon":
      return {
        type: "Polygon",
        coordinates: shiftPolygonCoordinates(gameArea.coordinates, refLng),
      };
    case "MultiPolygon":
      return {
        type: "MultiPolygon",
        coordinates: shiftMultiPolygonCoordinates(gameArea.coordinates, refLng),
      };
    default: {
      const exhaustive: never = gameArea;
      return exhaustive;
    }
  }
}

const DATELINE_BAND_DEG = 20;

function lngInDatelineBand(lng: number): "east" | "west" | null {
  const wrapped = wrapLng(lng);
  if (wrapped >= 180 - DATELINE_BAND_DEG) {
    return "east";
  }
  if (wrapped <= -180 + DATELINE_BAND_DEG) {
    return "west";
  }
  return null;
}

const EARTH_RADIUS_M = 6_371_000;

function diskLngHalfExtentDeg(radiusMeters: number, lat: number): number {
  const rho = radiusMeters / EARTH_RADIUS_M;
  if (!(rho > 0) || !Number.isFinite(rho) || !Number.isFinite(lat)) {
    return 0;
  }
  if (rho >= Math.PI / 2) {
    return 180;
  }
  const cosLat = Math.cos((lat * Math.PI) / 180);
  if (Math.abs(cosLat) < 1e-12) {
    return 180;
  }
  const ratio = Math.sin(rho) / Math.abs(cosLat);
  if (ratio >= 1) {
    return 180;
  }
  return (Math.asin(ratio) * 180) / Math.PI;
}

export function diskUnionNeedsLngFrame(
  gameArea: GameArea,
  places: readonly LatLngTuple[],
  distanceMeters = 0,
): boolean {
  let hasEast = false;
  let hasWest = false;
  for (const lng of [...gameAreaLngs(gameArea), ...places.map(([, placeLng]) => placeLng)]) {
    if (!Number.isFinite(lng)) {
      continue;
    }
    const side = lngInDatelineBand(lng);
    if (side === "east") {
      hasEast = true;
    } else if (side === "west") {
      hasWest = true;
    }
    if (hasEast && hasWest) {
      return true;
    }
  }

  if (!(distanceMeters > 0)) {
    return false;
  }

  for (const [lat, lng] of places) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }
    const extent = diskLngHalfExtentDeg(distanceMeters, lat);
    const wrapped = wrapLng(lng);
    if (wrapped + extent >= 180 || wrapped - extent <= -180) {
      return true;
    }
  }
  return false;
}

function continuousUnshiftRing(ring: Position[], refLng: number): Position[] {
  let previous: number | null = null;
  return ring.map((position) => {
    const [lng = Number.NaN, lat = Number.NaN, ...rest] = position;
    let absolute = lng + refLng;
    if (previous !== null) {
      while (absolute - previous > 180) absolute -= 360;
      while (previous - absolute > 180) absolute += 360;
    }
    previous = absolute;
    return [absolute, lat, ...rest] satisfies Position;
  });
}

function ringLngMean(ring: Position[]): number | null {
  let count = 0;
  let sum = 0;
  for (const [lng] of ring) {
    if (lng === undefined || !Number.isFinite(lng)) continue;
    sum += lng;
    count += 1;
  }
  return count === 0 ? null : sum / count;
}

function canonicalBranchTurn(mean: number): number {
  return -Math.round(mean / 360) * 360;
}

function shiftRingByTurn(ring: Position[], turn: number): Position[] {
  if (turn === 0) {
    return ring;
  }
  return ring.map(([lng = Number.NaN, lat = Number.NaN, ...rest]) => [lng + turn, lat, ...rest]);
}

function clampLngToCanonical(lng: number): number {
  if (lng > 180) {
    return 180;
  }
  if (lng < -180) {
    return -180;
  }
  return lng;
}

function clampRingToCanonical(ring: Position[]): Position[] {
  return ring.map(([lng = Number.NaN, lat = Number.NaN, ...rest]) => [
    clampLngToCanonical(lng),
    lat,
    ...rest,
  ]);
}

function continuousRingCrossesAntimeridian(ring: Position[]): boolean {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const [lng] of ring) {
    if (lng === undefined || !Number.isFinite(lng)) {
      continue;
    }
    min = Math.min(min, lng);
    max = Math.max(max, lng);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max - min > 180) {
    return false;
  }
  const firstCut = Math.ceil((min - 180) / 360) * 360 + 180;
  return firstCut < max;
}

function unshiftPolygonToPieces(rings: Position[][], refLng: number): Position[][][] {
  const continuous = rings.map((ring) => continuousUnshiftRing(ring, refLng));
  const outer = continuous[0];
  if (outer === undefined) {
    return [];
  }

  const mean = ringLngMean(outer);
  if (mean === null) {
    return [continuous];
  }

  const primaryTurn = canonicalBranchTurn(mean);
  const primary = continuous.map((ring) =>
    clampRingToCanonical(shiftRingByTurn(ring, primaryTurn)),
  );

  if (!continuousRingCrossesAntimeridian(outer)) {
    return [primary];
  }

  const secondaryTurn = primaryTurn === 0 ? -360 : 0;
  const secondary = continuous.map((ring) =>
    clampRingToCanonical(shiftRingByTurn(ring, secondaryTurn)),
  );
  return [primary, secondary];
}

export function unshiftGeoJsonFeature(
  feature: Feature<Polygon | MultiPolygon>,
  refLng: number,
  _anchorLng: number,
): Feature<Polygon | MultiPolygon> {
  switch (feature.geometry.type) {
    case "Polygon": {
      const pieces = unshiftPolygonToPieces(feature.geometry.coordinates, refLng);
      if (pieces.length <= 1) {
        return {
          ...feature,
          geometry: {
            type: "Polygon",
            coordinates: pieces[0] ?? feature.geometry.coordinates,
          },
        };
      }
      return {
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: pieces,
        },
      };
    }
    case "MultiPolygon": {
      const pieces = feature.geometry.coordinates.flatMap((polygon) =>
        unshiftPolygonToPieces(polygon, refLng),
      );
      if (pieces.length === 1) {
        return {
          ...feature,
          geometry: {
            type: "Polygon",
            coordinates: pieces[0]!,
          },
        };
      }
      return {
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: pieces,
        },
      };
    }
    default: {
      const exhaustive: never = feature.geometry;
      return exhaustive;
    }
  }
}
