import { isProductAnalyticsReady, track } from "./analytics";
import { ANALYTICS_EVENTS, type AnalyticsEventProps } from "./analyticsEvents";

export function captureFirestorePermissionDeniedOnce(
  event: typeof ANALYTICS_EVENTS.firestore_permission_denied_once,
  props: AnalyticsEventProps["firestore_permission_denied_once"],
): boolean {
  if (!isProductAnalyticsReady()) {
    return false;
  }
  track(event, props);
  return true;
}

function captureClientException(
  error: unknown,
  additionalProperties?: Record<string, unknown>,
): void {
  void import("./analytics")
    .then((m) => m.capturePosthogException(error, additionalProperties))
    .catch(() => {});
}

export function captureAuthPersistenceFallback(mode: "session" | "memory", error?: unknown): void {
  captureClientException(error ?? new Error(`Auth persistence fell back to ${mode}`), {
    auth_persistence: mode,
  });
}

export function captureAuthBootstrapFailure(error: unknown): void {
  captureClientException(error, { bootstrap_phase: "auth_failed" });
}

export type AppCheckCaptureContext = {
  source?: string;
  reason?: "timeout" | "blocked" | "error" | string;
  soft?: boolean;
};

export function captureAppCheckTokenFailure(
  error: unknown,
  context?: AppCheckCaptureContext,
): void {
  if (context?.soft === true) {
    return;
  }

  const { soft: _soft, ...extras } = context ?? {};
  captureClientException(error, {
    app_check_token: "failed",
    ...extras,
  });
}

export function captureErrorBoundaryException(
  error: unknown,
  componentStack: string | null | undefined,
): void {
  captureClientException(error, {
    componentStack: componentStack ?? "",
  });
}

export function captureException(
  error: unknown,
  additionalProperties?: Record<string, unknown>,
): void {
  captureClientException(error, additionalProperties);
}

export function capturePhotoUploadFailure(
  error: unknown,
  stage: "compress" | "storage" | "firestore",
  context?: Record<string, unknown>,
): void {
  captureClientException(error, {
    photo_upload: stage,
    ...(context ?? {}),
  });
}

export function capturePendingResolveFailure(
  error: unknown,
  context: {
    toolType: string;
    pendingQuestionId?: string;
    firestore_op?: string;
  },
): void {
  captureClientException(error, {
    pending_resolve_failed: "true",
    toolType: context.toolType,
    ...(context.pendingQuestionId ? { pendingQuestionId: context.pendingQuestionId } : {}),
    ...(context.firestore_op ? { firestore_op: context.firestore_op } : {}),
  });
}

export interface AppResumeContext {
  pathname: string;
  backgroundMs: number;
  standalone: boolean;
  iosStandalone: boolean;
}

export function captureResumeShellUnresponsive(
  context: Omit<AppResumeContext, "backgroundMs"> & {
    backgroundMs: number;
    adminRoute?: boolean;
    resumeOffline?: boolean;
  },
): void {
  captureClientException(new Error("resume_shell_unresponsive"), {
    resume_watchdog: "unresponsive",
    pathname: context.pathname,
    backgroundMs: context.backgroundMs,
    standalone: context.standalone,
    ios_standalone: context.iosStandalone,
    ...(context.adminRoute ? { admin_route: true } : {}),
    ...(context.resumeOffline ? { resume_offline: true } : {}),
  });
}

export function captureMapWebGlContextLost(): void {
  captureClientException(new Error("map_webgl_context_lost"), {
    map_webgl_context_lost: true,
    $exception_fingerprint: "map_webgl_context_lost",
    $exception_level: "warning",
  });
}

let mapWebGlContextLostCapturedThisPageLoad = false;

export function resetMapWebGlContextLostCaptureForTests(): void {
  mapWebGlContextLostCapturedThisPageLoad = false;
}

/** Returns true when this call performed the capture. */
export function captureMapWebGlContextLostOnce(): boolean {
  if (mapWebGlContextLostCapturedThisPageLoad) {
    return false;
  }
  mapWebGlContextLostCapturedThisPageLoad = true;
  captureMapWebGlContextLost();
  return true;
}
