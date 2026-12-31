import { readFileSync } from "node:fs";
import bbox from "@turf/bbox";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import type { FeatureCollection } from "geojson";
import { describe, expect, it } from "vitest";
import { flagMarkForBundledPresetId } from "../../bundledPresetFlags";
import { BUNDLED_GAME_PRESET_DEFINITIONS } from "../../presets";
import { getRegionPackConfig } from "../../regionPackRegistry";

function readGeo(url: string | undefined): FeatureCollection {
  return JSON.parse(readFileSync(`public${url}`, "utf8")) as FeatureCollection;
}

describe("leipzig region pack", () => {
  it("ships 10 Stadtbezirke and 63 Ortsteile grouped under their Stadtbezirk", () => {
    const config = getRegionPackConfig("leipzig")!;
    const primary = readGeo(config.geoAssets.primary);
    expect(primary.features).toHaveLength(10);
    expect(readGeo(config.geoAssets.secondary).features).toHaveLength(63);

    let total = 0;
    for (const feature of primary.features) {
      const id = feature.properties?.stadtbezirkId as string;
      const children = readGeo(config.geoAssets.secondaryBySubregion?.(id)).features;
      expect(children.length, id).toBeGreaterThan(1);
      expect(children.every((child) => child.properties?.parentId === id)).toBe(true);
      total += children.length;
    }
    expect(total).toBe(63);
  });

  it("classifies the Schönau sliver as Stadtbezirk West", () => {
    const primary = readGeo(getRegionPackConfig("leipzig")!.geoAssets.primary);
    const probe = turfPoint([12.274380333333333, 51.330649]);
    const hits = primary.features.filter((feature) => {
      const geometry = feature.geometry;
      if (geometry?.type !== "Polygon" && geometry?.type !== "MultiPolygon") {
        return false;
      }
      return booleanPointInPolygon(probe, geometry);
    });
    expect(hits.map((feature) => feature.properties?.stadtbezirkId)).toEqual(["lzg-west"]);
  });

  it("places the city play area on Leipzig", () => {
    const [west, south, east, north] = bbox(
      readGeo(getRegionPackConfig("leipzig")!.geoAssets.playArea),
    );
    expect(west).toBeCloseTo(12.2367, 3);
    expect(south).toBeCloseTo(51.2381, 3);
    expect(east).toBeCloseTo(12.5425, 3);
    expect(north).toBeCloseTo(51.448, 3);
  });

  it("ships one Zoo Leipzig and no former Dösen hospital", () => {
    const hospitals = JSON.parse(readFileSync("public/geo/leipzig/poi/hospital.json", "utf8")) as {
      places: { id: string; name: string; lat: number; lng: number }[];
    };
    expect(
      hospitals.places.some((place) => /dösen/i.test(place.name) || /ehemalig/i.test(place.name)),
    ).toBe(false);
    expect(hospitals.places.some((place) => place.id === "Q49279852")).toBe(false);
    const parkHospital = hospitals.places.find((place) => place.id === "Q1594759");
    expect(parkHospital?.lat).toBe(51.307404);
    expect(parkHospital?.lng).toBe(12.436727);

    for (const file of ["zoo.json", "park.json"] as const) {
      const bundle = JSON.parse(readFileSync(`public/geo/leipzig/poi/${file}`, "utf8")) as {
        places: { id: string }[];
      };
      expect(bundle.places.filter((place) => place.id === "Q220055")).toHaveLength(1);
      expect(bundle.places.some((place) => place.id === "Q49237814")).toBe(false);
    }
  });

  it("stamps every preset with the Leipzig metro and its own flag", () => {
    const presets = BUNDLED_GAME_PRESET_DEFINITIONS.filter((p) => p.regionPackId === "leipzig");
    expect(presets).toHaveLength(11);
    expect(presets.every((p) => p.transitMetroId === "leipzig")).toBe(true);
    expect(flagMarkForBundledPresetId("bundled:leipzig")?.src).toBe(
      "/region-flags/global/metros/metro-leipzig.png",
    );
    expect(flagMarkForBundledPresetId("bundled:leipzig-lzg-mitte")?.src).toBe(
      "/region-flags/leipzig/lzg-mitte.png",
    );
  });
});
