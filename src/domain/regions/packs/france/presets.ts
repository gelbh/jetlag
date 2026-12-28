import { attachPlayArea } from "../../presets/attachPlayArea";
import { type BundledGamePresetDefinition, EXPANSION_OFF } from "../../presets/shared";
import { ILE_DE_FRANCE_REGION_PACK_ID } from "./ileDeFranceRegionPack";

export const IDF_DEPARTEMENTS = [
  { id: "75", name: "Paris" },
  { id: "77", name: "Seine-et-Marne" },
  { id: "78", name: "Yvelines" },
  { id: "91", name: "Essonne" },
  { id: "92", name: "Hauts-de-Seine" },
  { id: "93", name: "Seine-Saint-Denis" },
  { id: "94", name: "Val-de-Marne" },
  { id: "95", name: "Val-d'Oise" },
] as const;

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

export function ileDeFrancePresets(): BundledGamePresetDefinition[] {
  const baseHierarchy = [
    { id: "continent-europe", category: "Continent", name: "Europe" },
    { id: "country-france", category: "Country", name: "France" },
    { id: "region-ile-de-france", category: "Region", name: "Île-de-France" },
  ] as const;

  const parisDept = IDF_DEPARTEMENTS.find((dept) => dept.id === "75");
  if (!parisDept) {
    throw new Error("IDF département 75 missing");
  }

  return [
    attachPlayArea({
      id: "bundled:ile-de-france",
      name: "Île-de-France",
      description: "Eight départements covering the Île-de-France région.",
      placeLabel: "Île-de-France, France",
      regionPackId: ILE_DE_FRANCE_REGION_PACK_ID,
      hierarchy: baseHierarchy,
      distanceUnit: "metric",
      advancedSettingsPatch: EXPANSION_OFF,
      transitMetroId: "paris",
    }),
    ...IDF_DEPARTEMENTS.map((departement) =>
      attachPlayArea({
        id: `bundled:ile-de-france-${departement.id}`,
        name: departement.name,
        description: `${departement.name} département.`,
        placeLabel: `${departement.name}, Île-de-France, France`,
        regionPackId: ILE_DE_FRANCE_REGION_PACK_ID,
        subregionId: departement.id,
        hierarchy: [
          ...baseHierarchy,
          {
            id: `departement-${departement.id}`,
            category: "Département",
            name: departement.name,
          },
        ],
        distanceUnit: "metric",
        advancedSettingsPatch: EXPANSION_OFF,
        transitMetroId: "paris",
      }),
    ),
    ...PARIS_ARRONDISSEMENTS.map((arrondissement) =>
      attachPlayArea({
        id: `bundled:ile-de-france-75-${arrondissement.id}`,
        name: arrondissement.name,
        description: `${arrondissement.name} Arrondissement.`,
        placeLabel: `${arrondissement.name}, Paris, France`,
        regionPackId: ILE_DE_FRANCE_REGION_PACK_ID,
        subregionId: "75",
        hierarchy: [
          ...baseHierarchy,
          {
            id: `departement-${parisDept.id}`,
            category: "Département",
            name: parisDept.name,
          },
          {
            id: `arrondissement-${arrondissement.id}`,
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
