import { afterEach, describe, expect, it, vi } from "vitest";

const posthogCaptureException = vi.hoisted(() => vi.fn());
const posthogCapture = vi.hoisted(() => vi.fn());

vi.mock("posthog-js", () => ({
  default: {
    captureException: posthogCaptureException,
    capture: posthogCapture,
    init: vi.fn(),
    register: vi.fn(),
    reset: vi.fn(),
    opt_out_capturing: vi.fn(),
    opt_in_capturing: vi.fn(),
    identify: vi.fn(),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

import { resetAnalyticsForTests } from "./analytics";
import {
  captureAppCheckTokenFailure,
  captureAuthBootstrapFailure,
  captureAuthPersistenceFallback,
  captureErrorBoundaryException,
  captureException,
  captureFirestorePermissionDeniedOnce,
  captureMapWebGlContextLost,
  captureMapWebGlContextLostOnce,
  capturePendingResolveFailure,
  capturePhotoUploadFailure,
  captureResumeShellUnresponsive,
  resetMapWebGlContextLostCaptureForTests,
} from "./clientErrors";

describe("client facade module graph", () => {
  it("does not import the browser Sentry package from the facade source", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const banned = `@${"sentry/react"}`;
    const src = await fs.readFile(
      path.join(process.cwd(), "src/services/core/analytics/clientErrors.ts"),
      "utf8",
    );
    expect(src.includes(banned)).toBe(false);
  });
});

describe("tagged captures", () => {
  afterEach(() => {
    resetAnalyticsForTests();
    resetMapWebGlContextLostCaptureForTests();
    posthogCaptureException.mockClear();
  });

  it("capturePhotoUploadFailure forwards stage as scrubbed properties", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("upload failed");

    capturePhotoUploadFailure(error, "storage", { sessionCode: "ABCD" });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    const [passed, props] = posthogCaptureException.mock.calls[0] ?? [];
    expect(passed).toBeInstanceOf(Error);
    expect(props).toMatchObject({ photo_upload: "storage" });
    expect(JSON.stringify(props)).not.toMatch(/ABCD/);
  });

  it("capturePendingResolveFailure forwards tool tags", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("resolve failed");

    capturePendingResolveFailure(error, {
      toolType: "radar",
      pendingQuestionId: "q-1",
    });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      pending_resolve_failed: "true",
      toolType: "radar",
      pendingQuestionId: "q-1",
    });
  });

  it("capturePendingResolveFailure forwards firestore_op", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("resolve failed");

    capturePendingResolveFailure(error, {
      toolType: "measuring",
      pendingQuestionId: "q-2",
      firestore_op: "write:pendingResolve",
    });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      pending_resolve_failed: "true",
      toolType: "measuring",
      pendingQuestionId: "q-2",
      firestore_op: "write:pendingResolve",
    });
  });

  it("captureAuthBootstrapFailure tags bootstrap phase", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("auth boom");

    captureAuthBootstrapFailure(error);

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      bootstrap_phase: "auth_failed",
    });
  });

  it("captureAuthPersistenceFallback captures with mode tag", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("persist");

    captureAuthPersistenceFallback("memory", error);

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      auth_persistence: "memory",
    });
  });

  it("captureAppCheckTokenFailure soft path does not capture", async () => {
    resetAnalyticsForTests({ initialized: true });
    expect(() =>
      captureAppCheckTokenFailure(new Error("soft"), { soft: true, source: "probe" }),
    ).not.toThrow();
    await vi.dynamicImportSettled();
    expect(posthogCaptureException).not.toHaveBeenCalled();
  });

  it("captureAppCheckTokenFailure hard path captures with extras", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("token");

    captureAppCheckTokenFailure(error, { source: "probe", reason: "timeout" });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      app_check_token: "failed",
      source: "probe",
      reason: "timeout",
    });
  });

  it("captureErrorBoundaryException forwards componentStack", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("boom");

    captureErrorBoundaryException(error, "\n    at Boom");

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      componentStack: "\n    at Boom",
    });
  });

  it("captureResumeShellUnresponsive captures with resume context", async () => {
    resetAnalyticsForTests({ initialized: true });

    captureResumeShellUnresponsive({
      pathname: "/home",
      backgroundMs: 5000,
      standalone: true,
      iosStandalone: false,
      adminRoute: true,
    });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    const [passed, props] = posthogCaptureException.mock.calls[0] ?? [];
    expect(passed).toBeInstanceOf(Error);
    expect(props).toMatchObject({
      resume_watchdog: "unresponsive",
      pathname: "/home",
      backgroundMs: 5000,
      standalone: true,
      ios_standalone: false,
      admin_route: true,
    });
  });

  it("captureResumeShellUnresponsive stamps resume_offline when offline", async () => {
    resetAnalyticsForTests({ initialized: true });

    captureResumeShellUnresponsive({
      pathname: "/map",
      backgroundMs: 1200,
      standalone: false,
      iosStandalone: false,
      resumeOffline: true,
    });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      resume_watchdog: "unresponsive",
      resume_offline: true,
      pathname: "/map",
    });
  });

  it("captureMapWebGlContextLost stamps map_webgl_context_lost", async () => {
    resetAnalyticsForTests({ initialized: true });

    captureMapWebGlContextLost();

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      map_webgl_context_lost: true,
      $exception_fingerprint: "map_webgl_context_lost",
      $exception_level: "warning",
    });
  });

  it("captureMapWebGlContextLostOnce rate-limits to one capture per page load", async () => {
    resetAnalyticsForTests({ initialized: true });

    expect(captureMapWebGlContextLostOnce()).toBe(true);
    expect(captureMapWebGlContextLostOnce()).toBe(false);

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      map_webgl_context_lost: true,
      $exception_fingerprint: "map_webgl_context_lost",
      $exception_level: "warning",
    });
  });
});

