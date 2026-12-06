import type { MatchingCategoryId } from "../../../questions/matchingQuestions";
import type { MeasuringFromKind } from "../../../questions/measuringQuestions";
import type { DublinCouncilFilter, RegionPackId, RegionPackLabelOverride } from "../../regionPack";
import { metroRegionPack, type RegionPackConfig } from "../../regionPackConfigHelpers";

export const DUBLIN_REGION_PACK_ID = "dublin" satisfies RegionPackId;

export const DUBLIN_GEO_ASSETS = {
  councils: "/geo/dublin/councils.geojson",
  leas: "/geo/dublin/leas.geojson",
  leasByCouncil: (councilId: DublinCouncilFilter) => `/geo/dublin/leas/${councilId}.geojson`,
} as const;

export const DUBLIN_MATCHING_LABEL_OVERRIDES: Partial<
  Record<MatchingCategoryId, RegionPackLabelOverride>
> = {
  admin_division_3: {
    label: "Local Authority",
    promptNoun: "local authority",
    ruleSummary: "One of the four Dublin local authorities (city or county council).",
  },
  admin_division_4: {
    label: "Local Electoral Area",
    promptNoun: "local electoral area",
    ruleSummary: "A local electoral area (LEA) within the framed Dublin play area.",
  },
};

export const DUBLIN_MEASURING_LABEL_OVERRIDES: Partial<
  Record<MeasuringFromKind, RegionPackLabelOverride>
> = {
  admin3_border: {
    label: "Local authority border",
    promptNoun: "a local authority border",
  },
  admin4_border: {
    label: "Local electoral area border",
    promptNoun: "a local electoral area border",
  },
};

export function isDublinRegionPack(regionPackId: RegionPackId | undefined): boolean {
  return regionPackId === DUBLIN_REGION_PACK_ID;
}

export const DUBLIN_REGION_PACK_CONFIG: RegionPackConfig = metroRegionPack({
  id: DUBLIN_REGION_PACK_ID,
  geoAssets: {
    primary: DUBLIN_GEO_ASSETS.councils,
    secondary: DUBLIN_GEO_ASSETS.leas,
    secondaryBySubregion: (subregionId) =>
      DUBLIN_GEO_ASSETS.leasByCouncil(subregionId as "dcc" | "fingal" | "sdcc" | "dlr"),
  },
  subregionPropertyKey: "councilId",
  matchingLabelOverrides: DUBLIN_MATCHING_LABEL_OVERRIDES,
  measuringLabelOverrides: DUBLIN_MEASURING_LABEL_OVERRIDES,
});
