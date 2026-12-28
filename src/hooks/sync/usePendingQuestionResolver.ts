import { useEffect, useRef, useState } from "react";
import type { AnnotationRecord, GameArea } from "../../domain/map/annotations";
import { replyIdFromPendingAnswer } from "../../domain/questions/questionResolution/replyIdFromPendingAnswer";
import { resolvePendingAnnotationFromReply } from "../../domain/questions/questionResolution/resolvePendingAnnotationFromReply";
import type { PendingQuestionRecord } from "../../domain/session/activity/sessionChat";
import { isStaleAfterReset } from "../../domain/session/meta/sessionReset";
import { capturePendingResolveFailure } from "../../services/core/analytics/clientErrors";
import {
  getPendingQuestionStatus,
  getPendingQuestionStatusFromServer,
  updatePendingQuestion,
} from "../../services/firestore/firestoreSessionExtras";
import { isFirestorePermissionDenied } from "../../services/firestore/sessions/shared";
import {
  answerSummaryFromPendingReply,
  emitPhotoAnsweredActivity,
  emitQuestionAnsweredActivity,
  isAnnotationQuestionTool,
} from "../../services/session/chrome/emitSessionActivity";

const TERMINAL_WRITE_RETRY_BUDGET = 3;

interface UsePendingQuestionResolverParams {
  sessionId: string | undefined;
  enabled: boolean;
  pendingQuestions: readonly PendingQuestionRecord[];
  createAnnotation: (
    annotation: Omit<AnnotationRecord, "id" | "sessionId" | "status"> & {
      id?: string;
    },
  ) => Promise<AnnotationRecord>;
  /** Soft-delete orphan when cancel wins after create (race). */
  deleteAnnotation?: (id: string) => Promise<void>;
  gameArea: GameArea;
  sessionResetAt?: string;
  knownAnnotationIdsKey?: string;
  /** Latest known ids; read via ref after awaits so reload hydration is visible. */
  knownAnnotationIds?: ReadonlySet<string>;
}

type TerminalWriteOutcome =
  | "committed"
  | "already-resolved"
  | "already-cancelled"
  | "already-cancelled-cached";

type PendingResolveFirestoreOp =
  | "write:pendingAnnotation"
  | "write:pendingResolve"
  | "write:pendingCancel";

export const PENDING_RACE_SERVER_STATUS_TIMEOUT_MS = 5_000;

function shouldEmitAnsweredActivity(outcome: TerminalWriteOutcome): boolean {
  return outcome === "committed" || outcome === "already-resolved";
}

function isCancelOutcome(outcome: TerminalWriteOutcome): boolean {
  return outcome === "already-cancelled" || outcome === "already-cancelled-cached";
}

async function resolvePendingQuestion(
  pending: PendingQuestionRecord,
  gameArea: GameArea,
): Promise<Omit<AnnotationRecord, "id" | "sessionId" | "status"> | null> {
  const replyId = replyIdFromPendingAnswer(pending);
  if (!replyId) {
    return null;
  }

  return resolvePendingAnnotationFromReply(pending, replyId, gameArea);
}

async function getPendingQuestionStatusFromServerWithTimeout(
  sessionId: string,
  pendingId: string,
): Promise<string | null> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getPendingQuestionStatusFromServer(sessionId, pendingId),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("pending-race-server-status-timeout"));
        }, PENDING_RACE_SERVER_STATUS_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Seeker resolve is often concurrent (multi-tab). Losing the race yields
 * permission-denied once status is already resolved/cancelled — treat as done
 * (JETLAG-2 photo). Callers must not emit "answered" activity on already-cancelled.
 */
