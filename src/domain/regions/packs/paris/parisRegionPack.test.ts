import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isRegionPackId, REGION_PACK_IDS } from "../../regionPack";
import { regionPackDisplayLabel } from "../../regionPackDisplayLabel";
import { getRegionPackConfig } from "../../regionPackRegistry";

describe("paris region pack wiring", () => {
  it("registers paris in the pack id union", () => {
    expect(isRegionPackId("paris")).toBe(true);
    expect(REGION_PACK_IDS).toContain("paris");
  });

  it("exposes Paris display label and Arrondissement overrides", () => {
    expect(regionPackDisplayLabel("paris")).toBe("Paris");
    const config = getRegionPackConfig("paris");
    expect(config?.subregionPropertyKey).toBe("arrondissementId");
    expect(config?.matchingLabelOverrides.admin_division_3?.label).toBe("Arrondissement");
    expect(config?.measuringLabelOverrides.admin3_border?.label).toBe("Arrondissement border");
    expect(config?.geoAssets.primary).toBe("/geo/paris/arrondissements.geojson");
    expect(config?.geoAssets.playArea).toBe("/geo/paris/city.geojson");
    expect(config?.geoAssets.secondary).toBeUndefined();
  });

  it("hard-hides admin4 matching and borders for the single-depth pack", () => {
    const config = getRegionPackConfig("paris");
    expect(config?.unsupportedMatching.has("admin_division_4")).toBe(true);
    expect(config?.unsupportedBorders.has("admin4_border")).toBe(true);
    expect(config?.unsupportedMatching.has("admin_division_3")).toBe(false);
    expect(config?.unsupportedBorders.has("admin3_border")).toBe(false);
  });

  it("ships twenty arrondissement features on the pack primary path", () => {
    const config = getRegionPackConfig("paris");
    expect(config?.geoAssets.primary).toBe("/geo/paris/arrondissements.geojson");
    const raw = readFileSync("public/geo/paris/arrondissements.geojson", "utf8");
    const gj = JSON.parse(raw) as {
      features: Array<{ properties: { arrondissementId: string } }>;
    };
    expect(gj.features).toHaveLength(20);
    const ids = new Set(gj.features.map((feature) => feature.properties.arrondissementId));
    expect(ids.size).toBe(20);
    expect(ids).toEqual(new Set(Array.from({ length: 20 }, (_, index) => String(index + 1))));
  });
});
