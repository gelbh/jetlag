import { describe, expect, it } from "vitest";
import {
  mapLibreRuntimeOptions,
  preferLeanMapRuntime,
  readLeanMapHints,
} from "./mapLibreRuntimeOptions";

describe("mapLibreRuntimeOptions", () => {
  it("cuts symbol fade and keeps dynamic tile cache when not low-power or lean", () => {
    expect(mapLibreRuntimeOptions(false)).toEqual({
      fadeDuration: 0,
      maxTileCacheSize: null,
    });
  });

  it("caps tile cache in low-power", () => {
    expect(mapLibreRuntimeOptions(true)).toEqual({
      fadeDuration: 0,
      maxTileCacheSize: 50,
    });
  });

  it("caps tile cache when lean without low-power", () => {
    expect(mapLibreRuntimeOptions(false, true)).toEqual({
      fadeDuration: 0,
      maxTileCacheSize: 50,
    });
  });
});

describe("preferLeanMapRuntime", () => {
  it("is false with empty hints", () => {
    expect(preferLeanMapRuntime({})).toBe(false);
  });

  it("is true when saveData is set", () => {
    expect(preferLeanMapRuntime({ saveData: true })).toBe(true);
  });

  it("is true when deviceMemory is at most 4", () => {
    expect(preferLeanMapRuntime({ deviceMemory: 4 })).toBe(true);
    expect(preferLeanMapRuntime({ deviceMemory: 2 })).toBe(true);
  });

  it("is false when deviceMemory is above 4", () => {
    expect(preferLeanMapRuntime({ deviceMemory: 8 })).toBe(false);
  });

  it("ignores non-positive deviceMemory", () => {
    expect(preferLeanMapRuntime({ deviceMemory: 0 })).toBe(false);
  });
});

describe("readLeanMapHints", () => {
  it("reads deviceMemory and saveData from a navigator-like object", () => {
    expect(
      readLeanMapHints({
        deviceMemory: 4,
        connection: { saveData: true },
      }),
    ).toEqual({ deviceMemory: 4, saveData: true });
  });

  it("returns empty hints when navigator is missing", () => {
    expect(readLeanMapHints(null)).toEqual({});
  });
});
