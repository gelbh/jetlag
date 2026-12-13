import type { MapTool } from "./mapToolTypes";

export function toolAllowsOutsidePlayAreaAnchor(tool: MapTool): boolean {
  switch (tool) {
    case "zone":
    case "matching":
    case "measuring":
    case "tentacle":
      return true;
    case "none":
    case "radar":
    case "thermometer":
    case "pin":
    case "draw":
    case "photo":
      return false;
    default: {
      const _exhaustive: never = tool;
      return _exhaustive;
    }
  }
}
