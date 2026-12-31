import { attachPlayArea } from "../../presets/attachPlayArea";
import { type BundledGamePresetDefinition, EXPANSION_OFF } from "../../presets/shared";
import { LEIPZIG_REGION_PACK_ID } from "./leipzigRegionPack";

export const LEIPZIG_STADTBEZIRKE = [
  { id: "lzg-mitte", name: "Mitte" },
  { id: "lzg-nordost", name: "Nordost" },
  { id: "lzg-ost", name: "Ost" },
  { id: "lzg-suedost", name: "Südost" },
  { id: "lzg-sued", name: "Süd" },
  { id: "lzg-suedwest", name: "Südwest" },
  { id: "lzg-west", name: "West" },
  { id: "lzg-alt-west", name: "Alt-West" },
  { id: "lzg-nordwest", name: "Nordwest" },
  { id: "lzg-nord", name: "Nord" },
] as const;

const GERMANY = [
  { id: "continent-europe", category: "Continent", name: "Europe" },
  { id: "country-germany", category: "Country", name: "Germany" },
] as const;

const SHARED = {
  distanceUnit: "metric",
  advancedSettingsPatch: EXPANSION_OFF,
  transitMetroId: "leipzig",
} as const;

export function leipzigPresets(): BundledGamePresetDefinition[] {
  const base = [...GERMANY, { id: "metro-leipzig", category: "Metro", name: "Leipzig" }];
  return [
    attachPlayArea({
      ...SHARED,
      id: "bundled:leipzig",
      name: "Leipzig",
      description: "10 Stadtbezirke covering the city of Leipzig.",
      placeLabel: "Leipzig, Germany",
      regionPackId: LEIPZIG_REGION_PACK_ID,
      hierarchy: base,
    }),
    ...LEIPZIG_STADTBEZIRKE.map((bezirk) =>
      attachPlayArea({
        ...SHARED,
        id: `bundled:leipzig-${bezirk.id}`,
        name: bezirk.name,
        description: `${bezirk.name} Stadtbezirk.`,
        placeLabel: `${bezirk.name}, Leipzig, Germany`,
        regionPackId: LEIPZIG_REGION_PACK_ID,
        subregionId: bezirk.id,
        hierarchy: [...base, { id: bezirk.id, category: "Stadtbezirk", name: bezirk.name }],
      }),
    ),
  ];
}
