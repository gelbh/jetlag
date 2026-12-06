import type { MatchingCategoryId } from "../../../questions/matchingQuestions";
import type { MeasuringFromKind } from "../../../questions/measuringQuestions";
import type { RegionPackId, RegionPackLabelOverride } from "../../regionPack";
import { metroRegionPack, type RegionPackConfig } from "../../regionPackConfigHelpers";

export const ZURICH_REGION_PACK_ID = "zurich" satisfies RegionPackId;

export const ZURICH_GEO_ASSETS = {
  districts: "/geo/zurich/districts.geojson",
  quarters: "/geo/zurich/quarters.geojson",
  quartersByDistrict: (districtId: string) => `/geo/zurich/quarters/${districtId}.geojson`,
} as const;

export const ZURICH_MATCHING_LABEL_OVERRIDES: Partial<
  Record<MatchingCategoryId, RegionPackLabelOverride>
> = {
  admin_division_3: {
    label: "District",
    promptNoun: "district",
    ruleSummary: "One of the districts in the framed Zürich play area.",
  },
  admin_division_4: {
    label: "City quarter",
    promptNoun: "city quarter",
    ruleSummary: "A city quarter within the framed Zürich play area.",
  },
};

export const ZURICH_MEASURING_LABEL_OVERRIDES: Partial<
  Record<MeasuringFromKind, RegionPackLabelOverride>
> = {
  admin3_border: {
    label: "District border",
    promptNoun: "a district border",
  },
  admin4_border: {
    label: "City quarter border",
    promptNoun: "a city quarter border",
  },
};

export function isZurichRegionPack(regionPackId: RegionPackId | undefined): boolean {
  return regionPackId === ZURICH_REGION_PACK_ID;
}

export const ZURICH_REGION_PACK_CONFIG: RegionPackConfig = metroRegionPack({
  id: ZURICH_REGION_PACK_ID,
  geoAssets: {
    primary: ZURICH_GEO_ASSETS.districts,
    secondary: ZURICH_GEO_ASSETS.quarters,
    secondaryBySubregion: (subregionId) => ZURICH_GEO_ASSETS.quartersByDistrict(subregionId),
  },
  subregionPropertyKey: "districtId",
  matchingLabelOverrides: ZURICH_MATCHING_LABEL_OVERRIDES,
  measuringLabelOverrides: ZURICH_MEASURING_LABEL_OVERRIDES,
});
