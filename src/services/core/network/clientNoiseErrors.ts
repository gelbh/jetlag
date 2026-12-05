/** Chrome closing, Firefox/WebKit closed handle, Firebase Auth iOS hidden. */
const IDB_CONNECTION_CLOSING =
  /Can't start a transaction on a closed database|database connection is closing|database is closing\/hidden/i;
const WEBKIT_LOAD_FAILED = /^Load failed(?:\s*\([^)]*\))?$/i;
const SAFARI_FIREBASE_T_QUERY = /undefined is not an object \(evaluating (['"])t\.query\1\)/i;
const RECAPTCHA_OT_TYPEERROR = /(?:reading ['"]oT['"]|evaluating ['"][^'"]*\.oT['"])/i;
const FIRESTORE_IDB_PERSISTENCE =
  /INTERNAL ASSERTION FAILED:[\s\S]*\bID:\s*b815\b|Error storing new key generator value in database/i;
/** Safari Firestore IDB: UnknownError looking up object-store records by key range. */
const FIRESTORE_IDB_OBJECT_STORE_LOOKUP = /looking up record in object store by key range/i;
/** Chrome/WebKit IDB resume: index cursor without an open transaction. */
const IDB_INDEX_WITHOUT_TRANSACTION =
  /Attempt to get all index records from database without an in-progress transaction/i;
/** Safari/WebKit IDB resume: cursor already gone (Firestore persistentLocalCache). */
const IDB_CURSOR_DOES_NOT_EXIST = /Attempt to iterate a cursor that doesn't exist/i;
/**
 * Firefox Firestore IDB removeItem / zombie-client shutdown (combined message form).
 * Prefer pairing with type `NS_ERROR_FAILURE` in classifyClientExceptionEvent.
 */
const FIREFOX_NS_ERROR_FAILURE = /NS_ERROR_FAILURE:\s*No error message/i;
const RECAPTCHA_TIMEOUT = /^reCAPTCHA Timeout\s*\(/i;
const BROWSER_EXTENSION_NOISE =
  /Invalid call to runtime\.sendMessage\(\)|Object Not Found Matching Id:/i;
const APP_CHECK_SOFT_THROTTLE = /appCheck\/(?:initial-throttle|throttled)/i;
const APP_CHECK_FETCH_NETWORK = /appCheck\/fetch-network-error/i;
const APP_CHECK_PROBE_TIMED_OUT = /App Check probe timed out/i;
const APP_CHECK_BLOCKED_FETCH =
  /failed to fetch|load failed|content[\s-]?blocker|ad[\s-]?blocker|request blocked/i;

export function isIdbConnectionClosingMessage(message: string): boolean {
  return IDB_CONNECTION_CLOSING.test(message);
}

export function isWebkitLoadFailedMessage(message: string): boolean {
  return WEBKIT_LOAD_FAILED.test(message.trim());
}

export function isSafariFirebaseTQueryNoiseMessage(message: string): boolean {
  return SAFARI_FIREBASE_T_QUERY.test(message);
}

/** Third-party Google reCAPTCHA minified TypeError (e.g. Safari App Check). */
export function isRecaptchaOtTypeErrorMessage(message: string): boolean {
  return RECAPTCHA_OT_TYPEERROR.test(message);
}

/** Firestore IndexedDB persistence races (Safari pagehide / key-generator). */
export function isFirestoreIdbPersistenceNoiseMessage(message: string): boolean {
  return FIRESTORE_IDB_PERSISTENCE.test(message);
}

/** Safari Firestore IndexedDB object-store key-range lookup failures. */
export function isFirestoreIdbObjectStoreLookupNoiseMessage(message: string): boolean {
  return FIRESTORE_IDB_OBJECT_STORE_LOOKUP.test(message);
}

/** IDB index reads after the transaction already closed (background/resume). */
export function isIdbIndexWithoutTransactionMessage(message: string): boolean {
  return IDB_INDEX_WITHOUT_TRANSACTION.test(message);
}

/** Safari/WebKit IDB cursor iteration after the cursor was already closed. */
export function isIdbCursorDoesNotExistMessage(message: string): boolean {
  return IDB_CURSOR_DOES_NOT_EXIST.test(message);
}

/** Firefox NS_ERROR_FAILURE from Firestore IDB persistence teardown. */
export function isFirefoxNsErrorFailureNoiseMessage(message: string): boolean {
  return FIREFOX_NS_ERROR_FAILURE.test(message);
}

export function isRecaptchaTimeoutMessage(message: string): boolean {
  return RECAPTCHA_TIMEOUT.test(message.trim());
}

export function isBrowserExtensionNoiseMessage(message: string): boolean {
  return BROWSER_EXTENSION_NOISE.test(message);
}

export function isAppCheckInitialThrottleMessage(message: string): boolean {
  return APP_CHECK_SOFT_THROTTLE.test(message);
}

export function isAppCheckFetchNetworkErrorMessage(message: string): boolean {
  return APP_CHECK_FETCH_NETWORK.test(message);
}

/**
 * Soft App Check probe outcomes that must not land as exception reports
 * (client exception policy safety net for uncaught leftovers).
 */
export function isAppCheckSoftFailureMessage(message: string): boolean {
  return (
    APP_CHECK_PROBE_TIMED_OUT.test(message) ||
    isAppCheckInitialThrottleMessage(message) ||
    isAppCheckFetchNetworkErrorMessage(message) ||
    isRecaptchaTimeoutMessage(message)
  );
}

export function isAppCheckBlockedFetchMessage(message: string): boolean {
  return APP_CHECK_BLOCKED_FETCH.test(message);
}

export type AppCheckProbeFailureClass =
  | { soft: true; reason: "timeout" | "offline" | "error"; allowApp: true }
  | { soft: false; reason: "blocked"; allowApp: false };

export function classifyAppCheckProbeFailure(
  outcome: "timeout" | "offline" | "empty" | { message: string },
): AppCheckProbeFailureClass {
  if (outcome === "timeout") {
    return { soft: true, reason: "timeout", allowApp: true };
  }
  // A dead network fails like a blocker ("Failed to fetch"); never blame the player.
  if (outcome === "offline") {
    return { soft: true, reason: "offline", allowApp: true };
  }
  if (outcome === "empty") {
    return { soft: false, reason: "blocked", allowApp: false };
  }
  if (isAppCheckInitialThrottleMessage(outcome.message)) {
    return { soft: true, reason: "error", allowApp: true };
  }
  // Transient App Check network errors include "Load failed" substrings that
  // would otherwise match APP_CHECK_BLOCKED_FETCH — classify soft first.
  if (isAppCheckFetchNetworkErrorMessage(outcome.message)) {
    return { soft: true, reason: "error", allowApp: true };
  }
  // Google script timeouts must not ContentBlocker + then vanish in beforeSend.
  if (isRecaptchaTimeoutMessage(outcome.message)) {
    return { soft: true, reason: "error", allowApp: true };
  }
  if (isAppCheckBlockedFetchMessage(outcome.message)) {
    return { soft: false, reason: "blocked", allowApp: false };
  }
  return { soft: true, reason: "error", allowApp: true };
}
