import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HIDER_TRUTH_REVEAL_FAILURE_MESSAGE,
  reportHiderTruthRevealFailure,
} from "./reportHiderTruthRevealFailure";

const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/services/core/analytics/clientErrors", () => ({
  captureException,
}));

describe("reportHiderTruthRevealFailure", () => {
  beforeEach(() => {
    captureException.mockReset();
  });

  it("captures the error and surfaces one soft chat message", () => {
    const setChatAnswerError = vi.fn();
    const error = new Error("truth boom");

    reportHiderTruthRevealFailure(error, setChatAnswerError);

    expect(captureException).toHaveBeenCalledWith(error, {
      hider_truth_reveal_failed: "true",
    });
    expect(setChatAnswerError).toHaveBeenCalledTimes(1);
    expect(setChatAnswerError).toHaveBeenCalledWith(HIDER_TRUTH_REVEAL_FAILURE_MESSAGE);
  });

  it("captures without overwriting chat when setter is null", () => {
    const error = new Error("truth after save fail");
    reportHiderTruthRevealFailure(error, null);
    expect(captureException).toHaveBeenCalledWith(error, {
      hider_truth_reveal_failed: "true",
    });
  });
});
