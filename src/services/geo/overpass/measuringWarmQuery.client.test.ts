import { describe, expect, it } from "vitest";
import { measuringLocationOverpassSelectors } from "@/domain/questions/measuringQuestions";
import golden from "./measuringWarmQuery.golden.json";
import { buildTaggedBboxOverpassQuery, formatOverpassBbox } from "./queryHelpers";

const WARM_CATEGORIES = ["park", "museum", "hospital"] as const;

describe("measuring warm query golden", () => {
  it("matches client tagged bbox QL for park, museum, and hospital", () => {
    const bbox = formatOverpassBbox(golden.bbox);

    for (const category of WARM_CATEGORIES) {
      expect(
        buildTaggedBboxOverpassQuery(bbox, measuringLocationOverpassSelectors(category)).trim(),
        category,
      ).toBe(golden[category]);
    }
  });
});
