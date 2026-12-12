import { describe, expect, it } from "vitest";
import { playerLocationPublishEligible } from "./playerLocationPublishEligible";

describe("playerLocationPublishEligible", () => {
  it("is false when uid is missing from memberUids", () => {
    expect(
      playerLocationPublishEligible({
        memberUids: ["other"],
        memberRoles: { "user-1": "hider" },
        uid: "user-1",
        role: "hider",
      }),
    ).toBe(false);
  });

  it("is false for hider when roles are legacy or not hider", () => {
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: undefined,
        uid: "user-1",
        role: "hider",
      }),
    ).toBe(false);
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: { "user-1": "seeker" },
        uid: "user-1",
        role: "hider",
      }),
    ).toBe(false);
  });

  it("is true for hider only when member and role match", () => {
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: { "user-1": "hider" },
        uid: "user-1",
        role: "hider",
      }),
    ).toBe(true);
  });

  it("allows seeker when legacy roles or seeker role", () => {
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: undefined,
        uid: "user-1",
        role: "seeker",
      }),
    ).toBe(true);
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: { "user-1": "seeker" },
        uid: "user-1",
        role: "seeker",
      }),
    ).toBe(true);
    expect(
      playerLocationPublishEligible({
        memberUids: ["user-1"],
        memberRoles: { "user-1": "hider" },
        uid: "user-1",
        role: "seeker",
      }),
    ).toBe(false);
  });
});
