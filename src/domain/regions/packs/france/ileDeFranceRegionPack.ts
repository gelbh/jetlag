import type { MatchingCategoryId } from "../../../questions/matchingQuestions";
import type { MeasuringFromKind } from "../../../questions/measuringQuestions";
import type { RegionPackId, RegionPackLabelOverride } from "../../regionPack";
import { metroRegionPack, type RegionPackConfig } from "../../regionPackConfigHelpers";

export const ILE_DE_FRANCE_REGION_PACK_ID = "ile-de-france" satisfies RegionPackId;

export const ILE_DE_FRANCE_GEO_ASSETS = {
  departements: "/geo/ile-de-france/departements.geojson",
  localAreas: "/geo/ile-de-france/local-areas.geojson",
  localAreasByDepartement: (departementId: string) =>
    `/geo/ile-de-france/local-areas/${departementId}.geojson`,
  region: "/geo/ile-de-france/region.geojson",
} as const;

export const ILE_DE_FRANCE_MATCHING_LABEL_OVERRIDES: Partial<
  Record<MatchingCategoryId, RegionPackLabelOverride>
> = {
  admin_division_3: {
    label: "Département",
    promptNoun: "département",
    ruleSummary: "One of the départements in the framed Île-de-France play area.",
  },
  admin_division_4: {
    label: "Local area",
    promptNoun: "local area",
    ruleSummary: "A commune or Paris arrondissement within the framed Île-de-France play area.",
  },
};

export const ILE_DE_FRANCE_MEASURING_LABEL_OVERRIDES: Partial<
  Record<MeasuringFromKind, RegionPackLabelOverride>
> = {
  admin3_border: {
    label: "Département border",
    promptNoun: "a département border",
  },
  admin4_border: {
    label: "Local area border",
    promptNoun: "a local area border",
  },
};

export function isIleDeFranceRegionPack(regionPackId: RegionPackId | undefined): boolean {
  return regionPackId === ILE_DE_FRANCE_REGION_PACK_ID;
}

export const ILE_DE_FRANCE_REGION_PACK_CONFIG: RegionPackConfig = metroRegionPack({
  id: ILE_DE_FRANCE_REGION_PACK_ID,
  geoAssets: {
    primary: ILE_DE_FRANCE_GEO_ASSETS.departements,
    secondary: ILE_DE_FRANCE_GEO_ASSETS.localAreas,
    secondaryBySubregion: (subregionId) =>
      ILE_DE_FRANCE_GEO_ASSETS.localAreasByDepartement(subregionId),
    playArea: ILE_DE_FRANCE_GEO_ASSETS.region,
  },
  subregionPropertyKey: "departementId",
  matchingLabelOverrides: ILE_DE_FRANCE_MATCHING_LABEL_OVERRIDES,
  measuringLabelOverrides: ILE_DE_FRANCE_MEASURING_LABEL_OVERRIDES,
});
