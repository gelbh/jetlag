import { describe, expect, it } from "vitest";
import type { PendingQuestionRecord } from "../../session/activity/sessionChat";
import { replyIdFromPendingAnswer } from "./replyIdFromPendingAnswer";

function pending(overrides: Partial<PendingQuestionRecord> = {}): PendingQuestionRecord {
  return {
    id: "pq-1",
    sessionId: "session-1",
    toolType: "matching",
    createdByUid: "seeker",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "answered",
    placement: {
      geometryJson: "{}",
      metadata: {},
    },
    replyOptions: [
      { id: "yes", label: "Yes" },
      { id: "no", label: "No" },
      { id: "null", label: "Null (not in play area)" },
    ],
    promptText: "Matching?",
    ...overrides,
  };
}

describe("replyIdFromPendingAnswer", () => {
  it("maps a stored Null click (JS null) to the null reply id when offered", () => {
    expect(replyIdFromPendingAnswer(pending({ answer: null }))).toBe("null");
  });

  it("keeps unanswered pending questions without a reply id", () => {
    expect(replyIdFromPendingAnswer(pending({ status: "pending", answer: undefined }))).toBeNull();
  });

  it("passes through string reply ids", () => {
    expect(replyIdFromPendingAnswer(pending({ answer: "yes" }))).toBe("yes");
    expect(replyIdFromPendingAnswer(pending({ answer: "null" }))).toBe("null");
  });
});
