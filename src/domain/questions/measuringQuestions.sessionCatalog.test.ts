import { describe, expect, it } from "vitest";
import { mergeRegionPackFlavorCategories } from "../regions/regionPackFlavorCategories";
import type { SessionRulesInput } from "../session/rules";
import {
  applyMeasuringFromKind,
  measuringCatalogOption,
  measuringUsesAllPlacesInArea,
} from "./measuringQuestions";

function dublinSession(): SessionRulesInput {
  return {
    gameSize: "medium",
    regionPackId: "dublin",
    customCategories: mergeRegionPackFlavorCategories([], "dublin"),
  };
}

describe("measuring session catalog resolve", () => {
  it("keeps Dublin flavor id instead of falling back to zoo", () => {
    const session = dublinSession();
    const kind = "custom:dublin-luas-stop" as const;

    expect(applyMeasuringFromKind(kind, session)).toEqual({
      subject: "location",
      locationCategory: kind,
    });
    expect(measuringCatalogOption(kind, session)?.id).toBe(kind);
    expect(measuringUsesAllPlacesInArea(kind, session)).toBe(true);
  });

  it("resolves custom_geo ids from session measure geometries", () => {
    const session: SessionRulesInput = {
      gameSize: "medium",
      customMeasureGeometries: [
        {
          id: "custom_geo:river-x",
          label: "River X",
          kind: "line",
          geometryJson: JSON.stringify({
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                [0, 0],
                [1, 1],
              ],
            },
          }),
        },
      ],
    };

    expect(applyMeasuringFromKind("custom_geo:river-x", session)).toEqual({
      subject: "location",
      locationCategory: "custom_geo:river-x",
    });
    expect(measuringUsesAllPlacesInArea("custom_geo:river-x", session)).toBe(false);
  });

  it("returns null for unknown ids instead of substituting zoo", () => {
    expect(applyMeasuringFromKind("custom:missing-flavor", dublinSession())).toBeNull();
    expect(measuringCatalogOption("custom:missing-flavor", dublinSession())).toBeUndefined();
  });

  it("still applies built-in categories without session customs", () => {
    expect(applyMeasuringFromKind("museum")).toEqual({
      subject: "location",
      locationCategory: "museum",
    });
  });
});
