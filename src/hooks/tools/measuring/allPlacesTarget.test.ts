import { describe, expect, it } from "vitest";
import type { MeasuringPlace } from "@/domain/geo/types";
import { distanceBetweenPoints } from "@/domain/geometry/gameArea/geometry";
import {
  applyMeasuringPlaceBudget,
  MEASURING_ALL_PLACES_SOFT_CAP,
} from "@/domain/geometry/measuring/measuringPlaceBudget";
import {
  measuringBudgetedMultiPlaceTargetLabel,
  measuringMultiPlaceTargetLabel,
} from "@/domain/questions";
import type { SessionCustomLocationPin } from "@/domain/session/catalog/sessionCustomContent";
import { createTestPinAnnotation } from "@/test/fixtures/sessions";
import { resolveAllPlacesTarget } from "./allPlacesTarget";

const seekerPoint: [number, number] = [53.34, -6.3];

function gridPlaces(count: number): MeasuringPlace[] {
  const side = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / side);
    const col = index % side;
    return {
      id: `p${index}`,
      name: `Place ${index}`,
      point: [53 + row * 0.001, -6.3 + col * 0.001],
    };
  });
}

function droppedByGrid(places: MeasuringPlace[]): MeasuringPlace {
  const kept = new Set(applyMeasuringPlaceBudget(places).places.map((place) => place.id));
  const dropped = places.find((place) => !kept.has(place.id));
  if (!dropped) {
    throw new Error("expected the grid subsample to drop a place");
  }
  return dropped;
}
const farZoo: MeasuringPlace = { id: "far", name: "Far zoo", point: [53.6, -6.3] };
const zooPin = createTestPinAnnotation({
  id: "pin-zoo",
  geometry: {
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates: [-6.3, 53.35] },
  },
  metadata: { createdAt: "2026-01-01T00:00:00.000Z", label: "Pop-up zoo", poiCategory: "zoo" },
});

