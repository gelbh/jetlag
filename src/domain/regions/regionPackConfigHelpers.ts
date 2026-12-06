import type { MatchingCategoryId } from "../questions/matchingQuestions";
import type { MeasuringFromKind } from "../questions/measuringQuestions";
import type { RegionPackId, RegionPackLabelOverride } from "./regionPack";

export interface RegionPackGeoAssets {
  primary: string;
  primaryBySubregion?: (subregionId: string) => string;
  secondary?: string;
  secondaryBySubregion?: (subregionId: string) => string;
  matchingLevel4?: string;
  matchingLevel4BySubregion?: (subregionId: string) => string;
  matchingLevel6?: string;
  matchingLevel6BySubregion?: (subregionId: string) => string;
  playArea?: string;
}

export interface RegionPackConfig {
  id: RegionPackId;
  geoAssets: RegionPackGeoAssets;
  subregionPropertyKey: string;
  playAreaLevel?: "primary" | "secondary";
  matchingLabelOverrides: Partial<Record<MatchingCategoryId, RegionPackLabelOverride>>;
  measuringLabelOverrides: Partial<Record<MeasuringFromKind, RegionPackLabelOverride>>;
  unsupportedMatching: ReadonlySet<
    "admin_division_1" | "admin_division_2" | "admin_division_3" | "admin_division_4"
  >;
  unsupportedBorders: ReadonlySet<MeasuringFromKind>;
}

const HIDE_COUNTRY_PROVINCE_MATCHING = new Set<"admin_division_1" | "admin_division_2">([
  "admin_division_1",
  "admin_division_2",
]);

const HIDE_COUNTRY_PROVINCE_BORDERS = new Set<MeasuringFromKind>([
  "admin1_border",
  "admin2_border",
  "international_border",
]);

/** Single-depth metro packs: no secondary/admin4 layer (Overpass must not surface it). */
const SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING = new Set<
  "admin_division_1" | "admin_division_2" | "admin_division_3" | "admin_division_4"
>([...HIDE_COUNTRY_PROVINCE_MATCHING, "admin_division_4"]);

const SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS = new Set<MeasuringFromKind>([
  ...HIDE_COUNTRY_PROVINCE_BORDERS,
  "admin4_border",
]);

type MetroRegionPackConfig = Omit<RegionPackConfig, "unsupportedMatching" | "unsupportedBorders">;

export function metroRegionPack(config: MetroRegionPackConfig): RegionPackConfig {
  return {
    ...config,
    unsupportedMatching: HIDE_COUNTRY_PROVINCE_MATCHING,
    unsupportedBorders: HIDE_COUNTRY_PROVINCE_BORDERS,
  };
}

export function singleDepthMetroRegionPack(config: MetroRegionPackConfig): RegionPackConfig {
  return {
    ...config,
    unsupportedMatching: SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING,
    unsupportedBorders: SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS,
  };
}
