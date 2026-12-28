import { describe, expect, it } from "vitest";
import { applyMeasuringPlaceBudget, MEASURING_ALL_PLACES_SOFT_CAP } from "./measuringPlaceBudget";

type FixturePlace = {
  id: string;
  point: [number, number];
};

function gridPlaces(count: number): FixturePlace[] {
  const side = Math.ceil(Math.sqrt(count));
  const places: FixturePlace[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / side);
    const col = i % side;
    places.push({
      id: `p${i}`,
      point: [53 + row * 0.001, -6.3 + col * 0.001],
    });
  }
  return places;
}

describe("applyMeasuringPlaceBudget", () => {
  it("caps the soft budget at 5000 places", () => {
    expect(MEASURING_ALL_PLACES_SOFT_CAP).toBe(5000);
  });

  it("subsamples 6000 places to the soft cap and keeps the full total", () => {
    const places = gridPlaces(6000);
    const result = applyMeasuringPlaceBudget(places);

    expect(result.places.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(result.places.length).toBeGreaterThan(1);
    expect(result.total).toBe(6000);
    expect(result.subsampled).toBe(true);
    expect(result.places.every((place) => places.includes(place))).toBe(true);
  });

  it("leaves an under-cap list unchanged", () => {
    const places = gridPlaces(10);
    const result = applyMeasuringPlaceBudget(places);

    expect(result.total).toBe(10);
    expect(result.subsampled).toBe(false);
    expect(result.places).toBe(places);
  });

  it("returns the same subsample across two calls", () => {
    const places = gridPlaces(6000);
    const first = applyMeasuringPlaceBudget(places);
    const second = applyMeasuringPlaceBudget(places);

    expect(second.places.map((place) => place.id)).toEqual(first.places.map((place) => place.id));
    expect(second.total).toBe(first.total);
    expect(second.subsampled).toBe(first.subsampled);
  });

  it("keeps a 2d spread when the leftover budget is prime", () => {
    const places = gridPlaces(45 * 45);
    const result = applyMeasuringPlaceBudget(places, 397);
    const lats = new Set(result.places.map((place) => place.point[0]));
    const lngs = new Set(result.places.map((place) => place.point[1]));

    expect(result.places.length).toBeLessThanOrEqual(397);
    expect(lats.size).toBeGreaterThan(5);
    expect(lngs.size).toBeGreaterThan(5);
  });

  it("keeps every budget-locked place when that set exceeds the cap", () => {
    const locked = gridPlaces(MEASURING_ALL_PLACES_SOFT_CAP + 1).map((place) => ({
      ...place,
      budgetLocked: true,
    }));
    const result = applyMeasuringPlaceBudget(locked);

    expect(result.places.map((place) => place.id)).toEqual(locked.map((place) => place.id));
    expect(result.subsampled).toBe(false);
  });

  it("keeps a distant outlier when the rest of the list is a dense cluster", () => {
    const dense: FixturePlace[] = Array.from({ length: 5999 }, (_, index) => ({
      id: `d${index}`,
      point: [53.34 + (index % 5) * 0.0001, -6.26 + Math.floor(index / 5) * 0.0001],
    }));
    const outlier: FixturePlace = { id: "outlier", point: [53.8, -6.0] };
    const result = applyMeasuringPlaceBudget([...dense, outlier]);

    expect(result.subsampled).toBe(true);
    expect(result.places.some((place) => place.id === "outlier")).toBe(true);
    expect(result.places.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
  });
});
