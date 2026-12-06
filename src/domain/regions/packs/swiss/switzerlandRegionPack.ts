import type { MatchingCategoryId } from "../../../questions/matchingQuestions";
import type { MeasuringFromKind } from "../../../questions/measuringQuestions";
import type { RegionPackId, RegionPackLabelOverride } from "../../regionPack";
import { metroRegionPack, type RegionPackConfig } from "../../regionPackConfigHelpers";

const SWITZERLAND_UNSUPPORTED_BORDERS = new Set<MeasuringFromKind>([
  "admin1_border",
  "admin2_border",
]);

export const SWITZERLAND_REGION_PACK_ID = "switzerland" satisfies RegionPackId;

export const SWITZERLAND_GEO_ASSETS = {
  cantons: "/geo/switzerland/cantons.geojson",
  municipalities: "/geo/switzerland/municipalities.geojson",
  municipalitiesByCanton: (cantonId: string) =>
    `/geo/switzerland/municipalities/${cantonId}.geojson`,
} as const;

export const SWITZERLAND_MATCHING_LABEL_OVERRIDES: Partial<
  Record<MatchingCategoryId, RegionPackLabelOverride>
> = {
  admin_division_3: {
    label: "Canton",
    promptNoun: "canton",
    ruleSummary: "One of the cantons in the framed Swiss play area.",
  },
  admin_division_4: {
    label: "Municipality",
    promptNoun: "municipality",
    ruleSummary: "A municipality within the framed Swiss play area.",
  },
};

export const SWITZERLAND_MEASURING_LABEL_OVERRIDES: Partial<
  Record<MeasuringFromKind, RegionPackLabelOverride>
> = {
  admin3_border: {
    label: "Canton border",
    promptNoun: "a canton border",
  },
  admin4_border: {
    label: "Municipality border",
    promptNoun: "a municipality border",
  },
};

export const SWITZERLAND_REGION_PACK_CONFIG: RegionPackConfig = {
  ...metroRegionPack({
    id: SWITZERLAND_REGION_PACK_ID,
    geoAssets: {
      primary: SWITZERLAND_GEO_ASSETS.cantons,
      secondary: SWITZERLAND_GEO_ASSETS.municipalities,
      secondaryBySubregion: (subregionId) =>
        SWITZERLAND_GEO_ASSETS.municipalitiesByCanton(subregionId),
    },
    subregionPropertyKey: "cantonId",
    matchingLabelOverrides: SWITZERLAND_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: SWITZERLAND_MEASURING_LABEL_OVERRIDES,
  }),
  unsupportedBorders: SWITZERLAND_UNSUPPORTED_BORDERS,
};
