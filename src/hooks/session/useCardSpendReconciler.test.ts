import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingQuestionRecord } from "../../domain/session/activity/sessionChat";
import { CARD_SPEND_ATTEMPT_BUDGET, useCardSpendReconciler } from "./useCardSpendReconciler";

const updatePendingQuestion = vi.hoisted(() =>
  vi.fn(async (_sessionId?: string, _id?: string, _patch?: { cardSpend?: string }) => undefined),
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
    status: "cancelled",
    placement: { geometryJson: "{}", metadata: {} },
    replyOptions: [],
    promptText: "Q",
    cardSpend: "owed",
    cardSpendKind: "veto",
    ...overrides,
  };
}

describe("useCardSpendReconciler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderReconciler(
    questions: PendingQuestionRecord[],
    options?: {
      enabled?: boolean;
      economyRevision?: number;
      sessionId?: string | null;
      spendQuestionCard?: ReturnType<typeof vi.fn>;
      readSpendBlockReason?: ReturnType<typeof vi.fn>;
      onExhausted?: ReturnType<typeof vi.fn>;
    },
  ) {
    const spendQuestionCard = options?.spendQuestionCard ?? vi.fn(async () => "spent" as const);
    const readSpendBlockReason = options?.readSpendBlockReason ?? vi.fn(() => "hard" as const);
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
        useCardSpendReconciler({
          sessionId,
          enabled,
          pendingQuestions,
          economyRevision,
          spendQuestionCard,
          readSpendBlockReason,
          onExhausted,
        } as Parameters<typeof useCardSpendReconciler>[0]),
      {
        initialProps: {
          pendingQuestions: questions,
          economyRevision: options?.economyRevision ?? 0,
          enabled: options?.enabled ?? true,
          sessionId: options?.sessionId ?? "session-1",
        },
      },
    );
    return { ...hook, spendQuestionCard, readSpendBlockReason, onExhausted };
  }

  it("spends an owed cancel then flips the marker to granted", async () => {
    const { spendQuestionCard } = renderReconciler([owedQuestion()]);

    await waitFor(() => expect(updatePendingQuestion).toHaveBeenCalledTimes(1));
    expect(spendQuestionCard).toHaveBeenCalledWith("veto", "pq-1");
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
      cardSpend: "granted",
    });
  });

  it("flips granted when the card is already absent", async () => {
    const spendQuestionCard = vi.fn(async () => "absent" as const);
    renderReconciler([owedQuestion()], { spendQuestionCard });

    await waitFor(() =>
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
        cardSpend: "granted",
      }),
    );
  });

  it("does not spend while the cancel write is still pending locally", async () => {
    const { spendQuestionCard, rerender } = renderReconciler([owedQuestion({ pendingSync: true })]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(spendQuestionCard).not.toHaveBeenCalled();

    rerender({
      pendingQuestions: [owedQuestion({ pendingSync: false })],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-1",
    });
    await waitFor(() => expect(spendQuestionCard).toHaveBeenCalledTimes(1));
  });

  it("exhausts immediately when cardSpendKind is missing", async () => {
    const onExhausted = vi.fn();
    const spendQuestionCard = vi.fn(async () => "spent" as const);
    renderReconciler([owedQuestion({ cardSpendKind: undefined })], {
      spendQuestionCard,
      onExhausted,
    });
    await waitFor(() => expect(onExhausted).toHaveBeenCalledWith("pq-1"));
    expect(spendQuestionCard).not.toHaveBeenCalled();
    expect(updatePendingQuestion).not.toHaveBeenCalled();
  });

  it("does not spend a granted or skipped marker", async () => {
    const granted = renderReconciler([owedQuestion({ cardSpend: "granted" })]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(granted.spendQuestionCard).not.toHaveBeenCalled();

    const skipped = renderReconciler([owedQuestion({ cardSpend: "skipped" })]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(skipped.spendQuestionCard).not.toHaveBeenCalled();
  });

  it("keeps owed and counts a hard block, then surfaces one error at the budget", async () => {
    const spendQuestionCard = vi.fn(async () => "blocked" as const);
    const onExhausted = vi.fn();
    const { spendQuestionCard: spend } = renderReconciler([owedQuestion()], {
      spendQuestionCard,
      readSpendBlockReason: vi.fn(() => "hard" as const),
      onExhausted,
    });

    await waitFor(() => expect(onExhausted).toHaveBeenCalledTimes(1));
    expect(spend).toHaveBeenCalledTimes(CARD_SPEND_ATTEMPT_BUDGET);
    expect(updatePendingQuestion).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalled();
    expect(onExhausted).toHaveBeenCalledWith("pq-1");

    await act(async () => {
      await Promise.resolve();
    });
    expect(spend).toHaveBeenCalledTimes(CARD_SPEND_ATTEMPT_BUDGET);
  });

  it("does not burn budget when the block is a transient pending pick", async () => {
    const spendQuestionCard = vi
      .fn()
      .mockResolvedValueOnce("blocked")
      .mockResolvedValueOnce("spent");
    const onExhausted = vi.fn();
    const { rerender, spendQuestionCard: spend } = renderReconciler([owedQuestion()], {
      spendQuestionCard,
      readSpendBlockReason: vi.fn(() => "transient" as const),
      onExhausted,
    });

    await waitFor(() => expect(spend).toHaveBeenCalledTimes(1));
    expect(updatePendingQuestion).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
    expect(onExhausted).not.toHaveBeenCalled();

    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-1",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(spend).toHaveBeenCalledTimes(1);

    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 1,
      enabled: true,
      sessionId: "session-1",
    });
    await waitFor(() =>
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-1", {
        cardSpend: "granted",
      }),
    );
    expect(onExhausted).not.toHaveBeenCalled();
  });

  it("retries after economyRevision changes while a grant is still pending", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let grants = 0;
    updatePendingQuestion.mockImplementation(async () => {
      grants += 1;
      await gate;
      if (grants === 1) {
        throw new Error("grant rejected");
      }
    });
    const { rerender, spendQuestionCard } = renderReconciler([owedQuestion()]);

    await waitFor(() => expect(spendQuestionCard).toHaveBeenCalledTimes(1));
    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 1,
      enabled: true,
      sessionId: "session-1",
    });
    release();
    await waitFor(() => expect(updatePendingQuestion).toHaveBeenCalledTimes(2));
    expect(spendQuestionCard).toHaveBeenCalledTimes(2);
  });

  it("spends one card when granted fails, then grants on the idempotent retry", async () => {
    const removed = { count: 0 };
    const spent = new Set<string>();
    const spendQuestionCard = vi.fn(async (_kind: string, questionId: string) => {
      if (spent.has(questionId)) {
        return "absent" as const;
      }
      spent.add(questionId);
      removed.count += 1;
      return "spent" as const;
    });
    let grants = 0;
    updatePendingQuestion.mockImplementation(async (_sessionId, _id, patch) => {
      if (patch?.cardSpend === "granted") {
        grants += 1;
        if (grants === 1) {
          throw new Error("grant rejected");
        }
      }
    });
    renderReconciler([owedQuestion()], { spendQuestionCard });

    await waitFor(() => expect(grants).toBeGreaterThanOrEqual(2));
    expect(removed.count).toBe(1);
    expect(spendQuestionCard).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenCalled();
  });

  it("does not grant after the session changes mid-flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spendQuestionCard = vi.fn(async () => {
      await gate;
      return "spent" as const;
    });
    const { rerender } = renderReconciler([owedQuestion()], { spendQuestionCard });

    await waitFor(() => expect(spendQuestionCard).toHaveBeenCalledTimes(1));
    rerender({
      pendingQuestions: [],
      economyRevision: 0,
      enabled: true,
      sessionId: "session-2",
    });
    release();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(updatePendingQuestion).not.toHaveBeenCalled();
  });

  it("does not spend a second same-kind card when the drain re-enters for one question", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const spendQuestionCard = vi.fn(async () => {
      calls += 1;
      await gate;
      return "spent" as const;
    });
    const { rerender } = renderReconciler([owedQuestion()], { spendQuestionCard });

    await waitFor(() => expect(calls).toBe(1));
    rerender({
      pendingQuestions: [owedQuestion()],
      economyRevision: 1,
      enabled: true,
      sessionId: "session-1",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toBe(1);
    release();
    await waitFor(() => expect(updatePendingQuestion).toHaveBeenCalledTimes(1));
    expect(calls).toBe(1);
  });
});
