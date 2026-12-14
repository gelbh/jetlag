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
