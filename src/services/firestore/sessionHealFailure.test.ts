import { FirebaseError } from "firebase/app";
import { describe, expect, it } from "vitest";
import { NeedsConnectionError } from "@/domain/device/network/needsConnectionError";
import {
  JOIN_UNREAD_MESSAGE,
  JOINED_SESSION_UNREAD_MESSAGE,
} from "@/domain/session/join/joinErrorCopy";
import { isFinalSessionHealFailure, markSessionHealFailure } from "./sessionHealFailure";

function marked(error: unknown): unknown {
  markSessionHealFailure(error);
  return error;
}

describe("sessionHealFailure", () => {
  it.each([
    {
      name: "a wrapped transient Firebase code",
      failure: new Error("unavailable", {
        cause: new FirebaseError("functions/unavailable", "unavailable"),
      }),
    },
    {
      name: "NeedsConnectionError",
      failure: new NeedsConnectionError(),
    },
    {
      name: "NeedsConnectionError on the cause",
      failure: new Error("join failed", { cause: new NeedsConnectionError() }),
    },
    {
      name: "JOIN_UNREAD_MESSAGE",
      failure: new Error(JOIN_UNREAD_MESSAGE),
    },
    {
      name: "a wrapped JOINED_SESSION_UNREAD_MESSAGE",
      failure: new Error("Couldn't join the session.", {
        cause: new Error(JOINED_SESSION_UNREAD_MESSAGE),
      }),
    },
    {
      name: "an outer Firebase code",
      failure: new FirebaseError("unavailable", "unavailable"),
    },
  ])("does not treat $name as final", ({ failure }) => {
    expect(isFinalSessionHealFailure(marked(failure))).toBe(false);
  });

  it("treats a marked plain heal error as final", () => {
    expect(isFinalSessionHealFailure(marked(new Error("heal failed")))).toBe(true);
  });

  it("does not treat an unmarked error as final", () => {
    expect(isFinalSessionHealFailure(new Error("heal failed"))).toBe(false);
  });
});
