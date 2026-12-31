import { isNeedsConnectionError } from "@/domain/device/network/needsConnectionError";
import {
  JOIN_UNREAD_MESSAGE,
  JOINED_SESSION_UNREAD_MESSAGE,
} from "@/domain/session/join/joinErrorCopy";
import { readFirebaseErrorCode } from "@/services/core/analytics/firebaseExceptionEnrich";

const TRANSIENT_HEAL_CODE =
  /(unavailable|deadline-exceeded|internal|resource-exhausted|aborted|network-request-failed)$/;

const finalSessionHealFailures = new WeakSet<object>();

function healFailureCause(error: unknown): unknown {
  return (error as { cause?: unknown } | null)?.cause;
}

function isFinalHealFailure(error: unknown): boolean {
  if (readFirebaseErrorCode(error) !== undefined) {
    return false;
  }
  const cause = healFailureCause(error);
  if (isNeedsConnectionError(error) || isNeedsConnectionError(cause)) {
    return false;
  }
  if (error instanceof Error && error.message === JOIN_UNREAD_MESSAGE) {
    return false;
  }
  if (cause instanceof Error && cause.message === JOINED_SESSION_UNREAD_MESSAGE) {
    return false;
  }
  const causeCode = readFirebaseErrorCode(cause);
  return !causeCode || !TRANSIENT_HEAL_CODE.test(causeCode);
}

export function markSessionHealFailure(error: unknown): void {
  if (error === null || typeof error !== "object") {
    return;
  }
  if (isFinalHealFailure(error)) {
    finalSessionHealFailures.add(error);
  }
}

export function isFinalSessionHealFailure(error: unknown): boolean {
  return error !== null && typeof error === "object" && finalSessionHealFailures.has(error);
}
