import { useCallback, useEffect, useRef, useState } from "react";
import { ANALYTICS_EVENTS, track } from "@/services/core/analytics/analytics";
import { commitWrite } from "@/services/firestore/commitWrite";
import {
  advanceUntilInteractivePick,
  appendSpentQuestionId,
  type BoardEconomyState,
  beginSequentialRewardPick,
  continueSequentialRewardPick,
  discardFromHand,
  enforceHandLimit,
  heldQuestionPowerUps,
  markCurseCleared,
  playCurse,
  playDiscardDrawPowerUp,
  playExpandHand,
  playMoveCard,
  playQuestionPowerUp,
  type QuestionPowerUpId,
  rewardCyclesFromPendingCost,
} from "../../../domain/boardEconomy";
import type { PendingQuestionToolType } from "../../../domain/session/activity/sessionChat";
import {
  ensureBoardEconomyState,
  subscribeBoardEconomyState,
  writeBoardEconomyState,
} from "../../../services/firestore/boardEconomy";
import { useSessionStore } from "../../../state/sessionStore";

export function useBoardEconomy(params: {
  sessionId: string | null;
  enabled: boolean;
  seed: string | null;
}) {
  const { sessionId, enabled, seed } = params;
  const roundNumber = useSessionStore((state) => state.session?.roundNumber ?? 0);
  const roundSeed = seed ? `${seed}:${roundNumber}` : null;
  const [state, setState] = useState<BoardEconomyState | null>(null);
  const [ready, setReady] = useState(false);
  const stateRef = useRef<BoardEconomyState | null>(null);
  const spendBlockReasonRef = useRef<"transient" | "hard" | null>(null);

  useEffect(() => {
    stateRef.current = null;
    // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- drop prior session/round cache before subscribe
    setState(null);
    // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- ready tracks the same scope clear
    setReady(false);
    if (!enabled || !sessionId || !roundSeed) {
      return;
    }
    let unsub: (() => void) | undefined;
    let cancelled = false;
    const scopeSessionId = sessionId;
    const scopeRoundSeed = roundSeed;
    void (async () => {
      try {
        await ensureBoardEconomyState(scopeSessionId, scopeRoundSeed);
        if (cancelled) {
          return;
        }
        unsub = subscribeBoardEconomyState(
          scopeSessionId,
          (next) => {
            if (cancelled) {
              return;
            }
            stateRef.current = next;
            setState(next);
            setReady(true);
          },
          () => {
            if (!cancelled) {
              setReady(false);
            }
          },
        );
      } catch {
        if (!cancelled) {
          setReady(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [enabled, sessionId, roundSeed]);

  // Fire-and-track: the subscription sees the local write immediately; card
  // actions must not wait on server ack (they would hang offline).
  const persist = useCallback(
    (next: BoardEconomyState) => {
      if (!sessionId || !enabled) {
        return;
      }
      stateRef.current = next;
      setState(next);
      commitWrite("economy.update", () => writeBoardEconomyState(sessionId, next));
    },
    [enabled, sessionId],
  );

  const persistPlay = useCallback(
    (current: BoardEconomyState, next: BoardEconomyState, playedInstanceId: string) => {
      const played = current.hand.find((card) => card.instanceId === playedInstanceId);
      if (next === current || !played || played.def.kind === "timeBonus") {
        return;
      }
      persist(next);
      track(ANALYTICS_EVENTS.hider_card_played, {
        card: played.def.kind === "powerUp" ? played.def.id : played.def.kind,
      });
    },
    [persist],
  );

  const applyAnswerReward = useCallback(
    async (
      toolType: PendingQuestionToolType,
      cardDraw?: number,
      cardKeep?: number,
    ): Promise<{ mustDiscard: number; needsPick: boolean; granted: boolean } | null> => {
      if (!enabled || !sessionId || !roundSeed) {
        return null;
      }
      const current = await ensureBoardEconomyState(sessionId, roundSeed);
      if (current.pendingPick) {
        return {
          mustDiscard: enforceHandLimit(current.hand, current.handLimit).mustDiscard,
          needsPick: true,
          granted: false,
        };
      }
      const cycles = rewardCyclesFromPendingCost(toolType, cardDraw, cardKeep);
      if (!cycles) {
        return null;
      }
      const started = beginSequentialRewardPick(current, cycles);
      const advanced = advanceUntilInteractivePick(started);
      persist(advanced);
      return {
        mustDiscard: enforceHandLimit(advanced.hand, advanced.handLimit).mustDiscard,
        needsPick: advanced.pendingPick !== null,
        granted: true,
      };
    },
    [enabled, persist, roundSeed, sessionId],
  );

  const spendQuestionCard = useCallback(
    async (
      kind: QuestionPowerUpId,
      questionId: string,
    ): Promise<"spent" | "absent" | "blocked"> => {
      if (!enabled || !sessionId || !roundSeed) {
        spendBlockReasonRef.current = "hard";
        return "blocked";
      }
      const current = stateRef.current;
      if (!ready || !current) {
        spendBlockReasonRef.current = "transient";
        return "blocked";
      }
      if (current.pendingPick) {
        spendBlockReasonRef.current = "transient";
        return "blocked";
      }
      const spentIds = current.spentQuestionIds ?? [];
      if (spentIds.includes(questionId)) {
        return "absent";
      }
      const card = current.hand.find(
        (entry) => entry.def.kind === "powerUp" && entry.def.id === kind,
      );
      if (!card) {
        return "absent";
      }
      const played = playQuestionPowerUp(current, kind);
      if (played === current) {
        return "absent";
      }
      const next = {
        ...played,
        spentQuestionIds: appendSpentQuestionId(spentIds, questionId),
      };
      persistPlay(current, next, card.instanceId);
      return "spent";
    },
    [enabled, persistPlay, ready, roundSeed, sessionId],
  );

  const readSpendBlockReason = useCallback((): "transient" | "hard" | null => {
    const reason = spendBlockReasonRef.current;
    spendBlockReasonRef.current = null;
    return reason;
  }, []);

  const confirmDrawPick = useCallback(
    async (keepInstanceIds: readonly string[]): Promise<boolean> => {
      if (!state?.pendingPick) {
        return false;
      }
      const advanced = advanceUntilInteractivePick(
        continueSequentialRewardPick(state, keepInstanceIds),
      );
      persist(advanced);
      return advanced.pendingPick !== null;
    },
    [persist, state],
  );

  const discardCards = useCallback(
    async (instanceIds: readonly string[]) => {
      if (!state || state.pendingPick) {
        return;
      }
      persist(discardFromHand(state, instanceIds));
    },
    [persist, state],
  );

  const runExpandHand = useCallback(
    async (instanceId: string, powerUpId: "expandHand1" | "expandHand2") => {
      if (!state || state.pendingPick) {
        return;
      }
      persistPlay(state, playExpandHand(state, instanceId, powerUpId), instanceId);
    },
    [persistPlay, state],
  );

  const runDiscardDraw = useCallback(
    async (powerUpInstanceId: string, discardInstanceIds: readonly string[], drawN: number) => {
      if (!state || state.pendingPick) {
        return;
      }
      persistPlay(
        state,
        playDiscardDrawPowerUp(state, powerUpInstanceId, discardInstanceIds, drawN),
        powerUpInstanceId,
      );
    },
    [persistPlay, state],
  );

  const runMove = useCallback(
    async (moveInstanceId: string) => {
      if (!state || state.pendingPick) {
        return;
      }
      persistPlay(state, playMoveCard(state, moveInstanceId), moveInstanceId);
    },
    [persistPlay, state],
  );

  const runPlayCurse = useCallback(
    async (curseInstanceId: string) => {
      if (!state || state.pendingPick) {
        return;
      }
      persistPlay(
        state,
        playCurse(state, curseInstanceId, new Date().toISOString()),
        curseInstanceId,
      );
    },
    [persistPlay, state],
  );

  const runClearCurse = useCallback(
    async (curseInstanceId: string) => {
      if (!state || state.pendingPick) {
        return;
      }
      persist(markCurseCleared(state, curseInstanceId, new Date().toISOString()));
    },
    [persist, state],
  );

  return {
    state,
    ready,
    pendingDraw: state?.pendingPick ?? null,
    mustDiscard: state ? enforceHandLimit(state.hand, state.handLimit).mustDiscard : 0,
    heldQuestionCards: state ? heldQuestionPowerUps(state.hand) : [],
    applyAnswerReward,
    spendQuestionCard,
    readSpendBlockReason,
    confirmDrawPick,
    discardCards,
    runExpandHand,
    runDiscardDraw,
    runMove,
    runPlayCurse,
    runClearCurse,
  };
}
