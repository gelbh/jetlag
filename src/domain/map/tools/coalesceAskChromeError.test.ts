import { describe, expect, it } from "vitest";
import { coalesceAskChromeError } from "./coalesceAskChromeError";

describe("coalesceAskChromeError", () => {
  it("prefers mapError over tool and gps errors", () => {
    expect(
      coalesceAskChromeError(
        "That point is outside the play area.",
        "Timed out while waiting for your location.",
        "GPS unavailable",
      ),
    ).toBe("That point is outside the play area.");
  });

  it("falls through to tool then gps when mapError is null", () => {
    expect(coalesceAskChromeError(null, "tool boom", "gps boom")).toBe("tool boom");
    expect(coalesceAskChromeError(null, null, "gps boom")).toBe("gps boom");
  });

  it("suppresses gps when the caller passes null for that slot", () => {
    expect(coalesceAskChromeError(null, null, null)).toBeNull();
    expect(coalesceAskChromeError(undefined, "tool", null)).toBe("tool");
  });

  it("keeps thermometer extras after mapError", () => {
    expect(coalesceAskChromeError(null, "panel", "session", "gps", "walk")).toBe("panel");
    expect(coalesceAskChromeError("map", "panel", "session")).toBe("map");
  });
});
