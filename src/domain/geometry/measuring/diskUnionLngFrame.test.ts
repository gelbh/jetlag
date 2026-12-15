import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import { describe, expect, it } from "vitest";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";
import {
  diskUnionNeedsLngFrame,
  gameAreaMidLng,
  placesMidLng,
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

  it("frames only a dateline straddle, not a wide Greenwich rectangle", () => {
    const greenwich: GameArea = {
      type: "Polygon",
      coordinates: rectangle(-100, -10, 100, 10),
    };
    const nearPrimeMeridian: LatLngTuple[] = [
      [0, 0],
      [1, 2],
      [-1, -3],
    ];
    const clusteredEast: LatLngTuple[] = Array.from({ length: 65 }, (_, index) => [
      0,
      90 + (index % 5) * 0.01,
    ]);
    const asymmetric: GameArea = {
      type: "Polygon",
      coordinates: rectangle(175, 0, -179, 1),
    };
    const symmetric: GameArea = {
      type: "Polygon",
      coordinates: rectangle(179, -20, -179, -10),
    };
    const splitDateline: GameArea = {
      type: "MultiPolygon",
      coordinates: [rectangle(179.5, -0.4, 180, 0.4), rectangle(-180, -0.4, -179.5, 0.4)],
    };
    const datelinePlaces: LatLngTuple[] = [
      [0, 179.9],
      [0, -179.9],
    ];

    expect(diskUnionNeedsLngFrame(greenwich, nearPrimeMeridian)).toBe(false);
    expect(diskUnionNeedsLngFrame(greenwich, clusteredEast)).toBe(false);
    expect(diskUnionNeedsLngFrame(asymmetric, datelinePlaces)).toBe(true);
    expect(diskUnionNeedsLngFrame(symmetric, datelinePlaces)).toBe(true);
    expect(diskUnionNeedsLngFrame(splitDateline, datelinePlaces)).toBe(true);
  });

  it("frames when disk radius can cross ±180 even if places stay east-side", () => {
    const eastOnlyGame: GameArea = {
      type: "Polygon",
      coordinates: rectangle(179.5, -0.5, 179.99, 0.5),
    };
    const eastOnlyPlaces: LatLngTuple[] = [
      [-0.3, 179.95],
      [0.3, 179.95],
    ];
    expect(diskUnionNeedsLngFrame(eastOnlyGame, eastOnlyPlaces)).toBe(false);
    expect(diskUnionNeedsLngFrame(eastOnlyGame, eastOnlyPlaces, 10_000)).toBe(true);
    expect(
      diskUnionNeedsLngFrame(
        eastOnlyGame,
        [
          [0, 20],
          [1, 90],
        ],
        10_000,
      ),
    ).toBe(false);
  });

  it("frames high-latitude disks whose geodesic lng span crosses ±180", () => {
    const arcticGame: GameArea = {
      type: "Polygon",
      coordinates: rectangle(140, 55, 170, 88),
    };
    expect(diskUnionNeedsLngFrame(arcticGame, [[60, 143]], 2_000_000)).toBe(true);
    expect(diskUnionNeedsLngFrame(arcticGame, [[85, 150]], 300_000)).toBe(true);
    expect(diskUnionNeedsLngFrame(arcticGame, [[60, 143]], 10_000)).toBe(false);
  });

  it("anchors dateline framing on places mid, not game-area mid", () => {
    const greenwichPlaces: LatLngTuple[] = [
      [0, 20],
      [1, 20],
    ];
    expect(Math.abs(placesMidLng(greenwichPlaces))).toBeLessThan(30);
    expect(
      Math.abs(gameAreaMidLng({ type: "Polygon", coordinates: rectangle(-100, -10, 100, 10) })),
    ).toBe(180);
  });

  it("keeps both dateline centers inside after unshift with one anchor", () => {
    const dateline: GameArea = {
      type: "MultiPolygon",
      coordinates: [rectangle(179.5, -0.4, 180, 0.4), rectangle(-180, -0.4, -179.5, 0.4)],
    };
    const positiveLng = 179.9;
    const negativeLng = -179.9;
    const refLng = gameAreaMidLng(dateline);
    const positiveShifted = shiftLng(positiveLng, refLng);
    const negativeShifted = shiftLng(negativeLng, refLng);
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "MultiPolygon" as const,
        coordinates: [
          rectangle(positiveShifted - 0.05, -0.05, positiveShifted + 0.05, 0.05),
          rectangle(negativeShifted - 0.05, -0.05, negativeShifted + 0.05, 0.05),
        ],
      },
    };

    for (const anchorLng of [positiveLng, negativeLng]) {
      const unshifted = unshiftGeoJsonFeature(feature, refLng, anchorLng);
      expect(booleanPointInPolygon(turfPoint([positiveLng, 0]), unshifted)).toBe(true);
      expect(booleanPointInPolygon(turfPoint([negativeLng, 0]), unshifted)).toBe(true);
    }
  });

  it("keeps both dateline centers inside after unshift of one connected crossing polygon", () => {
    const dateline: GameArea = {
      type: "MultiPolygon",
      coordinates: [rectangle(179.5, -0.4, 180, 0.4), rectangle(-180, -0.4, -179.5, 0.4)],
    };
    const positiveLng = 179.9;
    const negativeLng = -179.9;
    const refLng = gameAreaMidLng(dateline);
    const positiveShifted = shiftLng(positiveLng, refLng);
    const negativeShifted = shiftLng(negativeLng, refLng);
    const west = Math.min(positiveShifted, negativeShifted) - 0.05;
    const east = Math.max(positiveShifted, negativeShifted) + 0.05;
    const feature = {
      type: "Feature" as const,
      properties: {},
      geometry: {
        type: "Polygon" as const,
        coordinates: rectangle(west, -0.05, east, 0.05),
      },
    };

    for (const anchorLng of [positiveLng, negativeLng]) {
      const unshifted = unshiftGeoJsonFeature(feature, refLng, anchorLng);
      expect(booleanPointInPolygon(turfPoint([positiveLng, 0]), unshifted)).toBe(true);
      expect(booleanPointInPolygon(turfPoint([negativeLng, 0]), unshifted)).toBe(true);
    }
  });
});