describe("captureFirestorePermissionDeniedOnce", () => {
  afterEach(() => {
    resetAnalyticsForTests();
    posthogCapture.mockClear();
    posthogCaptureException.mockClear();
  });

  it("emits firestore_permission_denied_once only after product analytics is initialized", () => {
    resetAnalyticsForTests({ initialized: false });

    expect(
      captureFirestorePermissionDeniedOnce("firestore_permission_denied_once", {
        firestore_op: "write:playerTrail",
        firebase_code: "firestore/permission-denied",
      }),
    ).toBe(false);
    expect(posthogCapture).not.toHaveBeenCalled();
    expect(posthogCaptureException).not.toHaveBeenCalled();

    resetAnalyticsForTests({ initialized: true });
    expect(
      captureFirestorePermissionDeniedOnce("firestore_permission_denied_once", {
        firestore_op: "write:playerLocation",
        firebase_code: "permission-denied",
      }),
    ).toBe(true);
    expect(posthogCapture).toHaveBeenCalledExactlyOnceWith("firestore_permission_denied_once", {
      firestore_op: "write:playerLocation",
      firebase_code: "permission-denied",
    });
    expect(posthogCaptureException).not.toHaveBeenCalled();
  });
});

describe("captureException", () => {
  afterEach(() => {
    resetAnalyticsForTests();
    posthogCaptureException.mockClear();
  });

  it("writes only to PostHog when core is inited", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("x");

    captureException(error);

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    const passed = posthogCaptureException.mock.calls[0]?.[0] as Error;
    expect(passed).toBeInstanceOf(Error);
    expect(passed.message).toBe("x");
  });

  it("forwards firestore_op additional properties to PostHog", async () => {
    resetAnalyticsForTests({ initialized: true });
    const error = new Error("write failed");

    captureException(error, { firestore_op: "write:playerLocation" });

    await vi.waitFor(() => {
      expect(posthogCaptureException).toHaveBeenCalledOnce();
    });
    expect(posthogCaptureException.mock.calls[0]?.[1]).toMatchObject({
      firestore_op: "write:playerLocation",
    });
  });

  it("soft-fails when PostHog core is not inited", async () => {
    resetAnalyticsForTests();
    expect(() => captureException(new Error("x"))).not.toThrow();
    await vi.dynamicImportSettled();
    expect(posthogCaptureException).not.toHaveBeenCalled();
  });
});
