import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingQuestionRecord } from "../../domain/session/activity/sessionChat";
import { CARD_REWARD_ATTEMPT_BUDGET, useCardRewardReconciler } from "./useCardRewardReconciler";

const updatePendingQuestion = vi.hoisted(() =>
  vi.fn(async (_sessionId?: string, _id?: string, _patch?: { cardReward?: string }) => undefined),
);
const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/services/firestore/firestoreSessionExtras", () => ({
  updatePendingQuestion,
}));

vi.mock("@/services/core/analytics/clientErrors", () => ({
  captureException,
}));

function owedQuestion(overrides: Partial<PendingQuestionRecord> = {}): PendingQuestionRecord {
  return {
    id: "pq-1",
    sessionId: "session-1",
    toolType: "radar",
    createdByUid: "seeker-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "answered",
    placement: { geometryJson: "{}", metadata: {} },
    replyOptions: [],
    promptText: "Q",
    answer: "yes",
    cardDraw: 2,
    cardKeep: 1,
    cardReward: "owed",
    ...overrides,
  };
}

function reward(granted: boolean, needsPick = false) {
  return { mustDiscard: 0, needsPick, granted };
}

describe("useCardRewardReconciler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderReconciler(
    questions: PendingQuestionRecord[],
    options?: {
      enabled?: boolean;
      economyRevision?: number;
      sessionId?: string | null;
      applyAnswerReward?: ReturnType<typeof vi.fn>;
      onGranted?: ReturnType<typeof vi.fn>;
      onExhausted?: ReturnType<typeof vi.fn>;
    },
  ) {
    const applyAnswerReward = options?.applyAnswerReward ?? vi.fn(async () => reward(true, false));
    const onGranted = options?.onGranted ?? vi.fn();
    const onExhausted = options?.onExhausted ?? vi.fn();
    const hook = renderHook(
      ({
        pendingQuestions,
        economyRevision,
        enabled,
        sessionId,
      }: {
        pendingQuestions: PendingQuestionRecord[];
        economyRevision: number;
        enabled: boolean;
        sessionId: string | null;
      }) =>
        useCardRewardReconciler({
          sessionId,
          enabled,
          pendingQuestions,
          economyRevision,
          applyAnswerReward,
          onGranted,
          onExhausted,
        } as Parameters<typeof useCardRewardReconciler>[0]),
      {
        initialProps: {
          pendingQuestions: questions,
          economyRevision: options?.economyRevision ?? 0,
          enabled: options?.enabled ?? true,
          sessionId: options?.sessionId ?? "session-1",
        },
      },
    );
    return { ...hook, applyAnswerReward, onGranted, onExhausted };
  }

  it("grants an owed question once, then ignores a later granted marker", async () => {
    const order: string[] = [];
    const applyAnswerReward = vi.fn(async () => {
      order.push("apply");
      return reward(true, false);
    });
    updatePendingQuestion.mockImplementation(async () => {
      order.push("grant");
    });
    const {
      rerender,
      onGranted,
      applyAnswerReward: apply,
    } = renderReconciler([owedQuestion()], {
      applyAnswerReward,
    });

    await waitFor(() => expect(updatePendingQuestion).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["grant", "apply"]);
    expect(apply).toHaveBeenCalledWith("radar", 2, 1);
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardReward: "granted",
    });
    expect(onGranted).toHaveBeenCalledWith({ questionId: "pq-1", needsPick: false });

    rerender({
      pendingQuestions: [owedQuestion({ cardReward: "granted" })],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-1",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("does not apply the reward twice while the marker is still owed", async () => {
    const { rerender, applyAnswerReward } = renderReconciler([owedQuestion()]);

    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(1));
    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 1,
      enabled: true,
      sessionId: "session-1",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(applyAnswerReward).toHaveBeenCalledTimes(1);
  });

  it("waits until the answer write is server-acked", async () => {
    const { rerender, applyAnswerReward } = renderReconciler([owedQuestion({ pendingSync: true })]);

    await act(async () => {
      await Promise.resolve();
    });
    expect(applyAnswerReward).not.toHaveBeenCalled();

    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-1",
    });
    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(1));
  });

  it("does not grant skipped markers or run while economy is off", async () => {
    const skipped = renderReconciler([owedQuestion({ cardReward: "skipped" })]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(skipped.applyAnswerReward).not.toHaveBeenCalled();

    const disabled = renderReconciler([owedQuestion()], { enabled: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(disabled.applyAnswerReward).not.toHaveBeenCalled();
  });

  it("claims then reverts to owed when a pick already blocks the reward", async () => {
    const applyAnswerReward = vi
      .fn()
      .mockResolvedValueOnce(reward(false, true))
      .mockResolvedValueOnce(reward(true, false));
    const { rerender, onExhausted } = renderReconciler([owedQuestion()], { applyAnswerReward });

    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(1));
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardReward: "granted",
    });
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardReward: "owed",
    });
    expect(onExhausted).not.toHaveBeenCalled();

    // Snapshot churn after revert must not re-claim until the hand moves.
    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-1",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(applyAnswerReward).toHaveBeenCalledTimes(1);

    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 1,
      enabled: true,
      sessionId: "session-1",
    });
    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(2));
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardReward: "granted",
    });
  });

  it("surfaces one error after the attempt budget and does not grant again", async () => {
    const applyAnswerReward = vi.fn(async () => {
      throw new Error("economy write failed");
    });
    const onExhausted = vi.fn();
    const { applyAnswerReward: apply } = renderReconciler([owedQuestion()], {
      applyAnswerReward,
      onExhausted,
    });

    await waitFor(() => expect(onExhausted).toHaveBeenCalledTimes(1));
    expect(apply).toHaveBeenCalledTimes(CARD_REWARD_ATTEMPT_BUDGET);
    expect(onExhausted).toHaveBeenCalledWith("pq-1");
    expect(captureException).toHaveBeenCalled();
    expect(updatePendingQuestion).toHaveBeenCalled();

    await act(async () => {
      await Promise.resolve();
    });
    expect(apply).toHaveBeenCalledTimes(CARD_REWARD_ATTEMPT_BUDGET);
  });

  it("claims the marker before applying so a failed grant write cannot double-draw", async () => {
    const order: string[] = [];
    const applyAnswerReward = vi.fn(async () => {
      order.push("apply");
      return reward(true, false);
    });
    updatePendingQuestion.mockImplementation(async () => {
      order.push("grant");
    });
    renderReconciler([owedQuestion()], { applyAnswerReward });
    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(1));
    expect(order[0]).toBe("grant");
    expect(order[1]).toBe("apply");
  });

  it("still grants an owed marker after the question is already resolved", async () => {
    const { applyAnswerReward } = renderReconciler([owedQuestion({ status: "resolved" })]);
    await waitFor(() => expect(applyAnswerReward).toHaveBeenCalledTimes(1));
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardReward: "granted",
    });
  });

  it("reports needsPick so the hand sheet stays closed for an interactive draw", async () => {
    const applyAnswerReward = vi.fn(async () => reward(true, true));
    const { onGranted } = renderReconciler([owedQuestion()], { applyAnswerReward });
    await waitFor(() =>
      expect(onGranted).toHaveBeenCalledWith({
        questionId: "pq-1",
        needsPick: true,
      }),
    );
  });

  it("reverts the claim and skips apply when the session changes mid-claim", async () => {
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => {
      releaseClaim = resolve;
    });
    updatePendingQuestion.mockImplementation(async (_sessionId, _id, patch) => {
      if (patch?.cardReward === "granted") {
        await claimGate;
      }
    });
    const applyAnswerReward = vi.fn(async () => reward(true, false));
    const { rerender, onGranted } = renderReconciler([owedQuestion()], { applyAnswerReward });

    await waitFor(() => expect(updatePendingQuestion).toHaveBeenCalledTimes(1));

    rerender({
      pendingQuestions: [owedQuestion({ sessionId: "session-2" })],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-2",
    });
    releaseClaim();

    await waitFor(() =>
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
        cardReward: "owed",
      }),
    );
    expect(applyAnswerReward).not.toHaveBeenCalled();
    expect(onGranted).not.toHaveBeenCalled();
  });
});
