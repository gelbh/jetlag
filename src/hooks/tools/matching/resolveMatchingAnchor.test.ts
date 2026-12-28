import { describe, expect, it } from "vitest";
import { buildResolveMatchingAnchorResult } from "./resolveMatchingAnchor";

describe("buildResolveMatchingAnchorResult prefer in-play-area", () => {
  const seekerPoint: [number, number] = [51.45, -0.16];

  it("picks farther in-play-area feature over closer outside feature", () => {
    const result = buildResolveMatchingAnchorResult(seekerPoint, "zoo", [
      {
        id: "outside-close",
        name: "Outside Zoo",
        point: [51.4501, -0.1601],
        inPlayArea: false,
      },
      {
        id: "inside-far",
        name: "Inside Zoo",
        point: [51.451, -0.162],
        inPlayArea: true,
      },
    ]);

    expect(result.nearestFeatureId).toBe("inside-far");
    expect(result.nearestFeatureName).toBe("Inside Zoo");
    expect(result.nearestOutsidePlayArea).toBe(false);
    expect(result.nullAnswer).toBe(false);
    expect(result.error).toBeNull();
  });

  it("returns null-answer path when only outside features exist", () => {
    const result = buildResolveMatchingAnchorResult(seekerPoint, "zoo", [
      {
        id: "outside-a",
        name: "Outside A",
        point: [51.4501, -0.1601],
        inPlayArea: false,
      },
      {
        id: "outside-b",
        name: "Outside B",
        point: [51.452, -0.165],
        inPlayArea: false,
      },
    ]);

    expect(result.nearestFeatureId).toBeNull();
    expect(result.nearestFeatureName).toBeNull();
    expect(result.nearestFeaturePoint).toBeNull();
    expect(result.distanceMeters).toBeNull();
    expect(result.nearestOutsidePlayArea).toBe(false);
    expect(result.nullAnswer).toBe(true);
    expect(result.error).toBeNull();
    expect(result.featureCount).toBe(2);
    expect(result.inPlayAreaFeatureCount).toBe(0);
  });

  it("keeps catalogs with no inPlayArea flags eligible (legacy cache)", () => {
    const result = buildResolveMatchingAnchorResult(seekerPoint, "zoo", [
      {
        id: "missing-flag",
        name: "Legacy Zoo",
        point: [51.4501, -0.1601],
      },
    ]);

    expect(result.nearestFeatureId).toBe("missing-flag");
    expect(result.nullAnswer).toBe(false);
    expect(result.error).toBeNull();
  });

  it("treats missing inPlayArea as ineligible when sibling features carry the flag", () => {
    const result = buildResolveMatchingAnchorResult(seekerPoint, "zoo", [
      {
        id: "missing-flag",
        name: "Closer Legacy",
        point: [51.4501, -0.1601],
      },
      {
        id: "inside-far",
        name: "Inside Zoo",
        point: [51.451, -0.162],
        inPlayArea: true,
      },
    ]);

    expect(result.nearestFeatureId).toBe("inside-far");
    expect(result.nullAnswer).toBe(false);
    expect(result.error).toBeNull();
  });
});
