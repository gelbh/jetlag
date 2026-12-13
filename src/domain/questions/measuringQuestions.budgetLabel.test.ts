import { describe, expect, it } from "vitest";
import {
  measuringBudgetedMultiPlaceTargetLabel,
  measuringMultiPlaceTargetLabel,
} from "./measuringQuestions";

describe("measuringBudgetedMultiPlaceTargetLabel", () => {
  it("names a subsampled rail station set as N of M", () => {
    expect(measuringBudgetedMultiPlaceTargetLabel(400, 5293, "rail_station")).toBe(
      "using 400 of 5293 rail stations",
    );
  });

  it("keeps the ordinary label when every place is used", () => {
    expect(measuringBudgetedMultiPlaceTargetLabel(3, 3, "zoo")).toBe(
      measuringMultiPlaceTargetLabel(3, "zoo"),
    );
    expect(measuringBudgetedMultiPlaceTargetLabel(1, 1, "zoo")).toBe("1 zoo");
  });
});
