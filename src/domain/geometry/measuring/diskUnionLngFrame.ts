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

export function gameAreaMidLng(gameArea: GameArea): number {
  const unique = [
    ...new Set(
      polygonCoordinates(gameArea).flatMap((polygon) =>
        polygon.flatMap((ring) =>
          ring.flatMap(([lng]) => (Number.isFinite(lng) ? [wrapLng(lng)] : [])),
        ),
      ),
    ),
  ].sort((a, b) => a - b);
  const first = unique[0];
  if (first === undefined) {
    return 0;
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

  const occupiedStart = unique[(gapStartIndex + 1) % unique.length] ?? first;
  return wrapLng(occupiedStart + (360 - maxGap) / 2);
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
  let min = Infinity;
  let max = -Infinity;
  const consider = (lng: number) => {
    if (!Number.isFinite(lng)) {
      return;
    }
    if (lng < min) min = lng;
    if (lng > max) max = lng;
  };

  for (const polygon of polygonCoordinates(gameArea)) {
    for (const ring of polygon) {
      for (const [lng] of ring) {
        if (lng !== undefined) consider(lng);
      }
    }
  }
  for (const [, lng] of places) {
    consider(lng);
  }

  return Number.isFinite(min) && max - min >= 180;
}

function unshiftRing(ring: Position[], refLng: number, anchorLng: number): Position[] {
  let previous: number | null = null;
  const continuous = ring.map((position) => {
    const [lng = Number.NaN, lat = Number.NaN, ...rest] = position;
    let absolute = lng + refLng;
    if (previous !== null) {
      while (absolute - previous > 180) absolute -= 360;
      while (previous - absolute > 180) absolute += 360;
    }
    previous = absolute;
    return [absolute, lat, ...rest] satisfies Position;
  });

  let count = 0;
  let sum = 0;
  for (const [lng] of continuous) {
    if (lng === undefined || !Number.isFinite(lng)) continue;
    sum += lng;
    count += 1;
  }
  if (count === 0 || !Number.isFinite(anchorLng)) {
    return continuous;
  }

  const turn = Math.round((anchorLng - sum / count) / 360) * 360;
  if (turn === 0) {
    return continuous;
  }
  return continuous.map(([lng = Number.NaN, lat = Number.NaN, ...rest]) => [
    lng + turn,
    lat,
    ...rest,
  ]);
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
          coordinates: feature.geometry.coordinates.map((ring) =>
            unshiftRing(ring, refLng, anchorLng),
          ),
        },
      };
    case "MultiPolygon":
      return {
        ...feature,
        geometry: {
          type: "MultiPolygon",
          coordinates: feature.geometry.coordinates.map((polygon) =>
            polygon.map((ring) => unshiftRing(ring, refLng, anchorLng)),
          ),
        },
      };
    default: {
      const exhaustive: never = feature.geometry;
      return exhaustive;
    }
  }
}
