import type { Feature, LineString } from "geojson";
import { useCallback, useRef } from "react";
import { rewardCyclesFromPendingCost } from "@/domain/boardEconomy";
import type { LatLngTuple } from "@/domain/geometry/gameArea/geometry";
import { buildThermometerLineGeometry } from "@/domain/questions";
import { VETO_ANSWER, VETO_SELECTED_REPLY } from "@/domain/questions/questionPowerUps";
import {
  type CardSpendKind,
  type CardSpendStatus,
  createMessageId,
  createPendingQuestionId,
  type GameReplyOption,
  type PendingQuestionPlacement,
  type PendingQuestionToolType,
  type RandomizedTo,
} from "@/domain/session/activity/sessionChat";
import type { PlayerRole } from "@/domain/session/players/playerRole";
import { ANALYTICS_EVENTS } from "@/services/core/analytics/analyticsEvents";
import { trackLazy } from "@/services/core/analytics/lazyTelemetry";
import { serverNowIso } from "@/services/core/time/serverClock";
import { commitWrite } from "@/services/firestore/commitWrite";
import {
  buildGameSystemMessage,
  getPendingQuestionStatus,
  postGameSystemMessage,
  THERMOMETER_WALK_CANCEL_TEXT,
  type ThermometerWalkCancelReason,
  writeAskedQuestionBatch,
  writePendingQuestionUpdateBatch,
} from "@/services/firestore/firestoreSessionExtras";
import {
  emitPhotoAskedActivity,
  emitQuestionAskedActivity,
  emitQuestionCancelledActivity,
  emitThermometerWalkSeparatedActivity,
  emitThermometerWalkStartedActivity,
  isAnnotationQuestionTool,
} from "@/services/session/chrome/emitSessionActivity";

type QuestionCancelCard = "veto" | "randomize";

function cardSpendStamp(options: { card?: QuestionCancelCard; boardEconomyEnabled?: boolean }): {
  cardSpend?: CardSpendStatus;
  cardSpendKind?: CardSpendKind;
} {
  if (options.card !== "veto" && options.card !== "randomize") {
    return {};
  }
  if (!options.boardEconomyEnabled) {
    return { cardSpend: "skipped" };
  }
  return { cardSpend: "owed", cardSpendKind: options.card };
}

function cardRewardForAnswer(options?: {
  toolType?: PendingQuestionToolType;
  deadlineExpired?: boolean;
  boardEconomyEnabled?: boolean;
  cardDraw?: number;
  cardKeep?: number;
}): "owed" | "skipped" {
  if (!options?.boardEconomyEnabled || options.deadlineExpired || !options.toolType) {
    return "skipped";
  }
  const cycles = rewardCyclesFromPendingCost(options.toolType, options.cardDraw, options.cardKeep);
  return cycles && cycles.length > 0 ? "owed" : "skipped";
}

export interface SubmitPendingQuestionInput {
  sessionId: string;
  senderUid: string;
  senderRole: PlayerRole;
  toolType: PendingQuestionToolType;
  promptText: string;
  replyOptions: GameReplyOption[];
  placement: PendingQuestionPlacement;
  status?: "pending" | "walking";
  cardDraw?: number;
  cardKeep?: number;
  pendingQuestionId?: string;
}

/**
 * Question writes are fire-and-track (`commitWrite`): each lands in the local
 * Firestore cache at once and syncs when signal returns. Nothing here awaits a
 * server ack, so the UI never hangs in a dead zone; rejections surface via the
 * write ledger instead of throwing to the caller.
 */
export const SUBMIT_DOUBLE_TAP_COOLDOWN_MS = 750;

function commitQuestionCancel(options: {
  sessionId: string;
  pendingQuestionId: string;
  messageId: string;
  senderUid: string;
  senderRole: PlayerRole;
  notice: string;
  card?: QuestionCancelCard;
  randomizedTo?: RandomizedTo;
  boardEconomyEnabled?: boolean;
}): { acknowledged: Promise<void> } {
  const isVeto = options.card === "veto";
  const spend = cardSpendStamp(options);
  return commitWrite("question.cancel", () =>
    writePendingQuestionUpdateBatch(options.sessionId, {
      questionId: options.pendingQuestionId,
      questionPatch: isVeto
        ? { status: "cancelled", answer: VETO_ANSWER, ...spend }
        : {
            status: "cancelled",
            ...(options.randomizedTo ? { randomizedTo: options.randomizedTo } : {}),
            ...spend,
          },
      gameMessage: {
        id: options.messageId,
        patch: isVeto
          ? { status: "cancelled", selectedReply: VETO_SELECTED_REPLY }
          : { status: "cancelled" },
      },
      newMessage: buildGameSystemMessage(
        options.sessionId,
        options.senderUid,
        options.senderRole,
        options.notice,
        createMessageId(),
        serverNowIso(),
      ),
    }),
  );
}

