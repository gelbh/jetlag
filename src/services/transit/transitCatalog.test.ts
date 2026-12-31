import { describe, expect, it } from "vitest";
import type { GameArea } from "../../domain/map/annotations";
import {
  inferTransitMetroId,
  metroSupportsLiveVehicles,
  resolveTransitMetroId,
  TRANSIT_METROS,
} from "./transitCatalog";

const CENTRAL_PARIS_AREA: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [2.33, 48.84],
      [2.38, 48.84],
      [2.38, 48.87],
      [2.33, 48.87],
      [2.33, 48.84],
    ],
  ],
};

const MARNE_LA_VALLEE_AREA: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [2.76, 48.85],
      [2.8, 48.85],
      [2.8, 48.88],
      [2.76, 48.88],
      [2.76, 48.85],
    ],
  ],
};

const BLUE_MOUNTAINS_AREA: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [150.2, -33.8],
      [150.6, -33.8],
      [150.6, -33.5],
      [150.2, -33.5],
      [150.2, -33.8],
    ],
  ],
};

function boxArea(south: number, west: number, north: number, east: number): GameArea {
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}

describe("transitCatalog", () => {
  it("enables live vehicles for metros with RT feeds", () => {
    const london = TRANSIT_METROS.find((metro) => metro.id === "london");
    const nyc = TRANSIT_METROS.find((metro) => metro.id === "nyc");
    const dublin = TRANSIT_METROS.find((metro) => metro.id === "dublin");
    const sf = TRANSIT_METROS.find((metro) => metro.id === "sf");
    const chicago = TRANSIT_METROS.find((metro) => metro.id === "chicago");

    expect(metroSupportsLiveVehicles(london ?? null)).toBe(true);
    expect(metroSupportsLiveVehicles(nyc ?? null)).toBe(true);
    expect(metroSupportsLiveVehicles(dublin ?? null)).toBe(true);
    expect(metroSupportsLiveVehicles(sf ?? null)).toBe(true);
    expect(metroSupportsLiveVehicles(chicago ?? null)).toBe(true);
  });

  it("routes Chicago live vehicles through the vehicles proxy", () => {
    const chicago = TRANSIT_METROS.find((metro) => metro.id === "chicago");
    expect(chicago?.vehiclesProxyMetro).toBe("chicago");
    expect(chicago?.transitlandRtFeed).toBeUndefined();
  });

  it("wires Transitland RT feed IDs for Dublin and SF", () => {
    const dublin = TRANSIT_METROS.find((metro) => metro.id === "dublin");
    const sf = TRANSIT_METROS.find((metro) => metro.id === "sf");

    expect(dublin?.transitlandRtFeed).toBe("f-national~transport~authority~ie~rt");
    expect(sf?.transitlandRtFeed).toBe("f-sf~bay~area~rg~rt");
  });

  it("registers southampton as static-only (no RT)", () => {
    const southampton = TRANSIT_METROS.find((m) => m.id === "southampton");
    expect(southampton?.transitlandFeed).toBeTruthy();
    expect(southampton?.transitlandRtFeed).toBeUndefined();
    expect(metroSupportsLiveVehicles(southampton ?? null)).toBe(false);
  });

  it("registers sydney as static-only (no RT)", () => {
    const sydney = TRANSIT_METROS.find((m) => m.id === "sydney");
    expect(sydney?.transitlandFeed).toBeTruthy();
    expect(sydney?.transitlandRtFeed).toBeUndefined();
    expect(metroSupportsLiveVehicles(sydney ?? null)).toBe(false);
  });

  it("infers no metro for outer Blue Mountains bbox beyond Sydney radius", () => {
    expect(inferTransitMetroId(BLUE_MOUNTAINS_AREA)).toBeNull();
  });

  it("resolveTransitMetroId prefers explicit sydney over outer-LGA infer miss", () => {
    expect(resolveTransitMetroId("sydney", BLUE_MOUNTAINS_AREA)).toBe("sydney");
    expect(resolveTransitMetroId(null, BLUE_MOUNTAINS_AREA)).toBeNull();
    expect(resolveTransitMetroId("not-a-metro", BLUE_MOUNTAINS_AREA)).toBeNull();
  });

  it("registers paris as static-only (no RT)", () => {
    const paris = TRANSIT_METROS.find((m) => m.id === "paris");
    expect(paris?.transitlandFeed).toBe("f-u09-paris~metro~bus~tram");
    expect(paris?.transitlandRtFeed).toBeUndefined();
    expect(metroSupportsLiveVehicles(paris ?? null)).toBe(false);
  });

  it("infers paris for a central Paris game area", () => {
    expect(inferTransitMetroId(CENTRAL_PARIS_AREA)).toBe("paris");
    expect(resolveTransitMetroId(null, CENTRAL_PARIS_AREA)).toBe("paris");
  });

  it("infers paris for a Marne-la-Vallée game area inside IDF radius", () => {
    expect(inferTransitMetroId(MARNE_LA_VALLEE_AREA)).toBe("paris");
    expect(resolveTransitMetroId(null, MARNE_LA_VALLEE_AREA)).toBe("paris");
  });

  it("infers leipzig for Leipzig and Halle but not Chemnitz", () => {
    expect(inferTransitMetroId(boxArea(51.32, 12.35, 51.36, 12.41))).toBe("leipzig");
    expect(inferTransitMetroId(boxArea(51.46, 11.94, 51.5, 12.0))).toBe("leipzig");
    expect(inferTransitMetroId(boxArea(50.81, 12.89, 50.85, 12.95))).toBeNull();
    const leipzig = TRANSIT_METROS.find((metro) => metro.id === "leipzig");
    expect(leipzig).toBeDefined();
    expect(metroSupportsLiveVehicles(leipzig ?? null)).toBe(false);
  });
});
