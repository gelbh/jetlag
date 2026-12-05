import { describe, expect, it } from "vitest";
import type { IncidentDiagnostics, IncidentRecord } from "./incidentTypes";
import {
  buildPosthogAlertTriagePrompt,
  POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY,
} from "./posthogAlertTriagePrompt";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");

function diagnostics(overrides: Partial<IncidentDiagnostics> = {}): IncidentDiagnostics {
  return {
    appVersion: "unknown",
    route: "posthog",
    sessionId: null,
    sessionCode: null,
    playerRole: null,
    uid: null,
    userAgent: "",
    platform: "web",
    online: true,
    visibilityState: "n/a",
    lastClientErrors: [],
    recentOps: [],
    reportedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function incident(overrides: Partial<IncidentRecord> = {}): IncidentRecord {
  return {
    id: "posthog-iss-1",
    status: "open",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    sessionId: null,
    sessionCode: null,
    reporterUid: null,
    reporterRole: null,
    playerNote: "PostHog alert: TypeError",
    diagnostics: diagnostics(),
    adminPrompt: "## Incident report",
    posthogIssue: {
      id: "iss-1",
      name: "TypeError",
      url: "https://eu.posthog.com/project/232295/error_tracking/iss-1",
      description: "Cannot read lat",
      firstSeen: "2026-11-01T00:00:00.000Z",
      lastSeen: "2026-12-01T00:00:00.000Z",
      occurrences: 12,
    },
    ...overrides,
  };
}

describe("buildPosthogAlertTriagePrompt", () => {
  it("returns the empty sentinel when there are no open PostHog alerts", () => {
    expect(buildPosthogAlertTriagePrompt([])).toBe(POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY);
    expect(
      buildPosthogAlertTriagePrompt([
        incident({ status: "resolved" }),
        incident({ id: "player-1", posthogIssue: undefined }),
      ]),
    ).toBe(POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY);
  });

  it("includes open PostHog alerts with description and skips closed ones", () => {
    const text = buildPosthogAlertTriagePrompt(
      [
        incident(),
        incident({ id: "posthog-iss-2", status: "dismissed" }),
        incident({
          id: "posthog-iss-3",
          posthogIssue: {
            id: "iss-3",
            name: "FirebaseError",
            url: null,
            description: null,
            occurrences: null,
          },
        }),
      ],
      { nowMs: NOW },
    );
    expect(text).toContain("posthog-iss-1");
    expect(text).toContain("Cannot read lat");
    expect(text).toContain("12");
    expect(text).toContain("4d ago");
    expect(text).toContain("posthog-iss-3");
    expect(text).not.toContain("posthog-iss-2");
  });
});
