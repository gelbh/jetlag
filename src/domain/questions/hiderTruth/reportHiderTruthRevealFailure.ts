import { captureException } from "@/services/core/analytics/clientErrors";

export const HIDER_TRUTH_REVEAL_FAILURE_MESSAGE =
  "Could not check your answer. Your reply was still sent.";

export function reportHiderTruthRevealFailure(
  error: unknown,
  setChatAnswerError: ((message: string) => void) | null,
): void {
  captureException(error, {
    hider_truth_reveal_failed: "true",
  });
  setChatAnswerError?.(HIDER_TRUTH_REVEAL_FAILURE_MESSAGE);
}
