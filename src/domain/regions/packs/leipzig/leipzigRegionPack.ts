import type { RegionPackId } from "../../regionPack";
import { metroRegionPack, type RegionPackConfig } from "../../regionPackConfigHelpers";

export const LEIPZIG_REGION_PACK_ID = "leipzig" satisfies RegionPackId;

export const LEIPZIG_REGION_PACK_CONFIG: RegionPackConfig = metroRegionPack({
  id: LEIPZIG_REGION_PACK_ID,
  geoAssets: {
    primary: "/geo/leipzig/stadtbezirke.geojson",
    secondary: "/geo/leipzig/ortsteile.geojson",
    secondaryBySubregion: (id) => `/geo/leipzig/ortsteile/${id}.geojson`,
    playArea: "/geo/leipzig/city.geojson",
  },
  subregionPropertyKey: "stadtbezirkId",
  matchingLabelOverrides: {
    admin_division_3: {
      label: "Stadtbezirk",
      promptNoun: "Stadtbezirk",
      ruleSummary: "One of the Stadtbezirke in the framed Leipzig play area.",
    },
    admin_division_4: {
      label: "Ortsteil",
      promptNoun: "Ortsteil",
      ruleSummary: "An Ortsteil within the framed Leipzig play area.",
    },
  },
  measuringLabelOverrides: {
    admin3_border: { label: "Stadtbezirk border", promptNoun: "a Stadtbezirk border" },
    admin4_border: { label: "Ortsteil border", promptNoun: "an Ortsteil border" },
  },
});
