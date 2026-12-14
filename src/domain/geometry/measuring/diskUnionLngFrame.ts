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

export function diskUnionNeedsLngFrame(
  gameArea: GameArea,
  places: readonly LatLngTuple[],
): boolean {
  const arc = occupiedLngArc([...gameAreaLngs(gameArea), ...places.map(([, lng]) => lng)]);
  if (arc === null) {
    return false;
  }
  return arc.start + arc.span >= 180;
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

function unshiftPolygonRings(rings: Position[][], refLng: number, anchorLng: number): Position[][] {
  const continuous = rings.map((ring) => continuousUnshiftRing(ring, refLng));
  const outer = continuous[0];
  const mean = outer === undefined ? null : ringLngMean(outer);
  if (mean === null || !Number.isFinite(anchorLng)) {
    return continuous;
  }

  return continuous.map((ring) => shiftRingByTurn(ring, canonicalBranchTurn(mean)));
}

export function unshiftGeoJsonFeature(
  feature: Feature<Polygon | MultiPolygon>,
  refLng: number,
  anchorLng: number,
): Feature<Polygon | MultiPolygon> {
  switch (feature.geometry.type) {
    case "Polygon":
      return {
        ...feature,
        geometry: {
          type: "Polygon",
          coordinates: unshiftPolygonRings(feature.geometry.coordinates, refLng, anchorLng),
        },
      };
    case "MultiPolygon":
      return {
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: feature.geometry.coordinates.map((polygon) =>
            unshiftPolygonRings(polygon, refLng, anchorLng),
          ),
        },
      };
    default: {
      const exhaustive: never = feature.geometry;
      return exhaustive;
    }
  }
}
