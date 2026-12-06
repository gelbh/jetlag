import type { MatchingCategoryId } from "../questions/matchingQuestions";
import type { MeasuringFromKind } from "../questions/measuringQuestions";
import {
  AMSTERDAM_GEO_ASSETS,
  AMSTERDAM_MATCHING_LABEL_OVERRIDES,
  AMSTERDAM_MEASURING_LABEL_OVERRIDES,
  AMSTERDAM_REGION_PACK_ID,
} from "./packs/amsterdam/amsterdamRegionPack";
import {
  AUSTRALIA_GEO_ASSETS,
  AUSTRALIA_MATCHING_LABEL_OVERRIDES,
  AUSTRALIA_MEASURING_LABEL_OVERRIDES,
  AUSTRALIA_REGION_PACK_ID,
} from "./packs/australia/australiaRegionPack";
import {
  BERLIN_GEO_ASSETS,
  BERLIN_MATCHING_LABEL_OVERRIDES,
  BERLIN_MEASURING_LABEL_OVERRIDES,
  BERLIN_REGION_PACK_ID,
} from "./packs/berlin/berlinRegionPack";
import {
  BRISBANE_GEO_ASSETS,
  BRISBANE_MATCHING_LABEL_OVERRIDES,
  BRISBANE_MEASURING_LABEL_OVERRIDES,
  BRISBANE_REGION_PACK_ID,
} from "./packs/brisbane/brisbaneRegionPack";
import {
  BRUSSELS_GEO_ASSETS,
  BRUSSELS_MATCHING_LABEL_OVERRIDES,
  BRUSSELS_MEASURING_LABEL_OVERRIDES,
  BRUSSELS_REGION_PACK_ID,
} from "./packs/brussels/brusselsRegionPack";
import {
  DUBLIN_GEO_ASSETS,
  DUBLIN_MATCHING_LABEL_OVERRIDES,
  DUBLIN_MEASURING_LABEL_OVERRIDES,
  DUBLIN_REGION_PACK_ID,
} from "./packs/dublin/dublinRegionPack";
import {
  LONDON_GEO_ASSETS,
  LONDON_MATCHING_LABEL_OVERRIDES,
  LONDON_MEASURING_LABEL_OVERRIDES,
  LONDON_REGION_PACK_ID,
} from "./packs/london/londonRegionPack";
import {
  NYC_GEO_ASSETS,
  NYC_MATCHING_LABEL_OVERRIDES,
  NYC_MEASURING_LABEL_OVERRIDES,
  NYC_REGION_PACK_ID,
} from "./packs/nyc/nycRegionPack";
import {
  OSAKA_GEO_ASSETS,
  OSAKA_MATCHING_LABEL_OVERRIDES,
  OSAKA_MEASURING_LABEL_OVERRIDES,
  OSAKA_REGION_PACK_ID,
} from "./packs/osaka/osakaRegionPack";
import {
  PORTLAND_MAINE_GEO_ASSETS,
  PORTLAND_MAINE_MATCHING_LABEL_OVERRIDES,
  PORTLAND_MAINE_MEASURING_LABEL_OVERRIDES,
  PORTLAND_MAINE_REGION_PACK_ID,
} from "./packs/portlandMaine/portlandMaineRegionPack";
import {
  PRINCE_RUPERT_GEO_ASSETS,
  PRINCE_RUPERT_MATCHING_LABEL_OVERRIDES,
  PRINCE_RUPERT_MEASURING_LABEL_OVERRIDES,
  PRINCE_RUPERT_REGION_PACK_ID,
} from "./packs/princeRupert/princeRupertRegionPack";
import {
  SINGAPORE_GEO_ASSETS,
  SINGAPORE_MATCHING_LABEL_OVERRIDES,
  SINGAPORE_MEASURING_LABEL_OVERRIDES,
  SINGAPORE_REGION_PACK_ID,
} from "./packs/singapore/singaporeRegionPack";
import {
  SOUTHAMPTON_GEO_ASSETS,
  SOUTHAMPTON_MATCHING_LABEL_OVERRIDES,
  SOUTHAMPTON_MEASURING_LABEL_OVERRIDES,
  SOUTHAMPTON_REGION_PACK_ID,
} from "./packs/southampton/southamptonRegionPack";
import {
  LUCERNE_GEO_ASSETS,
  LUCERNE_MATCHING_LABEL_OVERRIDES,
  LUCERNE_MEASURING_LABEL_OVERRIDES,
  LUCERNE_REGION_PACK_ID,
} from "./packs/swiss/lucerneRegionPack";
import {
  SWITZERLAND_GEO_ASSETS,
  SWITZERLAND_MATCHING_LABEL_OVERRIDES,
  SWITZERLAND_MEASURING_LABEL_OVERRIDES,
  SWITZERLAND_REGION_PACK_ID,
} from "./packs/swiss/switzerlandRegionPack";
import {
  ZURICH_GEO_ASSETS,
  ZURICH_MATCHING_LABEL_OVERRIDES,
  ZURICH_MEASURING_LABEL_OVERRIDES,
  ZURICH_REGION_PACK_ID,
} from "./packs/swiss/zurichRegionPack";
import {
  SYDNEY_GEO_ASSETS,
  SYDNEY_MATCHING_LABEL_OVERRIDES,
  SYDNEY_MEASURING_LABEL_OVERRIDES,
  SYDNEY_REGION_PACK_ID,
} from "./packs/sydney/sydneyRegionPack";
import {
  TOKYO_GEO_ASSETS,
  TOKYO_MATCHING_LABEL_OVERRIDES,
  TOKYO_MEASURING_LABEL_OVERRIDES,
  TOKYO_REGION_PACK_ID,
} from "./packs/tokyo/tokyoRegionPack";
import {
  UTRECHT_GEO_ASSETS,
  UTRECHT_MATCHING_LABEL_OVERRIDES,
  UTRECHT_MEASURING_LABEL_OVERRIDES,
  UTRECHT_REGION_PACK_ID,
} from "./packs/utrecht/utrechtRegionPack";
import {
  WROCLAW_GEO_ASSETS,
  WROCLAW_MATCHING_LABEL_OVERRIDES,
  WROCLAW_MEASURING_LABEL_OVERRIDES,
  WROCLAW_REGION_PACK_ID,
} from "./packs/wroclaw/wroclawRegionPack";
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

