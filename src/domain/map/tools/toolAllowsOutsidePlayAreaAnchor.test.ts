import { describe, expect, it } from "vitest";
import type { MapTool } from "./mapToolTypes";
import { toolAllowsOutsidePlayAreaAnchor } from "./toolAllowsOutsidePlayAreaAnchor";

const POLICY = {
  zone: true,
  matching: true,
  measuring: true,
  tentacle: true,
  none: false,
  radar: false,
  thermometer: false,
  pin: false,
  draw: false,
  photo: false,
} satisfies Record<MapTool, boolean>;

describe("toolAllowsOutsidePlayAreaAnchor", () => {
  it("allows outside anchors for zone, matching, measuring, and tentacle", () => {
    for (const [tool, allowed] of Object.entries(POLICY) as [MapTool, boolean][]) {
      if (!allowed) {
        continue;
      }
      expect(toolAllowsOutsidePlayAreaAnchor(tool)).toBe(true);
    }
  });

  it("refuses outside anchors for every other map tool", () => {
    for (const [tool, allowed] of Object.entries(POLICY) as [MapTool, boolean][]) {
      if (allowed) {
        continue;
      }
      expect(toolAllowsOutsidePlayAreaAnchor(tool)).toBe(false);
    }
  });
});