async function writePendingTerminalStatus(
  sessionId: string,
  pendingId: string,
  patch: {
    status: "resolved" | "cancelled";
    resolvedAnnotationId?: string;
  },
): Promise<TerminalWriteOutcome> {
  try {
    await updatePendingQuestion(sessionId, pendingId, patch);
    return "committed";
  } catch (error) {
    if (!isFirestorePermissionDenied(error)) {
      throw error;
    }
    const cached = await getPendingQuestionStatus(sessionId, pendingId);
    if (cached === "resolved") {
      return "already-resolved";
    }
    if (cached === "cancelled") {
      return "already-cancelled-cached";
    }
    let latest: string | null;
    try {
      latest = await getPendingQuestionStatusFromServerWithTimeout(sessionId, pendingId);
    } catch {
      throw error;
    }
    if (latest === "resolved") {
      return "already-resolved";
    }
    if (latest === "cancelled") {
      return "already-cancelled";
    }
    throw error;
  }
}

function isKnownAnnotationForPending(
  pending: PendingQuestionRecord,
  knownIds: ReadonlySet<string> | undefined,
): boolean {
  return isAnnotationQuestionTool(pending.toolType) && Boolean(knownIds?.has(pending.id));
}

export function usePendingQuestionResolver({
  sessionId,
  enabled,
  pendingQuestions,
  createAnnotation,
  deleteAnnotation,
  gameArea,
  sessionResetAt,
  knownAnnotationIdsKey = "",
  knownAnnotationIds,
}: UsePendingQuestionResolverParams) {
  const resolvingRef = useRef(new Set<string>());
  const knownAnnotationIdsRef = useRef(knownAnnotationIds);
  const terminalAttemptsRef = useRef(new Map<string, number>());
  const [leaseRetryTick, setLeaseRetryTick] = useState(0);

  useEffect(() => {
    knownAnnotationIdsRef.current = knownAnnotationIds;
  }, [knownAnnotationIds]);

  useEffect(() => {
    resolvingRef.current = new Set();
    terminalAttemptsRef.current = new Map();
  }, [sessionId]);

  useEffect(() => {
    if (!enabled || !sessionId) {
      return;
    }

    const answered = pendingQuestions.filter((question) => question.status === "answered");

    for (const pending of answered) {
      if (resolvingRef.current.has(pending.id)) {
        continue;
      }

      resolvingRef.current.add(pending.id);

      void (async () => {
        let annotationCreated = false;
        let annotationAlreadyKnown = false;
        let firestoreOp: PendingResolveFirestoreOp | undefined;
        try {
          if (isStaleAfterReset(pending.createdAt, sessionResetAt)) {
            return;
          }

          const latestStatus = await getPendingQuestionStatus(sessionId, pending.id);
          if (latestStatus !== "answered") {
            return;
          }

          // Photo never materializes an annotation — do not treat a coincidental
          // id match as "already known".
          // Read ref after await so annotation baseline hydration is visible
          // (reload wipe → empty set must not lock us into a rebuild).
          if (isKnownAnnotationForPending(pending, knownAnnotationIdsRef.current)) {
            annotationAlreadyKnown = true;
            firestoreOp = "write:pendingResolve";
            const knownOutcome = await writePendingTerminalStatus(sessionId, pending.id, {
              status: "resolved",
              resolvedAnnotationId: pending.id,
            });
            if (knownOutcome === "already-cancelled") {
              try {
                await deleteAnnotation?.(pending.id);
              } catch {}
            }
            return;
          }

          const annotation = await resolvePendingQuestion(pending, gameArea);

          // Hydration may have landed during geometry work — complete without write.
          if (isKnownAnnotationForPending(pending, knownAnnotationIdsRef.current)) {
            annotationAlreadyKnown = true;
            firestoreOp = "write:pendingResolve";
            const knownOutcome = await writePendingTerminalStatus(sessionId, pending.id, {
              status: "resolved",
              resolvedAnnotationId: pending.id,
            });
            if (knownOutcome === "already-cancelled") {
              try {
                await deleteAnnotation?.(pending.id);
              } catch {}
            }
            return;
          }

          if (!annotation) {
            if (pending.toolType === "photo") {
              firestoreOp = "write:pendingResolve";
              const outcome = await writePendingTerminalStatus(sessionId, pending.id, {
                status: "resolved",
              });
              if (shouldEmitAnsweredActivity(outcome)) {
                emitPhotoAnsweredActivity({
                  sessionId,
                  pendingQuestionId: pending.id,
                  promptText: pending.promptText,
                  answerSummary: answerSummaryFromPendingReply(
                    pending.answer,
                    pending.replyOptions,
                  ),
                });
              }
              return;
            }

            firestoreOp = "write:pendingCancel";
            await writePendingTerminalStatus(sessionId, pending.id, {
              status: "cancelled",
            });
            return;
          }

          // Stable id so concurrent seekers/observers overwrite one doc, not two.
          firestoreOp = "write:pendingAnnotation";
          const created = await createAnnotation({
            ...annotation,
            id: pending.id,
          });
          annotationCreated = true;

          firestoreOp = "write:pendingResolve";
          const outcome = await writePendingTerminalStatus(sessionId, pending.id, {
            status: "resolved",
            resolvedAnnotationId: created.id,
          });

          if (isCancelOutcome(outcome)) {
            try {
              await deleteAnnotation?.(created.id);
            } catch {}
            return;
          }

          if (isAnnotationQuestionTool(pending.toolType) && shouldEmitAnsweredActivity(outcome)) {
            emitQuestionAnsweredActivity({
              sessionId,
              toolType: pending.toolType,
              promptText: pending.promptText,
              pendingQuestionId: pending.id,
              annotationId: created.id,
              answerSummary: answerSummaryFromPendingReply(
                replyIdFromPendingAnswer(pending) ?? pending.answer,
                pending.replyOptions,
              ),
              answeredLate: Boolean(pending.answeredLate),
            });
          }
        } catch (error) {
          // Successful terminal write keeps the guard (tentacle/measuring OOM).
          // Rejection ends the lease so a later effect can retry. Known or created
          // annotations complete to resolved, not cancel (orphan shade).
          const failedOp = firestoreOp;
          capturePendingResolveFailure(error, {
            toolType: pending.toolType,
            pendingQuestionId: pending.id,
            ...(failedOp ? { firestore_op: failedOp } : {}),
          });
          const shouldComplete =
            annotationCreated ||
            annotationAlreadyKnown ||
            isKnownAnnotationForPending(pending, knownAnnotationIdsRef.current);
          const writeTerminalOrEndLease = async (patch: {
            status: "resolved" | "cancelled";
            resolvedAnnotationId?: string;
          }) => {
            try {
              await writePendingTerminalStatus(sessionId, pending.id, patch);
            } catch (terminalError) {
              capturePendingResolveFailure(terminalError, {
                toolType: pending.toolType,
                pendingQuestionId: pending.id,
                firestore_op: "write:pendingTerminalLease",
              });
              resolvingRef.current.delete(pending.id);
              const attempts = (terminalAttemptsRef.current.get(pending.id) ?? 0) + 1;
              terminalAttemptsRef.current.set(pending.id, attempts);
              if (attempts < TERMINAL_WRITE_RETRY_BUDGET) {
                queueMicrotask(() => {
                  setLeaseRetryTick((tick) => tick + 1);
                });
              } else {
                // Keep the anti-OOM guard after the lease budget is spent.
                resolvingRef.current.add(pending.id);
              }
            }
          };
          if (shouldComplete) {
            await writeTerminalOrEndLease({
              status: "resolved",
              resolvedAnnotationId: pending.id,
            });
          } else {
            await writeTerminalOrEndLease({ status: "cancelled" });
          }
        }
      })();
    }
  }, [
    createAnnotation,
    deleteAnnotation,
    enabled,
    gameArea,
    knownAnnotationIdsKey,
    leaseRetryTick,
    pendingQuestions,
    sessionId,
    sessionResetAt,
  ]);
}
