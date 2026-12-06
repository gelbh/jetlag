import { useEffect, useRef, useState } from "react";
import { captureException } from "@/services/core/analytics/clientErrors";
import { updatePendingQuestion } from "@/services/firestore/firestoreSessionExtras";
import type { QuestionPowerUpId } from "../../domain/boardEconomy";
import type { PendingQuestionRecord } from "../../domain/session/activity/sessionChat";

export const CARD_SPEND_ATTEMPT_BUDGET = 3;

export type CardSpendResult = "spent" | "absent" | "blocked";
export type CardSpendBlockReason = "transient" | "hard";

function isOwedSpend(question: PendingQuestionRecord): boolean {
  return (
    question.cardSpend === "owed" &&
    question.status === "cancelled" &&
    question.pendingSync !== true
  );
}

export function useCardSpendReconciler(params: {
  sessionId: string | null;
  enabled: boolean;
  pendingQuestions: readonly PendingQuestionRecord[];
  economyRevision: unknown;
  spendQuestionCard: (kind: QuestionPowerUpId, questionId: string) => Promise<CardSpendResult>;
  readSpendBlockReason: () => CardSpendBlockReason | null;
  onExhausted: (questionId: string) => void;
}): void {
  const {
    sessionId,
    enabled,
    pendingQuestions,
    economyRevision,
    spendQuestionCard,
    readSpendBlockReason,
    onExhausted,
  } = params;

  const spendRef = useRef(spendQuestionCard);
  const readBlockRef = useRef(readSpendBlockReason);
  const onExhaustedRef = useRef(onExhausted);

  const markedRef = useRef(new Set<string>());
  const exhaustedRef = useRef(new Set<string>());
  const waitingRef = useRef(new Set<string>());
  const attemptsRef = useRef(new Map<string, number>());
  const inFlightRef = useRef(new Set<string>());
  const sessionRef = useRef(sessionId);
  const economyRevisionRef = useRef(economyRevision);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    spendRef.current = spendQuestionCard;
    readBlockRef.current = readSpendBlockReason;
    onExhaustedRef.current = onExhausted;
  });

  useEffect(() => {
    if (sessionRef.current === sessionId) {
      return;
    }
    sessionRef.current = sessionId;
    markedRef.current.clear();
    exhaustedRef.current.clear();
    waitingRef.current.clear();
    attemptsRef.current.clear();
    inFlightRef.current.clear();
  }, [sessionId]);

  useEffect(() => {
    if (economyRevisionRef.current === economyRevision) {
      return;
    }
    economyRevisionRef.current = economyRevision;
    waitingRef.current.clear();
    exhaustedRef.current.clear();
    attemptsRef.current.clear();
  }, [economyRevision]);

  useEffect(() => {
    if (!enabled || !sessionId) {
      return;
    }

    const owed = pendingQuestions.filter(
      (question) =>
        isOwedSpend(question) &&
        !markedRef.current.has(question.id) &&
        !exhaustedRef.current.has(question.id) &&
        !waitingRef.current.has(question.id),
    );
    if (owed.length === 0) {
      return;
    }

    const recordFailure = (questionId: string, error: unknown): boolean => {
      captureException(error, {
        firestore_op: "write:cardSpendGrant",
        pendingQuestionId: questionId,
      });
      const attempts = (attemptsRef.current.get(questionId) ?? 0) + 1;
      attemptsRef.current.set(questionId, attempts);
      if (attempts >= CARD_SPEND_ATTEMPT_BUDGET) {
        exhaustedRef.current.add(questionId);
        onExhaustedRef.current(questionId);
        return false;
      }
      return true;
    };

    let cancelled = false;
    void (async () => {
      let shouldRetry = false;
      for (const question of owed) {
        if (sessionRef.current !== sessionId) {
          break;
        }
        if (
          inFlightRef.current.has(question.id) ||
          waitingRef.current.has(question.id) ||
          markedRef.current.has(question.id) ||
          exhaustedRef.current.has(question.id)
        ) {
          continue;
        }
        const kind = question.cardSpendKind;
        if (kind !== "veto" && kind !== "randomize") {
          captureException(new Error("card spend kind missing"), {
            firestore_op: "write:cardSpendGrant",
            pendingQuestionId: question.id,
          });
          exhaustedRef.current.add(question.id);
          onExhaustedRef.current(question.id);
          continue;
        }

        inFlightRef.current.add(question.id);
        const claimSessionId = sessionId;
        let result: CardSpendResult;
        try {
          result = await spendRef.current(kind, question.id);
        } catch (error) {
          inFlightRef.current.delete(question.id);
          if (sessionRef.current !== claimSessionId) {
            break;
          }
          if (recordFailure(question.id, error)) {
            shouldRetry = true;
          }
          continue;
        }

        if (sessionRef.current !== claimSessionId) {
          inFlightRef.current.delete(question.id);
          break;
        }

        if (result === "blocked") {
          inFlightRef.current.delete(question.id);
          const reason = readBlockRef.current();
          if (reason === "transient") {
            waitingRef.current.add(question.id);
            continue;
          }
          if (recordFailure(question.id, new Error("card spend blocked"))) {
            shouldRetry = true;
          }
          continue;
        }

        try {
          await updatePendingQuestion(claimSessionId, question.id, { cardSpend: "granted" });
        } catch (error) {
          inFlightRef.current.delete(question.id);
          if (sessionRef.current !== claimSessionId) {
            break;
          }
          if (recordFailure(question.id, error)) {
            shouldRetry = true;
          }
          continue;
        }

        if (sessionRef.current !== claimSessionId) {
          inFlightRef.current.delete(question.id);
          break;
        }

        markedRef.current.add(question.id);
        inFlightRef.current.delete(question.id);
      }

      if (shouldRetry) {
        queueMicrotask(() => {
          if (!cancelled) {
            setRetryTick((tick) => tick + 1);
          }
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, economyRevision, pendingQuestions, retryTick, sessionId]);
}