describe("resolveAllPlacesTarget", () => {
  it("picks the nearest across fetched places and pins", () => {
    const setupPin: SessionCustomLocationPin = {
      id: "setup",
      name: "Setup zoo",
      point: [53.5, -6.3],
      category: "zoo",
    };
    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched: [farZoo],
      customLocationPins: [setupPin],
      annotations: [zooPin],
      category: "zoo",
      kind: "zoo",
    });

    expect(result?.places.map((place) => place.id)).toEqual(["far", "setup", "pin-zoo"]);
    expect(result?.targetPoint).toEqual([53.35, -6.3]);
    expect(result?.distanceMeters).toBeGreaterThan(1000);
    expect(result?.distanceMeters).toBeLessThan(1200);
    expect(result?.targetName).toBe(measuringMultiPlaceTargetLabel(3, "zoo"));
  });

  it("drops pins whose id is already fetched", () => {
    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched: [{ id: "pin-zoo", name: "Fetched zoo", point: [53.6, -6.3] }],
      customLocationPins: [],
      annotations: [zooPin],
      category: "zoo",
      kind: "zoo",
    });

    expect(result?.places).toEqual([{ id: "pin-zoo", name: "Fetched zoo", point: [53.6, -6.3] }]);
    expect(result?.targetName).toBe(measuringMultiPlaceTargetLabel(1, "zoo"));
  });

  it("names a subsampled fetch as N of M", () => {
    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched: [farZoo, { id: "near", name: "Near zoo", point: [53.35, -6.3] }],
      customLocationPins: [],
      annotations: [],
      category: "zoo",
      kind: "zoo",
      placesTotal: 10,
    });

    expect(result?.places).toHaveLength(2);
    expect(result?.targetName).toBe("using 2 of 10 zoos");
  });

  it("returns null when nothing is in the area", () => {
    expect(
      resolveAllPlacesTarget({
        seekerPoint,
        fetched: [],
        customLocationPins: [],
        annotations: [zooPin],
        category: "museum",
        kind: "museum",
      }),
    ).toBeNull();
  });

  it("names custom categories from the session catalog", () => {
    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched: [{ id: "brew-1", name: "Local brewery", point: [53.35, -6.3] }],
      customLocationPins: [],
      annotations: [],
      category: "custom:brewery",
      kind: "custom:brewery",
      session: {
        gameSize: "medium",
        customCategories: [
          {
            id: "custom:brewery",
            label: "Brewery",
            promptNoun: "a brewery",
            overpassSelectors: ['["amenity"="pub"]'],
          },
        ],
      },
    });

    expect(result?.targetName).toBe(
      measuringMultiPlaceTargetLabel(1, "custom:brewery", {
        gameSize: "medium",
        customCategories: [
          {
            id: "custom:brewery",
            label: "Brewery",
            promptNoun: "a brewery",
            overpassSelectors: ['["amenity"="pub"]'],
          },
        ],
      }),
    );
    expect(result?.targetName).toBe("1 brewery");
  });

  it("keeps every pin and the nearest place, and adds pins absent from the fetch to M", () => {
    const fetched: MeasuringPlace[] = [
      ...Array.from({ length: 399 }, (_, index) => ({
        id: `c${index}`,
        name: "Cluster zoo",
        point: [53.35, -6.3] as [number, number],
      })),
      { id: "outlier", name: "Outlier zoo", point: [54.2, -5.5] },
    ];
    const nearPin = createTestPinAnnotation({
      id: "pin-near",
      geometry: {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [-6.3, 53.349] },
      },
      metadata: { createdAt: "2026-01-01T00:00:00.000Z", label: "Near zoo", poiCategory: "zoo" },
    });

    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched,
      customLocationPins: [],
      annotations: [nearPin],
      category: "zoo",
      kind: "zoo",
      placesTotal: 400,
    });

    expect(result?.places.map((place) => place.id)).toContain("pin-near");
    expect(result?.places.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(result?.targetPoint).toEqual([53.349, -6.3]);
    expect(result?.distanceMeters).toBe(distanceBetweenPoints(seekerPoint, [53.349, -6.3]));
    expect(result?.targetName).toBe(
      measuringBudgetedMultiPlaceTargetLabel(result?.places.length ?? 0, 401, "zoo"),
    );
  });

  it("adds pins missing from the fetch on top of a larger reported total", () => {
    const fetched: MeasuringPlace[] = [
      ...Array.from({ length: 399 }, (_, index) => ({
        id: `c${index}`,
        name: "Cluster zoo",
        point: [53.35, -6.3] as [number, number],
      })),
      { id: "outlier", name: "Outlier zoo", point: [54.2, -5.5] },
    ];
    const nearPin = createTestPinAnnotation({
      id: "pin-near",
      geometry: {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [-6.3, 53.349] },
      },
      metadata: { createdAt: "2026-01-01T00:00:00.000Z", label: "Near zoo", poiCategory: "zoo" },
    });

    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched,
      customLocationPins: [],
      annotations: [nearPin],
      category: "zoo",
      kind: "zoo",
      placesTotal: 5293,
    });

    expect(result?.targetPoint).toEqual([53.349, -6.3]);
    expect(result?.targetName).toBe(
      measuringBudgetedMultiPlaceTargetLabel(result?.places.length ?? 0, 5294, "zoo"),
    );
  });

  it("picks the nearest place on the full merged set and keeps it through the soft cap", () => {
    const fetched = gridPlaces(2000);
    const dropped = droppedByGrid(fetched);
    const result = resolveAllPlacesTarget({
      seekerPoint: dropped.point,
      fetched,
      customLocationPins: [],
      annotations: [],
      category: "zoo",
      kind: "zoo",
    });

    expect(result?.targetPoint).toEqual(dropped.point);
    expect(result?.places.some((place) => place.id === dropped.id)).toBe(true);
    expect(result?.places.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
    expect(result?.targetName).toBe(
      measuringBudgetedMultiPlaceTargetLabel(result?.places.length ?? 0, fetched.length, "zoo"),
    );
  });

  it("keeps a must-keep place that is not the nearest", () => {
    const fetched = gridPlaces(2000);
    const dropped = droppedByGrid(fetched);
    const nearest = fetched.find((place) => place.id !== dropped.id);
    if (!nearest) {
      throw new Error("expected a second place");
    }
    const result = resolveAllPlacesTarget({
      seekerPoint: nearest.point,
      fetched,
      customLocationPins: [],
      annotations: [],
      category: "zoo",
      kind: "zoo",
      mustKeep: { id: dropped.id, point: dropped.point },
    });

    expect(result?.targetPoint).toEqual(nearest.point);
    expect(result?.places.some((place) => place.id === nearest.id)).toBe(true);
    expect(result?.places.some((place) => place.id === dropped.id)).toBe(true);
    expect(result?.places.length).toBeLessThanOrEqual(MEASURING_ALL_PLACES_SOFT_CAP);
  });

  it("keeps every pin when pins exceed the soft cap", () => {
    const annotations = Array.from({ length: MEASURING_ALL_PLACES_SOFT_CAP + 1 }, (_, index) =>
      createTestPinAnnotation({
        id: `pin-${index}`,
        geometry: {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-6.3, 53.35 + index * 0.0001] },
        },
        metadata: {
          createdAt: "2026-01-01T00:00:00.000Z",
          label: `Zoo ${index}`,
          poiCategory: "zoo",
        },
      }),
    );

    const result = resolveAllPlacesTarget({
      seekerPoint,
      fetched: [],
      customLocationPins: [],
      annotations,
      category: "zoo",
      kind: "zoo",
    });

    expect(result?.places).toHaveLength(MEASURING_ALL_PLACES_SOFT_CAP + 1);
    expect(result?.places.map((place) => place.id)).toEqual(annotations.map((pin) => pin.id));
    expect(result?.places.every((place) => place.budgetLocked)).toBe(true);
    expect(result?.targetPoint).toEqual([53.35, -6.3]);
  });
});
