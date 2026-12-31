import {
  AMSTERDAM_REGION_PACK_CONFIG,
  AMSTERDAM_REGION_PACK_ID,
} from "./packs/amsterdam/amsterdamRegionPack";
import {
  AUSTRALIA_REGION_PACK_CONFIG,
  AUSTRALIA_REGION_PACK_ID,
} from "./packs/australia/australiaRegionPack";
import { BERLIN_REGION_PACK_CONFIG, BERLIN_REGION_PACK_ID } from "./packs/berlin/berlinRegionPack";
import {
  BRISBANE_REGION_PACK_CONFIG,
  BRISBANE_REGION_PACK_ID,
} from "./packs/brisbane/brisbaneRegionPack";
import {
  BRUSSELS_REGION_PACK_CONFIG,
  BRUSSELS_REGION_PACK_ID,
} from "./packs/brussels/brusselsRegionPack";
import { DUBLIN_REGION_PACK_CONFIG, DUBLIN_REGION_PACK_ID } from "./packs/dublin/dublinRegionPack";
import {
  ILE_DE_FRANCE_REGION_PACK_CONFIG,
  ILE_DE_FRANCE_REGION_PACK_ID,
} from "./packs/france/ileDeFranceRegionPack";
import {
  LEIPZIG_REGION_PACK_CONFIG,
  LEIPZIG_REGION_PACK_ID,
} from "./packs/leipzig/leipzigRegionPack";
import { LONDON_REGION_PACK_CONFIG, LONDON_REGION_PACK_ID } from "./packs/london/londonRegionPack";
import { NYC_REGION_PACK_CONFIG, NYC_REGION_PACK_ID } from "./packs/nyc/nycRegionPack";
import { OSAKA_REGION_PACK_CONFIG, OSAKA_REGION_PACK_ID } from "./packs/osaka/osakaRegionPack";
import {
  PORTLAND_MAINE_REGION_PACK_CONFIG,
  PORTLAND_MAINE_REGION_PACK_ID,
} from "./packs/portlandMaine/portlandMaineRegionPack";
import {
  PRINCE_RUPERT_REGION_PACK_CONFIG,
  PRINCE_RUPERT_REGION_PACK_ID,
} from "./packs/princeRupert/princeRupertRegionPack";
import {
  SINGAPORE_REGION_PACK_CONFIG,
  SINGAPORE_REGION_PACK_ID,
} from "./packs/singapore/singaporeRegionPack";
import {
  SOUTHAMPTON_REGION_PACK_CONFIG,
  SOUTHAMPTON_REGION_PACK_ID,
} from "./packs/southampton/southamptonRegionPack";
import {
  LUCERNE_REGION_PACK_CONFIG,
  LUCERNE_REGION_PACK_ID,
} from "./packs/swiss/lucerneRegionPack";
import {
  SWITZERLAND_REGION_PACK_CONFIG,
  SWITZERLAND_REGION_PACK_ID,
} from "./packs/swiss/switzerlandRegionPack";
import { ZURICH_REGION_PACK_CONFIG, ZURICH_REGION_PACK_ID } from "./packs/swiss/zurichRegionPack";
import { SYDNEY_REGION_PACK_CONFIG, SYDNEY_REGION_PACK_ID } from "./packs/sydney/sydneyRegionPack";
import { TOKYO_REGION_PACK_CONFIG, TOKYO_REGION_PACK_ID } from "./packs/tokyo/tokyoRegionPack";
import {
  UTRECHT_REGION_PACK_CONFIG,
  UTRECHT_REGION_PACK_ID,
} from "./packs/utrecht/utrechtRegionPack";
import {
  WROCLAW_REGION_PACK_CONFIG,
  WROCLAW_REGION_PACK_ID,
} from "./packs/wroclaw/wroclawRegionPack";
import type { RegionPackId } from "./regionPack";
import type { RegionPackConfig } from "./regionPackConfigHelpers";

export type { RegionPackConfig, RegionPackGeoAssets } from "./regionPackConfigHelpers";

export const REGION_PACK_CONFIGS = {
  [DUBLIN_REGION_PACK_ID]: DUBLIN_REGION_PACK_CONFIG,
  [NYC_REGION_PACK_ID]: NYC_REGION_PACK_CONFIG,
  [LONDON_REGION_PACK_ID]: LONDON_REGION_PACK_CONFIG,
  [TOKYO_REGION_PACK_ID]: TOKYO_REGION_PACK_CONFIG,
  [OSAKA_REGION_PACK_ID]: OSAKA_REGION_PACK_CONFIG,
  [ZURICH_REGION_PACK_ID]: ZURICH_REGION_PACK_CONFIG,
  [LUCERNE_REGION_PACK_ID]: LUCERNE_REGION_PACK_CONFIG,
  [SWITZERLAND_REGION_PACK_ID]: SWITZERLAND_REGION_PACK_CONFIG,
  [PORTLAND_MAINE_REGION_PACK_ID]: PORTLAND_MAINE_REGION_PACK_CONFIG,
  [PRINCE_RUPERT_REGION_PACK_ID]: PRINCE_RUPERT_REGION_PACK_CONFIG,
  [SOUTHAMPTON_REGION_PACK_ID]: SOUTHAMPTON_REGION_PACK_CONFIG,
  [AUSTRALIA_REGION_PACK_ID]: AUSTRALIA_REGION_PACK_CONFIG,
  [SYDNEY_REGION_PACK_ID]: SYDNEY_REGION_PACK_CONFIG,
  [BRUSSELS_REGION_PACK_ID]: BRUSSELS_REGION_PACK_CONFIG,
  [BRISBANE_REGION_PACK_ID]: BRISBANE_REGION_PACK_CONFIG,
  [BERLIN_REGION_PACK_ID]: BERLIN_REGION_PACK_CONFIG,
  [SINGAPORE_REGION_PACK_ID]: SINGAPORE_REGION_PACK_CONFIG,
  [UTRECHT_REGION_PACK_ID]: UTRECHT_REGION_PACK_CONFIG,
  [WROCLAW_REGION_PACK_ID]: WROCLAW_REGION_PACK_CONFIG,
  [AMSTERDAM_REGION_PACK_ID]: AMSTERDAM_REGION_PACK_CONFIG,
  [ILE_DE_FRANCE_REGION_PACK_ID]: ILE_DE_FRANCE_REGION_PACK_CONFIG,
  [LEIPZIG_REGION_PACK_ID]: LEIPZIG_REGION_PACK_CONFIG,
} satisfies Record<RegionPackId, RegionPackConfig>;

export function getRegionPackConfig(packId: RegionPackId): RegionPackConfig | undefined {
  return REGION_PACK_CONFIGS[packId];
}

export function isKnownRegionPack(
  regionPackId: RegionPackId | undefined,
): regionPackId is RegionPackId {
  return regionPackId !== undefined && regionPackId in REGION_PACK_CONFIGS;
}
