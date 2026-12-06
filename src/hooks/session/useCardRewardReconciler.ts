import { useEffect, useRef, useState } from "react";
import { captureException } from "@/services/core/analytics/clientErrors";
import { updatePendingQuestion } from "@/services/firestore/firestoreSessionExtras";
import type {
  PendingQuestionRecord,
  PendingQuestionToolType,
} from "../../domain/session/activity/sessionChat";

export const CARD_REWARD_ATTEMPT_BUDGET = 3;

type AnswerRewardResult = {
  mustDiscard: number;
  needsPick: boolean;
  granted: boolean;
} | null;

const REWARDABLE_STATUS = new Set(["answered", "resolved"]);

function isOwedReward(question: PendingQuestionRecord): boolean {
  return (
    question.cardReward === "owed" &&
    REWARDABLE_STATUS.has(question.status) &&
    question.pendingSync !== true
  );
}

async function revertCardRewardOwed(sessionId: string, questionId: string): Promise<void> {
  try {
    await updatePendingQuestion(sessionId, questionId, { cardReward: "owed" });
  } catch (revertError) {
    captureException(revertError, {
      firestore_op: "write:cardRewardRevert",
      pendingQuestionId: questionId,
    });
  }
}

export function useCardRewardReconciler(params: {
  sessionId: string | null;
  enabled: boolean;
  pendingQuestions: readonly PendingQuestionRecord[];
  economyRevision: unknown;
  applyAnswerReward: (
    toolType: PendingQuestionToolType,
    cardDraw?: number,
    cardKeep?: number,
  ) => Promise<AnswerRewardResult>;
  onGranted: (result: { questionId: string; needsPick: boolean }) => void;
  onExhausted: (questionId: string) => void;
}): void {
  const {
    sessionId,
    enabled,
    pendingQuestions,
    economyRevision,
    applyAnswerReward,
    onGranted,
    onExhausted,
  } = params;

  const applyRef = useRef(applyAnswerReward);
  const onGrantedRef = useRef(onGranted);
  const onExhaustedRef = useRef(onExhausted);

  const markedRef = useRef(new Set<string>());
  const exhaustedRef = useRef(new Set<string>());
  const waitingPickRef = useRef(new Set<string>());
  const attemptsRef = useRef(new Map<string, number>());
  const inFlightRef = useRef(new Set<string>());
  const sessionRef = useRef(sessionId);
  const economyRevisionRef = useRef(economyRevision);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    applyRef.current = applyAnswerReward;
    onGrantedRef.current = onGranted;
    onExhaustedRef.current = onExhausted;
  });

  useEffect(() => {
    if (sessionRef.current === sessionId) {
      return;
    }
    sessionRef.current = sessionId;
    markedRef.current.clear();
    exhaustedRef.current.clear();
    waitingPickRef.current.clear();
    attemptsRef.current.clear();
    // Do not clear inFlightRef: an in-flight claim must see the session change
    // after await and skip apply into the new session's economy.
  }, [sessionId]);

  useEffect(() => {
    if (economyRevisionRef.current === economyRevision) {
      return;
    }
    economyRevisionRef.current = economyRevision;
    waitingPickRef.current.clear();
    // Transient claim/apply failures may clear after the hand moves.
    exhaustedRef.current.clear();
  }, [economyRevision]);

  useEffect(() => {
    if (!enabled || !sessionId) {
      return;
    }

    const owed = pendingQuestions.filter(
      (question) =>
        isOwedReward(question) &&
        !markedRef.current.has(question.id) &&
        !exhaustedRef.current.has(question.id) &&
        !waitingPickRef.current.has(question.id),
    );
    if (owed.length === 0) {
      return;
    }

    const recordFailure = (questionId: string, error: unknown): boolean => {
      captureException(error, {
        firestore_op: "write:cardRewardGrant",
        pendingQuestionId: questionId,
      });
      const attempts = (attemptsRef.current.get(questionId) ?? 0) + 1;
      attemptsRef.current.set(questionId, attempts);
      if (attempts >= CARD_REWARD_ATTEMPT_BUDGET) {
        exhaustedRef.current.add(questionId);
        onExhaustedRef.current(questionId);
        return false;
      }
      return true;
    };

    void (async () => {
      let shouldRetry = false;
      for (const question of owed) {
        if (inFlightRef.current.has(question.id) || waitingPickRef.current.has(question.id)) {
          continue;
        }
        inFlightRef.current.add(question.id);
        const claimSessionId = sessionId;
        // Claim first so a reload cannot double-draw if apply succeeds and a
        // later marker write would have failed.
        try {
          await updatePendingQuestion(claimSessionId, question.id, { cardReward: "granted" });
        } catch (error) {
          inFlightRef.current.delete(question.id);
          if (recordFailure(question.id, error)) {
            shouldRetry = true;
          }
          continue;
        }

        if (sessionRef.current !== claimSessionId) {
          await revertCardRewardOwed(claimSessionId, question.id);
          inFlightRef.current.delete(question.id);
          continue;
        }

        let result: AnswerRewardResult;
        try {
          result = await applyRef.current(question.toolType, question.cardDraw, question.cardKeep);
        } catch (error) {
          await revertCardRewardOwed(claimSessionId, question.id);
          inFlightRef.current.delete(question.id);
          if (recordFailure(question.id, error)) {
            shouldRetry = true;
          }
          continue;
        }

        if (sessionRef.current !== claimSessionId) {
          await revertCardRewardOwed(claimSessionId, question.id);
          inFlightRef.current.delete(question.id);
          continue;
        }

        if (result?.granted === false) {
          waitingPickRef.current.add(question.id);
          await revertCardRewardOwed(claimSessionId, question.id);
          inFlightRef.current.delete(question.id);
          continue;
        }

        if (!result?.granted) {
          await revertCardRewardOwed(claimSessionId, question.id);
          inFlightRef.current.delete(question.id);
          if (recordFailure(question.id, new Error("card reward reconcile missed"))) {
            shouldRetry = true;
          }
          continue;
        }

        markedRef.current.add(question.id);
        onGrantedRef.current({
          questionId: question.id,
          needsPick: result.needsPick,
        });
        inFlightRef.current.delete(question.id);
      }

      if (shouldRetry) {
        queueMicrotask(() => {
          setRetryTick((tick) => tick + 1);
        });
      }
    })();
  }, [enabled, economyRevision, pendingQuestions, retryTick, sessionId]);
}
