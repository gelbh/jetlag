import { isUnableToPreloadCssMessage } from "@/domain/device/updates/unableToPreloadCss";
import { isMapLibreShaderCompileFailure } from "@/domain/map/runtime/mapLibreShaderCompileFailure";
import { isExpectedSessionLeaveMessage } from "../../session/lifecycle/sessionLeaveErrors";
import { isHtml2CanvasUnsupportedColorMessage } from "../capture/html2canvasErrors";
import {
  isAppCheckSoftFailureMessage,
  isBrowserExtensionNoiseMessage,
  isFirefoxNsErrorFailureNoiseMessage,
  isFirestoreIdbObjectStoreLookupNoiseMessage,
  isFirestoreIdbPersistenceNoiseMessage,
  isIdbConnectionClosingMessage,
  isIdbCursorDoesNotExistMessage,
  isIdbIndexWithoutTransactionMessage,
  isRecaptchaOtTypeErrorMessage,
  isRecaptchaTimeoutMessage,
  isSafariFirebaseTQueryNoiseMessage,
} from "../network/clientNoiseErrors";

export const QUOTA_SAMPLE_RATE = 0.05;

/** Chrome: "…exceeded the quota."; Firefox/WebKit often "quota has been exceeded". */
const STORAGE_QUOTA_EXCEEDED = /exceeded the quota|quota has been exceeded/i;
const AUTH_NETWORK_FAILED = /auth\/network-request-failed/i;
/** Firebase callable transport failure when the SDK has no HTTP status (PostHog 01a15a83). */
const FIREBASE_CALLABLE_INTERNAL_ZERO = /internal \[0\]/;
const LEAFLET_POS_ERROR = /_leaflet_pos/i;
const LEAFLET_CLASSLIST_ERROR = /evaluating 'e\.classList'/i;
const BATTERY_ADD_EVENT_LISTENER = /addEventListener is not a function/i;
const IDB_DATABASE_DELETED = /Database deleted by request of the user/i;
const RECAPTCHA_ALREADY_RENDERED = /reCAPTCHA has already been rendered/i;
const VIEW_TRANSITION_ABORTED =
  /Transition was aborted because of invalid state|Transition was skipped|Skipping view transition because document visibility state has become hidden|Skipped ViewTransition due to document being hidden/i;
const APP_CHECK_INVALID_SESSION = /Invalid session .*: Invalid input/i;
export const JOIN_PERMISSION_DENIED_MESSAGE = "Join permission denied";
export const MAP_WEBGL_CONTEXT_LOST_MESSAGE = "map_webgl_context_lost";

export const EXPECTED_JOIN_UX_MESSAGES = [
  "Wrong role code.",
  "Role code is required.",
  "App version incompatible.",
  "Client update required.",
  "Join without a request — this side is empty.",
  "Join request is not pending.",
  "Join request expired.",
  "Invalid join request.",
  "Not allowed for this join request.",
  "Session uses legacy join.",
  "Session not found.",
  "Session already ended.",
] as const;

const EXPECTED_JOIN_UX_MESSAGE_SET = new Set<string>(EXPECTED_JOIN_UX_MESSAGES);

const CALLABLE_CODE_PREFIX =
  /^(?:failed-precondition|permission-denied|invalid-argument|unauthenticated|not-found|resource-exhausted|internal)[:\s]+/i;

/** The Functions SDK appends the HTTP status: `${description} [${httpStatus}]`. */
const CALLABLE_STATUS_SUFFIX = /\s*\[\d+\]$/;

function normalizeCallableMessage(message: string): string {
  return message.replace(CALLABLE_CODE_PREFIX, "").replace(CALLABLE_STATUS_SUFFIX, "").trim();
}

function isExpectedJoinUxMessage(message: string): boolean {
  return (
    EXPECTED_JOIN_UX_MESSAGE_SET.has(message) ||
    EXPECTED_JOIN_UX_MESSAGE_SET.has(normalizeCallableMessage(message))
  );
}

export type ClientExceptionEventLike = {
  message?: string;
  exception?: { values?: Array<{ type?: string; value?: string }> };
  fingerprint?: string[];
  level?: string;
};

export type ClientExceptionDisposition = "drop" | "send" | "meter_quota" | "meter_webgl";

