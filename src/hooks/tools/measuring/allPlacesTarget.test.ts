import { describe, expect, it } from "vitest";
import type { MeasuringPlace } from "@/domain/geo/types";
import { distanceBetweenPoints } from "@/domain/geometry/gameArea/geometry";
import {
  measuringBudgetedMultiPlaceTargetLabel,
  measuringMultiPlaceTargetLabel,
} from "@/domain/questions";
import type { SessionCustomLocationPin } from "@/domain/session/catalog/sessionCustomContent";
import { createTestPinAnnotation } from "@/test/fixtures/sessions";
import { resolveAllPlacesTarget } from "./allPlacesTarget";

const seekerPoint: [number, number] = [53.34, -6.3];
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

  it("budgets merged pins before nearest distance and uses the post-merge total", () => {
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

    expect(result?.places.map((place) => place.id)).not.toContain("pin-near");
    expect(result?.places.length).toBeLessThanOrEqual(400);
    expect(result?.targetPoint).toEqual([53.35, -6.3]);
    expect(result?.distanceMeters).toBe(distanceBetweenPoints(seekerPoint, [53.35, -6.3]));
    expect(result?.targetName).toBe(measuringBudgetedMultiPlaceTargetLabel(2, 401, "zoo"));
  });

  it("keeps a larger fetch total when pins do not raise it", () => {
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

    expect(result?.targetName).toBe(
      measuringBudgetedMultiPlaceTargetLabel(result?.places.length ?? 0, 5293, "zoo"),
    );
    expect(result?.distanceMeters).toBe(distanceBetweenPoints(seekerPoint, [53.35, -6.3]));
  });
});