const SWITZERLAND_UNSUPPORTED_BORDERS = new Set<MeasuringFromKind>([
  "admin1_border",
  "admin2_border",
]);

/** Single-depth metro packs: no secondary/admin4 layer (Overpass must not surface it). */
const SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING = new Set<
  "admin_division_1" | "admin_division_2" | "admin_division_3" | "admin_division_4"
>([...HIDE_COUNTRY_PROVINCE_MATCHING, "admin_division_4"]);

const SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS = new Set<MeasuringFromKind>([
  ...HIDE_COUNTRY_PROVINCE_BORDERS,
  "admin4_border",
]);

const SOUTHAMPTON_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const SOUTHAMPTON_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const BRUSSELS_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const BRUSSELS_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const BRISBANE_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const BRISBANE_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const BERLIN_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const BERLIN_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const SINGAPORE_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const SINGAPORE_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const UTRECHT_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const UTRECHT_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const WROCLAW_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const WROCLAW_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;
const AMSTERDAM_UNSUPPORTED_MATCHING = SINGLE_DEPTH_METRO_UNSUPPORTED_MATCHING;
const AMSTERDAM_UNSUPPORTED_BORDERS = SINGLE_DEPTH_METRO_UNSUPPORTED_BORDERS;

/** Australia: show admin 1–4 (CED/SED/S/T/LGA); hide empty land international border. */
const AUSTRALIA_UNSUPPORTED_MATCHING = new Set<
  "admin_division_1" | "admin_division_2" | "admin_division_3" | "admin_division_4"
>();

const AUSTRALIA_UNSUPPORTED_BORDERS = new Set<MeasuringFromKind>(["international_border"]);

type MetroRegionPackConfig = Omit<RegionPackConfig, "unsupportedMatching" | "unsupportedBorders">;

