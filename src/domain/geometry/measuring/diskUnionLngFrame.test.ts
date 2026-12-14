import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import { describe, expect, it } from "vitest";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";
import {
  gameAreaMidLng,
  shiftGameArea,
  shiftLatLngTuples,
  shiftLng,
  shiftMultiPolygonCoordinates,
  shiftPolygonCoordinates,
  unshiftGeoJsonFeature,
  unshiftLng,
} from "./diskUnionLngFrame";

function rectangle(west: number, south: number, east: number, north: number): number[][][] {
  return [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ];
}

function canonicalLng(lng: number): number {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

describe("measuring disk union longitude frame", () => {
  it("uses the short-arc midpoint for a dateline-straddling bbox", () => {
    const asymmetric: GameArea = {
      type: "Polygon",
      coordinates: rectangle(175, 0, -179, 1),
    };
    const symmetric: GameArea = {
      type: "Polygon",
      coordinates: rectangle(179, -20, -179, -10),
    };

    expect(gameAreaMidLng(asymmetric)).toBeCloseTo(178, 8);
    expect(Math.abs(gameAreaMidLng(symmetric))).toBeCloseTo(180, 8);
  });

  it("shifts 179.9 and -179.9 onto the same continuous side of the reference", () => {
    const refLng = 180;
    const east = shiftLng(179.9, refLng);
    const west = shiftLng(-179.9, refLng);

    expect(east).toBeCloseTo(-0.1, 8);
    expect(west).toBeCloseTo(0.1, 8);
    expect(Math.abs(east - west)).toBeCloseTo(0.2, 8);

    const points: LatLngTuple[] = [
      [12, 179.9],
      [12.5, -179.9],
    ];
    const shiftedPoints = shiftLatLngTuples(points, refLng);
    expect(shiftedPoints).toEqual([
      [12, expect.closeTo(-0.1, 8)],
      [12.5, expect.closeTo(0.1, 8)],
    ]);
    expect(points).toEqual([
      [12, 179.9],
      [12.5, -179.9],
    ]);

    const ring = rectangle(179.9, 10, -179.9, 11);
    const shiftedRing = shiftPolygonCoordinates(ring, refLng);
    expect(shiftedRing[0]?.[0]).toEqual([expect.closeTo(-0.1, 8), 10]);
    expect(shiftedRing[0]?.[1]).toEqual([expect.closeTo(0.1, 8), 10]);
    expect(ring[0]?.[0]).toEqual([179.9, 10]);
  });

  it("round-trips unshift back to ±180", () => {
    const refLng = 178.2;
    const samples = [179.9, -179.9, 0, -0.127, 90.5, -180, 180];

    for (const lng of samples) {
      expect(canonicalLng(unshiftLng(shiftLng(lng, refLng), refLng))).toBeCloseTo(
        canonicalLng(lng),
        8,
      );
    }
  });

  it("leaves a non-wrapping London bbox center unchanged after shift and unshift", () => {
    const london: GameArea = {
      type: "MultiPolygon",
      coordinates: [rectangle(-0.2, 51.48, -0.12, 51.52), rectangle(-0.11, 51.5, -0.05, 51.55)],
    };
    const refLng = gameAreaMidLng(london);
    const center: LatLngTuple = [51.515, -0.125];

    expect(refLng).toBeCloseTo(-0.125, 8);

    const [shiftedCenter] = shiftLatLngTuples([center], refLng);
    expect(shiftedCenter?.[0]).toBe(51.515);
    expect(unshiftLng(shiftedCenter?.[1] ?? Number.NaN, refLng)).toBeCloseTo(center[1], 8);

    const shifted = shiftGameArea(london, refLng);
    expect(shifted.type).toBe("MultiPolygon");
    if (shifted.type !== "MultiPolygon") {
      return;
    }

    expect(shifted.coordinates[0]?.[0]?.[0]?.[0]).toBeCloseTo(-0.075, 8);
    expect(shiftMultiPolygonCoordinates(london.coordinates, refLng)).toEqual(shifted.coordinates);

    for (const [polygonIndex, polygon] of london.coordinates.entries()) {
      for (const [ringIndex, ring] of polygon.entries()) {
        for (const [positionIndex, position] of ring.entries()) {
          const shiftedLng = shifted.coordinates[polygonIndex]?.[ringIndex]?.[positionIndex]?.[0];
          expect(unshiftLng(shiftedLng ?? Number.NaN, refLng)).toBeCloseTo(position[0] ?? 0, 8);
          expect(shifted.coordinates[polygonIndex]?.[ringIndex]?.[positionIndex]?.[1]).toBe(
            position[1],
          );
        }
      }
    }

    expect(london.coordinates[0]?.[0]?.[0]).toEqual([-0.2, 51.48]);
  });

  it("unshifts a dateline-crossing ring toward the place longitude", () => {
    const dateline: GameArea = {
      type: "MultiPolygon",
      coordinates: [rectangle(179.5, -0.4, 180, 0.4), rectangle(-180, -0.4, -179.5, 0.4)],
    };
    const anchorLng = 179.9;
    const refLng = gameAreaMidLng(dateline);
    const shiftedCenter = shiftLng(anchorLng, refLng);
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: rectangle(shiftedCenter - 0.2, -0.05, shiftedCenter + 0.2, 0.05),
      },
    };

    const unshifted = unshiftGeoJsonFeature(feature, refLng, anchorLng);
    const ring = unshifted.geometry.type === "Polygon" ? unshifted.geometry.coordinates[0] : [];
    const lngs = ring?.map(([lng]) => lng ?? Number.NaN) ?? [];

    expect(Math.max(...lngs) - Math.min(...lngs)).toBeLessThan(1);
    expect(booleanPointInPolygon(turfPoint([anchorLng, 0]), unshifted)).toBe(true);
    expect(booleanPointInPolygon(turfPoint([0, 0]), unshifted)).toBe(false);
  });
});
