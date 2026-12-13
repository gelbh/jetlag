import { attachPlayArea } from "../../presets/attachPlayArea";
import { type BundledGamePresetDefinition, EXPANSION_OFF } from "../../presets/shared";
import { PARIS_REGION_PACK_ID } from "./parisRegionPack";

export const PARIS_ARRONDISSEMENTS = [
  { id: "1", name: "1er" },
  { id: "2", name: "2e" },
  { id: "3", name: "3e" },
  { id: "4", name: "4e" },
  { id: "5", name: "5e" },
  { id: "6", name: "6e" },
  { id: "7", name: "7e" },
  { id: "8", name: "8e" },
  { id: "9", name: "9e" },
  { id: "10", name: "10e" },
  { id: "11", name: "11e" },
  { id: "12", name: "12e" },
  { id: "13", name: "13e" },
  { id: "14", name: "14e" },
  { id: "15", name: "15e" },
  { id: "16", name: "16e" },
  { id: "17", name: "17e" },
  { id: "18", name: "18e" },
  { id: "19", name: "19e" },
  { id: "20", name: "20e" },
] as const;

export function parisPresets(): BundledGamePresetDefinition[] {
  const baseHierarchy = [
    { id: "continent-europe", category: "Continent", name: "Europe" },
    { id: "country-france", category: "Country", name: "France" },
    { id: "metro-paris", category: "Metro", name: "Paris" },
  ] as const;

  return [
    attachPlayArea({
      id: "bundled:paris",
      name: "Paris",
      description: "20 arrondissements covering Paris inside the périphérique.",
      placeLabel: "Paris, France",
      regionPackId: PARIS_REGION_PACK_ID,
      hierarchy: baseHierarchy,
      distanceUnit: "metric",
      advancedSettingsPatch: EXPANSION_OFF,
      transitMetroId: "paris",
    }),
    ...PARIS_ARRONDISSEMENTS.map((arrondissement) =>
      attachPlayArea({
        id: `bundled:paris-${arrondissement.id}`,
        name: arrondissement.name,
        description: `${arrondissement.name} Arrondissement.`,
        placeLabel: `${arrondissement.name}, Paris, France`,
        regionPackId: PARIS_REGION_PACK_ID,
        subregionId: arrondissement.id,
        hierarchy: [
          ...baseHierarchy,
          {
            id: arrondissement.id,
            category: "Arrondissement",
            name: arrondissement.name,
          },
        ],
        distanceUnit: "metric",
        advancedSettingsPatch: EXPANSION_OFF,
        transitMetroId: "paris",
      }),
    ),
  ];
}
