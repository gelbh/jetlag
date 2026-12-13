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
});
