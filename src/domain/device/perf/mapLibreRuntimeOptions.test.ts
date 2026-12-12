import { describe, expect, it } from "vitest";
import { mapLibreRuntimeOptions } from "./mapLibreRuntimeOptions";

describe("mapLibreRuntimeOptions", () => {
  it("cuts symbol fade and keeps dynamic tile cache when not low-power", () => {
    expect(mapLibreRuntimeOptions(false)).toEqual({
      fadeDuration: 0,
      maxTileCacheSize: null,
    });
  });

  it("cuts fade and tile cache in low-power", () => {
    expect(mapLibreRuntimeOptions(true)).toEqual({
      fadeDuration: 0,
      maxTileCacheSize: 50,
    });
  });
});