function isGenericClientNoiseMessage(message: string): boolean {
  return (
    IDB_DATABASE_DELETED.test(message) ||
    isIdbConnectionClosingMessage(message) ||
    isIdbIndexWithoutTransactionMessage(message) ||
    isIdbCursorDoesNotExistMessage(message) ||
    isFirestoreIdbPersistenceNoiseMessage(message) ||
    isFirestoreIdbObjectStoreLookupNoiseMessage(message) ||
    isFirefoxNsErrorFailureNoiseMessage(message) ||
    isHtml2CanvasUnsupportedColorMessage(message) ||
    RECAPTCHA_ALREADY_RENDERED.test(message) ||
    isRecaptchaTimeoutMessage(message) ||
    VIEW_TRANSITION_ABORTED.test(message) ||
    isExpectedSessionLeaveMessage(message) ||
    isExpectedJoinUxMessage(message) ||
    isBrowserExtensionNoiseMessage(message) ||
    isAppCheckSoftFailureMessage(message) ||
    FIREBASE_CALLABLE_INTERNAL_ZERO.test(message) ||
    isMapLibreShaderCompileFailure(message) ||
    isUnableToPreloadCssMessage(message) ||
    isSafariFirebaseTQueryNoiseMessage(message)
  );
}

/**
 * Classify whether a client exception event should drop, send, or meter quota.
 * Does not filter module-script import failures or WebKit "Load failed" canaries.
 */
export function classifyClientExceptionEvent(
  event: ClientExceptionEventLike,
): ClientExceptionDisposition {
  for (const exception of event.exception?.values ?? []) {
    const value = exception.value;
    if (typeof value !== "string") {
      continue;
    }

    if (exception.type === "QuotaExceededError" && STORAGE_QUOTA_EXCEEDED.test(value)) {
      return "meter_quota";
    }

    if (exception.type === "FirebaseError" && AUTH_NETWORK_FAILED.test(value)) {
      return "drop";
    }

    if (exception.type === "AbortError" && /aborted/i.test(value)) {
      return "drop";
    }

    // Firestore IDB createOrUpgrade abort (JETLAG-41): FB in-app iOS, n=1.
    if (
      exception.type === "IndexedDbTransactionError" &&
      /createOrUpgrade/i.test(value) &&
      /aborted/i.test(value)
    ) {
      return "drop";
    }

    if (exception.type === "ReferenceError" && /window is not defined/i.test(value)) {
      return "drop";
    }

    if (
      exception.type === "TypeError" &&
      (LEAFLET_POS_ERROR.test(value) ||
        LEAFLET_CLASSLIST_ERROR.test(value) ||
        BATTERY_ADD_EVENT_LISTENER.test(value) ||
        isRecaptchaOtTypeErrorMessage(value))
    ) {
      return "drop";
    }

    if (exception.type === "Error" && APP_CHECK_INVALID_SESSION.test(value)) {
      return "drop";
    }

    // Firefox IDB: type NS_ERROR_FAILURE, value "No error message" (JETLAG-3Z).
    if (exception.type === "NS_ERROR_FAILURE" && /^No error message$/i.test(value)) {
      return "drop";
    }

    if (value === MAP_WEBGL_CONTEXT_LOST_MESSAGE) {
      return "meter_webgl";
    }

    if (isGenericClientNoiseMessage(value)) {
      return "drop";
    }
  }

  if (typeof event.message === "string") {
    if (event.message === JOIN_PERMISSION_DENIED_MESSAGE) {
      return "drop";
    }
    if (event.message === MAP_WEBGL_CONTEXT_LOST_MESSAGE) {
      return "meter_webgl";
    }
    if (isGenericClientNoiseMessage(event.message)) {
      return "drop";
    }
  }

  return "send";
}

/**
 * Apply disposition. Mutates `event` in place for meter_quota / meter_webgl
 * (fingerprint/level) so callers can return the same object reference.
 */
export function applyClientExceptionDisposition<T extends ClientExceptionEventLike>(
  event: T,
  disposition: ClientExceptionDisposition,
  random: () => number,
): T | null {
  switch (disposition) {
    case "drop":
      return null;
    case "send":
      return event;
    case "meter_quota": {
      if (random() >= QUOTA_SAMPLE_RATE) {
        return null;
      }
      event.fingerprint = ["storage-quota-exceeded"];
      event.level = "warning";
      return event;
    }
    case "meter_webgl": {
      event.fingerprint = [MAP_WEBGL_CONTEXT_LOST_MESSAGE];
      event.level = "warning";
      return event;
    }
    default: {
      const _exhaustive: never = disposition;
      return _exhaustive;
    }
  }
}
