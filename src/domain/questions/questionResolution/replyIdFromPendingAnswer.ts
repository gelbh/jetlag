import type { PendingQuestionRecord } from "../../session/activity/sessionChat";

export function replyIdFromPendingAnswer(pending: PendingQuestionRecord): string | null {
  const { answer } = pending;
  if (typeof answer === "string") {
    return answer;
  }
  if (answer != null) {
    return String(answer);
  }
  if (
    pending.status === "answered" &&
    pending.replyOptions.some((option) => option.id === "null")
  ) {
    return "null";
  }
  return null;
}
