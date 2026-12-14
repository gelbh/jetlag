import { describe, expect, it } from "vitest";
import { deserializeIncidentFromFirestore } from "./firestoreIncidents";

const base = {
  status: "open",
  diagnostics: { appVersion: "unknown", route: "posthog", lastClientErrors: [], recentOps: [] },
};

describe("deserializeIncidentFromFirestore posthogIssue", () => {
  it("keeps a PostHog issue with an https link", () => {
    const record = deserializeIncidentFromFirestore("posthog-iss-1", {
      ...base,
      posthogIssue: { id: "iss-1", name: "TypeError", url: "https://eu.posthog.com/project/1/x" },
    });
    expect(record?.posthogIssue).toEqual({
      id: "iss-1",
      name: "TypeError",
      url: "https://eu.posthog.com/project/1/x",
    });
  });

  it("keeps enrich fields, including explicit nulls", () => {
    const record = deserializeIncidentFromFirestore("posthog-iss-enrich", {
      ...base,
      posthogIssue: {
        id: "iss-1",
        name: "TypeError",
        url: "https://eu.posthog.com/project/1/x",
        description: "Cannot read properties of undefined (reading 'lat')",
        firstSeen: "2026-10-01T00:00:00.000Z",
        lastSeen: "2026-10-11T11:59:00.000Z",
        occurrences: 12,
      },
    });
    expect(record?.posthogIssue).toEqual({
      id: "iss-1",
      name: "TypeError",
      url: "https://eu.posthog.com/project/1/x",
      description: "Cannot read properties of undefined (reading 'lat')",
      firstSeen: "2026-10-01T00:00:00.000Z",
      lastSeen: "2026-10-11T11:59:00.000Z",
      occurrences: 12,
    });

    const nulled = deserializeIncidentFromFirestore("posthog-iss-null", {
      ...base,
      posthogIssue: {
        id: "iss-1",
        name: "TypeError",
        url: null,
        description: null,
        firstSeen: null,
        lastSeen: null,
        occurrences: null,
      },
    });
    expect(nulled?.posthogIssue).toEqual({
      id: "iss-1",
      name: "TypeError",
      url: null,
      description: null,
      firstSeen: null,
      lastSeen: null,
      occurrences: null,
    });
  });

  it("drops non-https links and malformed issues", () => {
    expect(
      deserializeIncidentFromFirestore("a", {
        ...base,
        posthogIssue: { id: "iss-1", name: "TypeError", url: "javascript:alert(1)" },
      })?.posthogIssue,
    ).toEqual({ id: "iss-1", name: "TypeError", url: null });
    expect(
      deserializeIncidentFromFirestore("b", { ...base, posthogIssue: { name: 1 } })?.posthogIssue,
    ).toBeUndefined();
  });
});

describe("deserializeIncidentFromFirestore coding agent", () => {
  it("keeps upstream detail on a failed agent", () => {
    const record = deserializeIncidentFromFirestore(
      "inc-1",
      {
        ...base,
        agent: {
          status: "failed",
          error: "CURSOR_HOTFIX_FAILED",
          upstreamDetail: "400: invalid_model",
        },
      },
      { includeCodingAgent: true },
    );

    expect(record?.agent?.upstreamDetail).toBe("400: invalid_model");
  });

  it("keeps lastError on a failed agent", () => {
    const record = deserializeIncidentFromFirestore(
      "inc-1",
      {
        ...base,
        agent: {
          status: "failed",
          lastError: { code: "CURSOR_HOTFIX_FAILED", message: "400: model not in catalog" },
        },
      },
      { includeCodingAgent: true },
    );

    expect(record?.agent?.lastError).toEqual({
      code: "CURSOR_HOTFIX_FAILED",
      message: "400: model not in catalog",
    });
  });
});
