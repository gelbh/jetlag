import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isRegionPackId, REGION_PACK_IDS } from "../../regionPack";
import { regionPackDisplayLabel } from "../../regionPackDisplayLabel";
import { getRegionPackConfig } from "../../regionPackRegistry";

const DEPT_IDS = ["75", "77", "78", "91", "92", "93", "94", "95"] as const;

describe("ile-de-france region pack wiring", () => {
  it("registers ile-de-france and hard-cuts paris from the pack id union", () => {
    expect(isRegionPackId("ile-de-france")).toBe(true);
    expect(REGION_PACK_IDS).toContain("ile-de-france");
    expect(isRegionPackId("paris")).toBe(false);
    expect(REGION_PACK_IDS).not.toContain("paris");
  });

  it("exposes Île-de-France display label and Département / Local area overrides", () => {
    expect(regionPackDisplayLabel("ile-de-france")).toBe("Île-de-France");
    const config = getRegionPackConfig("ile-de-france");
    expect(config?.subregionPropertyKey).toBe("departementId");
    expect(config?.matchingLabelOverrides.admin_division_3?.label).toBe("Département");
    expect(config?.matchingLabelOverrides.admin_division_4?.label).toBe("Local area");
    expect(config?.measuringLabelOverrides.admin3_border?.label).toBe("Département border");
    expect(config?.measuringLabelOverrides.admin4_border?.label).toBe("Local area border");
    expect(config?.geoAssets.primary).toBe("/geo/ile-de-france/departements.geojson");
    expect(config?.geoAssets.secondary).toBe("/geo/ile-de-france/local-areas.geojson");
    expect(config?.geoAssets.playArea).toBe("/geo/ile-de-france/region.geojson");
    expect(config?.geoAssets.secondaryBySubregion?.("75")).toBe(
      "/geo/ile-de-france/local-areas/75.geojson",
    );
  });

  it("ships eight départements and hybrid local-area files", () => {
    const raw = readFileSync("public/geo/ile-de-france/departements.geojson", "utf8");
    const gj = JSON.parse(raw) as {
      features: Array<{ properties: { departementId: string } }>;
    };
    expect(gj.features).toHaveLength(8);
    const ids = new Set(gj.features.map((feature) => feature.properties.departementId));
    expect(ids).toEqual(new Set(DEPT_IDS));

    const parisLocal = JSON.parse(
      readFileSync("public/geo/ile-de-france/local-areas/75.geojson", "utf8"),
    ) as {
      features: Array<{ properties: { localAreaId: string; parentId: string } }>;
    };
    expect(parisLocal.features).toHaveLength(20);
    for (const feature of parisLocal.features) {
      expect(feature.properties.parentId).toBe("75");
      expect(feature.properties.localAreaId).toMatch(/^\d{1,2}$/);
    }

    const hauts = JSON.parse(
      readFileSync("public/geo/ile-de-france/local-areas/92.geojson", "utf8"),
    ) as {
      features: Array<{ properties: { localAreaId: string; parentId: string } }>;
    };
    expect(hauts.features.length).toBeGreaterThan(1);
    for (const feature of hauts.features) {
      expect(feature.properties.parentId).toBe("92");
      expect(feature.properties.localAreaId.length).toBeGreaterThan(0);
    }

    const union = JSON.parse(
      readFileSync("public/geo/ile-de-france/local-areas.geojson", "utf8"),
    ) as {
      features: unknown[];
    };
    let sum = 0;
    for (const id of DEPT_IDS) {
      const part = JSON.parse(
        readFileSync(`public/geo/ile-de-france/local-areas/${id}.geojson`, "utf8"),
      ) as { features: unknown[] };
      sum += part.features.length;
    }
    expect(union.features).toHaveLength(sum);
  });
});
