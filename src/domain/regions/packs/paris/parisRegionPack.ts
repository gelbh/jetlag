import type { MatchingCategoryId } from "../../../questions/matchingQuestions";
import type { MeasuringFromKind } from "../../../questions/measuringQuestions";
import type { RegionPackId, RegionPackLabelOverride } from "../../regionPack";
import { type RegionPackConfig, singleDepthMetroRegionPack } from "../../regionPackConfigHelpers";

export const PARIS_REGION_PACK_ID = "paris" satisfies RegionPackId;

export const PARIS_GEO_ASSETS = {
  arrondissements: "/geo/paris/arrondissements.geojson",
  city: "/geo/paris/city.geojson",
} as const;

export const PARIS_MATCHING_LABEL_OVERRIDES: Partial<
  Record<MatchingCategoryId, RegionPackLabelOverride>
> = {
  admin_division_3: {
    label: "Arrondissement",
    promptNoun: "Arrondissement",
    ruleSummary: "One of the 20 arrondissements in the framed Paris play area.",
  },
};

export const PARIS_MEASURING_LABEL_OVERRIDES: Partial<
  Record<MeasuringFromKind, RegionPackLabelOverride>
> = {
  admin3_border: {
    label: "Arrondissement border",
    promptNoun: "an Arrondissement border",
  },
};

export const PARIS_REGION_PACK_CONFIG: RegionPackConfig = singleDepthMetroRegionPack({
  id: PARIS_REGION_PACK_ID,
  geoAssets: {
    primary: PARIS_GEO_ASSETS.arrondissements,
    playArea: PARIS_GEO_ASSETS.city,
  },
  subregionPropertyKey: "arrondissementId",
  matchingLabelOverrides: PARIS_MATCHING_LABEL_OVERRIDES,
  measuringLabelOverrides: PARIS_MEASURING_LABEL_OVERRIDES,
});
