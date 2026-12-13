import { describe, expect, it } from "vitest";
import { measuringRailStationGtfsFilter } from "./measuringRailStationGtfsFilter";

const RAILISH_MODES = ["rail", "metro", "tram", "funicular"] as const;

describe("measuringRailStationGtfsFilter", () => {
  it("maps all to the rail-ish mode set", () => {
    expect(measuringRailStationGtfsFilter("all")).toEqual([...RAILISH_MODES]);
  });

  it("intersects a session mode list with the rail-ish set", () => {
    expect(measuringRailStationGtfsFilter(["bus", "metro", "tram"])).toEqual(["metro", "tram"]);
  });

  it("falls back to the rail-ish set when the intersection is empty", () => {
    expect(measuringRailStationGtfsFilter(["bus", "ferry", "other"])).toEqual([...RAILISH_MODES]);
  });
});
