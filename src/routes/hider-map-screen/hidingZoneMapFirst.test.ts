import { describe, expect, it } from "vitest";
import { isHidingZoneMapFirstEligible } from "./hidingZoneMapFirst";

describe("isHidingZoneMapFirstEligible", () => {
  it.each([
    { name: "method-only sheet", sheetBlocksWizard: false, moveMode: false, methodChosen: false },
    {
      name: "move mode before a method",
      sheetBlocksWizard: false,
      moveMode: true,
      methodChosen: false,
    },
    {
      name: "blocking chat/settings sheet",
      sheetBlocksWizard: true,
      moveMode: false,
      methodChosen: true,
    },
  ])("is false on $name", ({ sheetBlocksWizard, moveMode, methodChosen }) => {
    expect(
      isHidingZoneMapFirstEligible({ wizardOpen: true, sheetBlocksWizard, moveMode, methodChosen }),
    ).toBe(false);
  });

  it.each([false, true])("is true after a method is chosen (moveMode=%s)", (moveMode) => {
    expect(
      isHidingZoneMapFirstEligible({
        wizardOpen: true,
        sheetBlocksWizard: false,
        moveMode,
        methodChosen: true,
      }),
    ).toBe(true);
  });
});
