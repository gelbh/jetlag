import type { LatLngTuple } from "../kernel/types";

export const MEASURING_ALL_PLACES_SOFT_CAP = 5000;

type BudgetPlace = {
  point: LatLngTuple;
  budgetLocked?: boolean;
};

type Bounds = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

const MIN_SPAN = 1e-12;

export function applyMeasuringPlaceBudget<T extends BudgetPlace>(
  places: readonly T[],
  cap = MEASURING_ALL_PLACES_SOFT_CAP,
): { places: T[]; total: number; subsampled: boolean } {
  const total = places.length;
  const locked: T[] = [];
  const rest: T[] = [];
  for (const place of places) {
    if (place.budgetLocked) {
      locked.push(place);
    } else {
      rest.push(place);
    }
  }
  if (locked.length < cap && rest.length <= cap - locked.length) {
    return { places: places as T[], total, subsampled: false };
  }
  if (locked.length >= cap) {
    return { places: locked, total, subsampled: rest.length > 0 };
  }
  return {
    places: [...locked, ...subsampleByGrid(rest, cap - locked.length)],
    total,
    subsampled: true,
  };
}

function boundsOf<T extends BudgetPlace>(places: readonly T[]): Bounds {
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  for (const place of places) {
    const lat = place.point[0];
    const lng = place.point[1];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return { minLat, maxLat, minLng, maxLng };
}

function gridShape(bounds: Bounds, cap: number): { cols: number; rows: number } {
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, MIN_SPAN);
  const lngSpan = Math.max(bounds.maxLng - bounds.minLng, MIN_SPAN);
  const aspect = lngSpan / latSpan;
  let cols = 1;
  let rows = 1;
  let cells = 1;
  let aspectError = Number.POSITIVE_INFINITY;
  for (let nextCols = 1; nextCols <= cap; nextCols++) {
    const nextRows = Math.floor(cap / nextCols);
    if (nextRows < 1) continue;
    const nextCells = nextCols * nextRows;
    const nextError = Math.abs(Math.log(nextCols / nextRows / aspect));
    const betterAspect = nextError < aspectError - 1e-9;
    const sameAspect = Math.abs(nextError - aspectError) <= 1e-9;
    if (betterAspect || (sameAspect && nextCells > cells)) {
      cols = nextCols;
      rows = nextRows;
      cells = nextCells;
      aspectError = nextError;
    }
  }
  return { cols, rows };
}

function subsampleByGrid<T extends BudgetPlace>(places: readonly T[], cap: number): T[] {
  const bounds = boundsOf(places);
  const { cols, rows } = gridShape(bounds, cap);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, MIN_SPAN);
  const lngSpan = Math.max(bounds.maxLng - bounds.minLng, MIN_SPAN);
  const cellLat = latSpan / rows;
  const cellLng = lngSpan / cols;
  const winners = new Map<number, { place: T; dist: number }>();
  for (const place of places) {
    const lat = place.point[0];
    const lng = place.point[1];
    let row = Math.floor((lat - bounds.minLat) / cellLat);
    let col = Math.floor((lng - bounds.minLng) / cellLng);
    if (row < 0) row = 0;
    if (col < 0) col = 0;
    if (row >= rows) row = rows - 1;
    if (col >= cols) col = cols - 1;
    const centerLat = bounds.minLat + (row + 0.5) * cellLat;
    const centerLng = bounds.minLng + (col + 0.5) * cellLng;
    const dLat = lat - centerLat;
    const dLng = lng - centerLng;
    const dist = dLat * dLat + dLng * dLng;
    const key = row * cols + col;
    const current = winners.get(key);
    if (!current || dist < current.dist) {
      winners.set(key, { place, dist });
    }
  }
  return [...winners.entries()]
    .sort((left, right) => left[0] - right[0])
    .map((entry) => entry[1].place);
}
