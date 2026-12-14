import { describe, expect, it } from "vitest";
import type { GameArea } from "../annotations";
import { isSeekerAnchorOutsidePlayArea } from "./isSeekerAnchorOutsidePlayArea";

const sampleGameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-0.2, 51.4],
      [-0.1, 51.4],
      [-0.1, 51.5],
      [-0.2, 51.5],
      [-0.2, 51.4],
    ],
  ],
};

describe("isSeekerAnchorOutsidePlayArea", () => {
  it("is false when there is no seeker point", () => {
    expect(isSeekerAnchorOutsidePlayArea(null, sampleGameArea)).toBe(false);
  });

  it("is false when the seeker point is inside the play area", () => {
    expect(isSeekerAnchorOutsidePlayArea([51.45, -0.15], sampleGameArea)).toBe(false);
  });

  it("is true when the seeker point is outside the play area", () => {
    expect(isSeekerAnchorOutsidePlayArea([51.2, -0.5], sampleGameArea)).toBe(true);
  });
});
