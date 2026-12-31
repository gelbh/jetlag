import type { GamePreset } from "../../session/presets/gamePreset";
import { GAME_PRESET_SCHEMA_VERSION } from "../../session/presets/gamePreset";
import { recommendGameSizeFromPlayAreaSquareMiles } from "../../session/size/gameSize";
import { defaultAdvancedSessionSettings } from "../../session/tools/advancedSessionSettings";
import { amsterdamPresets } from "../packs/amsterdam/presets";
import { australiaPresets } from "../packs/australia/presets";
import { berlinPresets } from "../packs/berlin/presets";
import { brisbanePresets } from "../packs/brisbane/presets";
import { brusselsPresets } from "../packs/brussels/presets";
import { dublinPresets } from "../packs/dublin/presets";
import { ileDeFrancePresets } from "../packs/france/presets";
import { leipzigPresets } from "../packs/leipzig/presets";
import { londonPresets } from "../packs/london/presets";
import { nycPresets } from "../packs/nyc/presets";
import { osakaPresets } from "../packs/osaka/presets";
import { portlandMainePresets } from "../packs/portlandMaine/presets";

import { princeRupertPresets } from "../packs/princeRupert/presets";
import { singaporePresets } from "../packs/singapore/presets";
import { southamptonPresets } from "../packs/southampton/presets";
import { swissPresets } from "../packs/swiss/presets";
import { sydneyPresets } from "../packs/sydney/presets";
import { tokyoPresets } from "../packs/tokyo/presets";
import { utrechtPresets } from "../packs/utrecht/presets";
import { wroclawPresets } from "../packs/wroclaw/presets";
import { mergeRegionPackFlavorCategories } from "../regionPackFlavorCategories";
import { attachPlayArea } from "./attachPlayArea";
import type { BundledGamePresetDefinition } from "./shared";

export type { BundledGamePresetDefinition } from "./shared";
export { EXPANSION_OFF, titleCase } from "./shared";

export const BUNDLED_GAME_PRESET_DEFINITIONS: readonly BundledGamePresetDefinition[] = [
  ...dublinPresets(),
  ...nycPresets(),
  ...portlandMainePresets(),
  ...londonPresets(),
  ...tokyoPresets(),
  ...osakaPresets(),
  ...swissPresets(),
  ...princeRupertPresets(),
  ...southamptonPresets(),
  ...australiaPresets(),
  ...sydneyPresets(),
  ...brusselsPresets(),
  ...brisbanePresets(),
  ...berlinPresets(),
  ...singaporePresets(),
  ...utrechtPresets(),
  ...wroclawPresets(),
  ...amsterdamPresets(),
  ...ileDeFrancePresets(),
  ...leipzigPresets(),
];

export function isBundledPresetId(id: string): boolean {
  return id.startsWith("bundled:");
}

export function bundledPresetDefinition(id: string): BundledGamePresetDefinition | undefined {
  return BUNDLED_GAME_PRESET_DEFINITIONS.find((preset) => preset.id === id);
}

export function buildBundledGamePresets(now = new Date().toISOString()): GamePreset[] {
  return BUNDLED_GAME_PRESET_DEFINITIONS.map((definition) => {
    const distanceUnit = definition.distanceUnit ?? "metric";
    const gameSize = recommendGameSizeFromPlayAreaSquareMiles(
      definition.playAreaSquareMiles,
      distanceUnit,
    );
    const defaults = defaultAdvancedSessionSettings(gameSize, distanceUnit);
    const advancedSettings = {
      ...defaults,
      ...definition.advancedSettingsPatch,
    };
    return {
      id: definition.id,
      name: definition.name,
      createdAt: now,
      updatedAt: now,
      schemaVersion: GAME_PRESET_SCHEMA_VERSION,
      gameSize,
      distanceUnit,
      advancedSettings: {
        ...advancedSettings,
        customCategories: mergeRegionPackFlavorCategories(
          advancedSettings.customCategories ?? [],
          definition.regionPackId,
        ),
      },
      placeLabel: definition.placeLabel,
      regionPackId: definition.regionPackId,
      subregionId: definition.subregionId,
      transitMetroId: definition.transitMetroId,
      bundled: true,
      migrationStatus: "ok" as const,
    };
  });
}

export function mergeBundledPresets(existing: GamePreset[]): GamePreset[] {
  const userPresets = existing.filter((preset) => !isBundledPresetId(preset.id));
  const bundledCreatedAt =
    existing.find((preset) => isBundledPresetId(preset.id))?.createdAt ?? new Date().toISOString();
  const bundled = buildBundledGamePresets(bundledCreatedAt);
  return [...bundled, ...userPresets];
}

export { attachPlayArea };
