import type { CaptureResult } from "posthog-js";
import { beforeEach, describe, expect, it } from "vitest";
import { writeAnalyticsConsent } from "@/domain/device/consent/analyticsConsent";
import { posthogBeforeSend } from "./posthogBeforeSend";

function exceptionCapture(type: string, value: string): CaptureResult {
  return {
    uuid: "test-uuid",
    event: "$exception",
    properties: {
      $exception_list: [
        {
          type,
          value,
          mechanism: { handled: false, synthetic: true, type: "generic" },
        },
      ],
    },
  };
}

describe("posthogBeforeSend", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps $exception when consent is denied", () => {
    writeAnalyticsConsent("denied");
    const capture = {
      uuid: "test-uuid",
      event: "$exception",
      properties: { $exception_list: [] },
    } satisfies CaptureResult;
    expect(posthogBeforeSend(capture)).not.toBeNull();
  });

  it("drops session_created when consent is denied", () => {
    writeAnalyticsConsent("denied");
    const capture = {
      uuid: "test-uuid",
      event: "session_created",
      properties: {},
    } satisfies CaptureResult;
    expect(posthogBeforeSend(capture)).toBeNull();
  });

  it("keeps session_created when consent is granted", () => {
    writeAnalyticsConsent("granted");
    const capture = {
      uuid: "test-uuid",
      event: "session_created",
      properties: {},
    } satisfies CaptureResult;
    expect(posthogBeforeSend(capture)).not.toBeNull();
  });

  it("drops noise $exception via filterPosthogException regardless of consent", () => {
    writeAnalyticsConsent("denied");
    expect(
      posthogBeforeSend(exceptionCapture("AbortError", "This operation was aborted")),
    ).toBeNull();
  });

  it("scrubs session-code-like strings on kept $exception captures", () => {
    writeAnalyticsConsent("denied");
    const result = posthogBeforeSend(exceptionCapture("Error", "Join ABCD failed"));
    expect(result).not.toBeNull();
    const list = result?.properties?.$exception_list as Array<{ value: string }>;
    expect(list[0]?.value).toBe("Join **** failed");
  });

  it("adds firebase_code for Firebase permission-denied autocapture", () => {
    writeAnalyticsConsent("denied");
    const result = posthogBeforeSend(
      exceptionCapture("FirebaseError", "Missing or insufficient permissions."),
    );
    expect(result?.properties?.firebase_code).toBe("permission-denied");
  });

  it("stamps fingerprint and warning on a live map_webgl_context_lost capture", () => {
    writeAnalyticsConsent("denied");
    const capture: CaptureResult = {
      uuid: "test-uuid",
      event: "$exception",
      properties: {
        map_webgl_context_lost: true,
        $exception_level: "error",
        $exception_list: [
          {
            type: "Error",
            value: "map_webgl_context_lost",
            mechanism: { handled: true, synthetic: false, type: "generic" },
          },
        ],
      },
    };
    const result = posthogBeforeSend(capture, () => 0.99);
    expect(result).not.toBeNull();
    expect(result?.properties.$exception_fingerprint).toBe("map_webgl_context_lost");
    expect(result?.properties.$exception_level).toBe("warning");
  });

  it("drops product events when consent is unset", () => {
    const capture: CaptureResult = {
      uuid: "test-uuid",
      event: "session_created",
      properties: {},
    };
    expect(posthogBeforeSend(capture)).toBeNull();
  });
});