export function usePendingQuestionActions() {
  const lastSubmitAtRef = useRef(Number.NEGATIVE_INFINITY);

  const submitPendingQuestion = useCallback(
    ({
      sessionId,
      senderUid,
      senderRole,
      toolType,
      promptText,
      replyOptions,
      placement,
      status = "pending",
      cardDraw,
      cardKeep,
      pendingQuestionId: requestedId,
    }: SubmitPendingQuestionInput): string | undefined => {
      // The body no longer spans network time, so an in-flight flag would clear
      // before a second tap lands; a short cooldown absorbs the double tap
      // until the optimistic pending question re-renders the tool as busy.
      const nowMs = Date.now();
      if (nowMs - lastSubmitAtRef.current < SUBMIT_DOUBLE_TAP_COOLDOWN_MS) {
        return undefined;
      }
      lastSubmitAtRef.current = nowMs;

      const pendingQuestionId = requestedId ?? createPendingQuestionId();
      const messageId = createMessageId();
      const createdAt = serverNowIso();
      const walking = status === "walking";

      commitWrite("question.ask", () =>
        writeAskedQuestionBatch(
          sessionId,
          {
            id: pendingQuestionId,
            sessionId,
            toolType,
            createdByUid: senderUid,
            createdAt,
            status,
            placement,
            replyOptions,
            promptText,
            cardDraw,
            cardKeep,
            ...(walking ? {} : { answerableAt: createdAt }),
          },
          walking
            ? buildGameSystemMessage(
                sessionId,
                senderUid,
                senderRole,
                promptText,
                messageId,
                createdAt,
              )
            : {
                id: messageId,
                sessionId,
                channel: "game",
                senderUid,
                senderRole,
                createdAt,
                kind: "question",
                pendingQuestionId,
                toolType,
                promptText,
                replyOptions,
                status: "pending",
              },
        ),
      );
      trackLazy(ANALYTICS_EVENTS.question_asked, { tool: toolType });

      if (walking) {
        emitThermometerWalkStartedActivity({
          sessionId,
          pendingQuestionId,
          promptText,
          createdByUid: senderUid,
        });
      } else if (toolType === "photo") {
        emitPhotoAskedActivity({
          sessionId,
          pendingQuestionId,
          promptText,
          createdByUid: senderUid,
        });
      } else if (isAnnotationQuestionTool(toolType)) {
        emitQuestionAskedActivity({
          sessionId,
          toolType,
          promptText,
          pendingQuestionId,
          createdByUid: senderUid,
        });
      }

      return pendingQuestionId;
    },
    [],
  );

  const completeThermometerWalk = useCallback(
    ({
      sessionId,
      pendingQuestionId,
      senderUid,
      senderRole,
      startPoint,
      endPoint,
      distanceMeters,
      promptText,
      replyOptions,
      cardDraw,
      cardKeep,
    }: {
      sessionId: string;
      pendingQuestionId: string;
      senderUid: string;
      senderRole: PlayerRole;
      startPoint: LatLngTuple;
      endPoint: LatLngTuple;
      distanceMeters: number;
      promptText: string;
      replyOptions: GameReplyOption[];
      cardDraw?: number;
      cardKeep?: number;
    }): void => {
      const geometry: Feature<LineString> = buildThermometerLineGeometry(startPoint, endPoint);
      const answerableAt = serverNowIso();

      commitWrite("question.ask", () =>
        writePendingQuestionUpdateBatch(sessionId, {
          questionId: pendingQuestionId,
          questionPatch: {
            status: "pending",
            placement: {
              geometryJson: JSON.stringify(geometry),
              metadata: {
                thermometerDistanceMeters: distanceMeters,
              },
            },
            promptText,
            replyOptions,
            answerableAt,
            cardDraw,
            cardKeep,
          },
          // The hider can only answer once this lands: anchor their window on arrival.
          stampReceivedAt: true,
          newMessage: {
            id: createMessageId(),
            sessionId,
            channel: "game",
            senderUid,
            senderRole,
            createdAt: answerableAt,
            kind: "question",
            pendingQuestionId,
            toolType: "thermometer",
            promptText,
            replyOptions,
            status: "pending",
          },
        }),
      );

      emitThermometerWalkSeparatedActivity({
        sessionId,
        pendingQuestionId,
        promptText,
        createdByUid: senderUid,
      });
    },
    [],
  );

  const answerPendingQuestion = useCallback(
    (
      sessionId: string,
      pendingQuestionId: string,
      messageId: string,
      answer: unknown,
      selectedReply: string,
      options?: {
        toolType?: PendingQuestionToolType;
        deadlineExpired?: boolean;
        senderUid?: string;
        senderRole?: PlayerRole;
        boardEconomyEnabled?: boolean;
        cardDraw?: number;
        cardKeep?: number;
      },
    ): { acknowledged: Promise<void> } => {
      const lateNotice =
        options?.deadlineExpired && options.senderUid && options.senderRole
          ? buildGameSystemMessage(
              sessionId,
              options.senderUid,
              options.senderRole,
              "Answer received late. Hider forfeits card draw for this question.",
              createMessageId(),
              serverNowIso(),
            )
          : undefined;

      if (options?.toolType) {
        trackLazy(ANALYTICS_EVENTS.question_answered, {
          tool: options.toolType,
          mode: "hider_reply",
        });
      }

      return commitWrite("question.answer", () =>
        writePendingQuestionUpdateBatch(sessionId, {
          questionId: pendingQuestionId,
          questionPatch: {
            answer,
            status: "answered",
            ...(options?.deadlineExpired ? { answeredLate: true } : {}),
            cardReward: cardRewardForAnswer(options),
          },
          gameMessage: { id: messageId, patch: { selectedReply, status: "answered" } },
          newMessage: lateNotice,
        }),
      );
    },
    [],
  );

  const cancelPendingQuestionWithCard = useCallback(
    (options: {
      sessionId: string;
      pendingQuestionId: string;
      messageId: string;
      senderUid: string;
      notice: string;
      card?: QuestionCancelCard;
      randomizedTo?: RandomizedTo;
      boardEconomyEnabled?: boolean;
    }) => commitQuestionCancel({ ...options, senderRole: "hider" }),
    [],
  );

  const postSystemMessage = useCallback(
    (sessionId: string, senderUid: string, senderRole: PlayerRole, text: string): void => {
      commitWrite("system.message", () =>
        postGameSystemMessage(
          sessionId,
          senderUid,
          senderRole,
          text,
          createMessageId(),
          serverNowIso(),
        ),
      );
    },
    [],
  );

  const cancelThermometerWalk = useCallback(
    async ({
      sessionId,
      pendingQuestionId,
      senderUid,
      senderRole,
      reason,
    }: {
      sessionId: string;
      pendingQuestionId: string;
      senderUid: string;
      senderRole: PlayerRole;
      reason: ThermometerWalkCancelReason;
    }) => {
      const status = await getPendingQuestionStatus(sessionId, pendingQuestionId);
      if (status !== "walking") {
        return;
      }

      commitWrite("question.cancel", () =>
        writePendingQuestionUpdateBatch(sessionId, {
          questionId: pendingQuestionId,
          questionPatch: { status: "cancelled" },
          newMessage: buildGameSystemMessage(
            sessionId,
            senderUid,
            senderRole,
            THERMOMETER_WALK_CANCEL_TEXT[reason],
            createMessageId(),
            serverNowIso(),
          ),
        }),
      );

      emitQuestionCancelledActivity({
        sessionId,
        toolType: "thermometer",
        promptText: "Thermometer walk",
        pendingQuestionId,
        createdByUid: senderUid,
      });
    },
    [],
  );

  const dismissExpiredPendingQuestion = useCallback(
    async (options: {
      sessionId: string;
      pendingQuestionId: string;
      messageId: string;
      senderUid: string;
      senderRole: PlayerRole;
      toolType: PendingQuestionToolType;
      promptText: string;
    }) => {
      const status = await getPendingQuestionStatus(options.sessionId, options.pendingQuestionId);
      if (status !== "pending") {
        return;
      }

      commitQuestionCancel({
        ...options,
        notice: "Expired question dismissed. You can ask again.",
      });
      emitQuestionCancelledActivity({
        sessionId: options.sessionId,
        toolType: options.toolType,
        promptText: options.promptText,
        pendingQuestionId: options.pendingQuestionId,
        createdByUid: options.senderUid,
      });
    },
    [],
  );

  return {
    submitPendingQuestion,
    completeThermometerWalk,
    answerPendingQuestion,
    cancelPendingQuestionWithCard,
    postSystemMessage,
    cancelThermometerWalk,
    dismissExpiredPendingQuestion,
  };
}