function metroRegionPack(config: MetroRegionPackConfig): RegionPackConfig {
  return {
    ...config,
    unsupportedMatching: HIDE_COUNTRY_PROVINCE_MATCHING,
    unsupportedBorders: HIDE_COUNTRY_PROVINCE_BORDERS,
  };
}

export const REGION_PACK_CONFIGS: Record<RegionPackId, RegionPackConfig> = {
  [DUBLIN_REGION_PACK_ID]: metroRegionPack({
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
  }),
  [NYC_REGION_PACK_ID]: metroRegionPack({
    id: NYC_REGION_PACK_ID,
    geoAssets: {
      primary: NYC_GEO_ASSETS.boroughs,
      secondary: NYC_GEO_ASSETS.districts,
      secondaryBySubregion: (subregionId) => NYC_GEO_ASSETS.districtsByBorough(subregionId),
    },
    subregionPropertyKey: "boroughId",
    matchingLabelOverrides: NYC_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: NYC_MEASURING_LABEL_OVERRIDES,
  }),
  [LONDON_REGION_PACK_ID]: metroRegionPack({
    id: LONDON_REGION_PACK_ID,
    geoAssets: {
      primary: LONDON_GEO_ASSETS.boroughs,
      secondary: LONDON_GEO_ASSETS.areas,
      secondaryBySubregion: (subregionId) => LONDON_GEO_ASSETS.areasByBorough(subregionId),
    },
    subregionPropertyKey: "boroughId",
    matchingLabelOverrides: LONDON_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: LONDON_MEASURING_LABEL_OVERRIDES,
  }),
  [TOKYO_REGION_PACK_ID]: metroRegionPack({
    id: TOKYO_REGION_PACK_ID,
    geoAssets: {
      primary: TOKYO_GEO_ASSETS.wards,
      secondary: TOKYO_GEO_ASSETS.areas,
      secondaryBySubregion: (subregionId) => TOKYO_GEO_ASSETS.areasByWard(subregionId),
    },
    subregionPropertyKey: "wardId",
    matchingLabelOverrides: TOKYO_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: TOKYO_MEASURING_LABEL_OVERRIDES,
  }),
  [OSAKA_REGION_PACK_ID]: metroRegionPack({
    id: OSAKA_REGION_PACK_ID,
    geoAssets: {
      primary: OSAKA_GEO_ASSETS.wards,
      secondary: OSAKA_GEO_ASSETS.areas,
      secondaryBySubregion: (subregionId) => OSAKA_GEO_ASSETS.areasByWard(subregionId),
    },
    subregionPropertyKey: "wardId",
    matchingLabelOverrides: OSAKA_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: OSAKA_MEASURING_LABEL_OVERRIDES,
  }),
  [ZURICH_REGION_PACK_ID]: metroRegionPack({
    id: ZURICH_REGION_PACK_ID,
    geoAssets: {
      primary: ZURICH_GEO_ASSETS.districts,
      secondary: ZURICH_GEO_ASSETS.quarters,
      secondaryBySubregion: (subregionId) => ZURICH_GEO_ASSETS.quartersByDistrict(subregionId),
    },
    subregionPropertyKey: "districtId",
    matchingLabelOverrides: ZURICH_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: ZURICH_MEASURING_LABEL_OVERRIDES,
  }),
  [LUCERNE_REGION_PACK_ID]: metroRegionPack({
    id: LUCERNE_REGION_PACK_ID,
    geoAssets: {
      primary: LUCERNE_GEO_ASSETS.districts,
      secondary: LUCERNE_GEO_ASSETS.municipalities,
      secondaryBySubregion: (subregionId) =>
        LUCERNE_GEO_ASSETS.municipalitiesByDistrict(subregionId),
    },
    subregionPropertyKey: "districtId",
    playAreaLevel: "secondary",
    matchingLabelOverrides: LUCERNE_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: LUCERNE_MEASURING_LABEL_OVERRIDES,
  }),
  [SWITZERLAND_REGION_PACK_ID]: {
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
  },
  [PORTLAND_MAINE_REGION_PACK_ID]: metroRegionPack({
    id: PORTLAND_MAINE_REGION_PACK_ID,
    geoAssets: {
      primary: PORTLAND_MAINE_GEO_ASSETS.districts,
      secondary: PORTLAND_MAINE_GEO_ASSETS.neighborhoods,
      secondaryBySubregion: (subregionId) =>
        PORTLAND_MAINE_GEO_ASSETS.neighborhoodsByDistrict(subregionId),
      playArea: PORTLAND_MAINE_GEO_ASSETS.municipalities,
    },
    subregionPropertyKey: "districtId",
    matchingLabelOverrides: PORTLAND_MAINE_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: PORTLAND_MAINE_MEASURING_LABEL_OVERRIDES,
  }),
  [PRINCE_RUPERT_REGION_PACK_ID]: metroRegionPack({
    id: PRINCE_RUPERT_REGION_PACK_ID,
    geoAssets: {
      primary: PRINCE_RUPERT_GEO_ASSETS.neighbourhoods,
      secondary: PRINCE_RUPERT_GEO_ASSETS.areas,
      playArea: PRINCE_RUPERT_GEO_ASSETS.city,
    },
    subregionPropertyKey: "neighbourhoodId",
    matchingLabelOverrides: PRINCE_RUPERT_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: PRINCE_RUPERT_MEASURING_LABEL_OVERRIDES,
  }),
  [SOUTHAMPTON_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: SOUTHAMPTON_REGION_PACK_ID,
      geoAssets: {
        primary: SOUTHAMPTON_GEO_ASSETS.wards,
        playArea: SOUTHAMPTON_GEO_ASSETS.city,
      },
      subregionPropertyKey: "wardId",
      matchingLabelOverrides: SOUTHAMPTON_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: SOUTHAMPTON_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: SOUTHAMPTON_UNSUPPORTED_MATCHING,
    unsupportedBorders: SOUTHAMPTON_UNSUPPORTED_BORDERS,
  },
  [AUSTRALIA_REGION_PACK_ID]: {
    id: AUSTRALIA_REGION_PACK_ID,
    geoAssets: {
      primary: AUSTRALIA_GEO_ASSETS.states,
      primaryBySubregion: (subregionId) => AUSTRALIA_GEO_ASSETS.statesByState(subregionId),
      secondary: AUSTRALIA_GEO_ASSETS.lgas,
      secondaryBySubregion: (subregionId) => AUSTRALIA_GEO_ASSETS.lgasByState(subregionId),
      matchingLevel4: AUSTRALIA_GEO_ASSETS.ced,
      matchingLevel4BySubregion: (subregionId) => AUSTRALIA_GEO_ASSETS.cedByState(subregionId),
      matchingLevel6: AUSTRALIA_GEO_ASSETS.sed,
      matchingLevel6BySubregion: (subregionId) => AUSTRALIA_GEO_ASSETS.sedByState(subregionId),
    },
    subregionPropertyKey: "stateId",
    matchingLabelOverrides: AUSTRALIA_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: AUSTRALIA_MEASURING_LABEL_OVERRIDES,
    unsupportedMatching: AUSTRALIA_UNSUPPORTED_MATCHING,
    unsupportedBorders: AUSTRALIA_UNSUPPORTED_BORDERS,
  },
  [SYDNEY_REGION_PACK_ID]: metroRegionPack({
    id: SYDNEY_REGION_PACK_ID,
    geoAssets: {
      primary: SYDNEY_GEO_ASSETS.lgas,
      playArea: SYDNEY_GEO_ASSETS.playArea,
      secondary: SYDNEY_GEO_ASSETS.sals,
    },
    subregionPropertyKey: "lgaId",
    matchingLabelOverrides: SYDNEY_MATCHING_LABEL_OVERRIDES,
    measuringLabelOverrides: SYDNEY_MEASURING_LABEL_OVERRIDES,
  }),
  [BRUSSELS_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: BRUSSELS_REGION_PACK_ID,
      geoAssets: {
        primary: BRUSSELS_GEO_ASSETS.communes,
        playArea: BRUSSELS_GEO_ASSETS.city,
      },
      subregionPropertyKey: "communeId",
      matchingLabelOverrides: BRUSSELS_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: BRUSSELS_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: BRUSSELS_UNSUPPORTED_MATCHING,
    unsupportedBorders: BRUSSELS_UNSUPPORTED_BORDERS,
  },
  [BRISBANE_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: BRISBANE_REGION_PACK_ID,
      geoAssets: {
        primary: BRISBANE_GEO_ASSETS.wards,
        playArea: BRISBANE_GEO_ASSETS.city,
      },
      subregionPropertyKey: "wardId",
      matchingLabelOverrides: BRISBANE_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: BRISBANE_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: BRISBANE_UNSUPPORTED_MATCHING,
    unsupportedBorders: BRISBANE_UNSUPPORTED_BORDERS,
  },
  [BERLIN_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: BERLIN_REGION_PACK_ID,
      geoAssets: {
        primary: BERLIN_GEO_ASSETS.bezirke,
        playArea: BERLIN_GEO_ASSETS.city,
      },
      subregionPropertyKey: "bezirkId",
      matchingLabelOverrides: BERLIN_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: BERLIN_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: BERLIN_UNSUPPORTED_MATCHING,
    unsupportedBorders: BERLIN_UNSUPPORTED_BORDERS,
  },
  [SINGAPORE_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: SINGAPORE_REGION_PACK_ID,
      geoAssets: {
        primary: SINGAPORE_GEO_ASSETS.planningAreas,
        playArea: SINGAPORE_GEO_ASSETS.city,
      },
      subregionPropertyKey: "planningAreaId",
      matchingLabelOverrides: SINGAPORE_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: SINGAPORE_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: SINGAPORE_UNSUPPORTED_MATCHING,
    unsupportedBorders: SINGAPORE_UNSUPPORTED_BORDERS,
  },
  [UTRECHT_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: UTRECHT_REGION_PACK_ID,
      geoAssets: {
        primary: UTRECHT_GEO_ASSETS.wijken,
        playArea: UTRECHT_GEO_ASSETS.city,
      },
      subregionPropertyKey: "wijkId",
      matchingLabelOverrides: UTRECHT_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: UTRECHT_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: UTRECHT_UNSUPPORTED_MATCHING,
    unsupportedBorders: UTRECHT_UNSUPPORTED_BORDERS,
  },
  [WROCLAW_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: WROCLAW_REGION_PACK_ID,
      geoAssets: {
        primary: WROCLAW_GEO_ASSETS.dzielnice,
        playArea: WROCLAW_GEO_ASSETS.city,
      },
      subregionPropertyKey: "dzielnicaId",
      matchingLabelOverrides: WROCLAW_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: WROCLAW_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: WROCLAW_UNSUPPORTED_MATCHING,
    unsupportedBorders: WROCLAW_UNSUPPORTED_BORDERS,
  },
  [AMSTERDAM_REGION_PACK_ID]: {
    ...metroRegionPack({
      id: AMSTERDAM_REGION_PACK_ID,
      geoAssets: {
        primary: AMSTERDAM_GEO_ASSETS.stadsdelen,
        playArea: AMSTERDAM_GEO_ASSETS.city,
      },
      subregionPropertyKey: "stadsdeelId",
      matchingLabelOverrides: AMSTERDAM_MATCHING_LABEL_OVERRIDES,
      measuringLabelOverrides: AMSTERDAM_MEASURING_LABEL_OVERRIDES,
    }),
    unsupportedMatching: AMSTERDAM_UNSUPPORTED_MATCHING,
    unsupportedBorders: AMSTERDAM_UNSUPPORTED_BORDERS,
  },
};

export function getRegionPackConfig(packId: RegionPackId): RegionPackConfig | undefined {
  return REGION_PACK_CONFIGS[packId];
}

export function isKnownRegionPack(
  regionPackId: RegionPackId | undefined,
): regionPackId is RegionPackId {
  return regionPackId !== undefined && regionPackId in REGION_PACK_CONFIGS;
}
