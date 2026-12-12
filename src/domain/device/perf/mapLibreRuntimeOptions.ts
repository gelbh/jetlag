export type MapLibreRuntimeOptions = {
  fadeDuration: number;
  maxTileCacheSize: number | null;
};

export type LeanMapHints = {
  deviceMemory?: number;
  saveData?: boolean;
};

/** Symbol-collision fade off; null tile cache = dynamic sizing. */
const NORMAL_MAP_RUNTIME: MapLibreRuntimeOptions = {
  fadeDuration: 0,
  maxTileCacheSize: null,
};

const LEAN_MAP_RUNTIME: MapLibreRuntimeOptions = {
  fadeDuration: 0,
  maxTileCacheSize: 50,
};

type LeanMapNavigator = {
  deviceMemory?: number;
  connection?: { saveData?: boolean } | null;
};

export function readLeanMapHints(
  navigatorLike: LeanMapNavigator | null = typeof navigator === "undefined"
    ? null
    : (navigator as LeanMapNavigator),
): LeanMapHints {
  if (!navigatorLike) {
    return {};
  }
  return {
    deviceMemory: navigatorLike.deviceMemory,
    saveData: navigatorLike.connection?.saveData === true ? true : undefined,
  };
}

/** Constrained-device map knobs without flipping full low-power GPS/timers. */
export function preferLeanMapRuntime(hints: LeanMapHints = readLeanMapHints()): boolean {
  if (hints.saveData === true) {
    return true;
  }
  const memory = hints.deviceMemory;
  return typeof memory === "number" && Number.isFinite(memory) && memory > 0 && memory <= 4;
}

/**
 * Explicit MapLibre constructor knobs so low-power / lean toggles always apply
 * known values (constructor options are not live-updated by react-map-gl).
 */
export function mapLibreRuntimeOptions(
  lowPowerMode: boolean,
  leanMap = false,
): MapLibreRuntimeOptions {
  return lowPowerMode || leanMap ? LEAN_MAP_RUNTIME : NORMAL_MAP_RUNTIME;
}
