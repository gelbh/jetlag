import assert from "node:assert/strict";
import test from "node:test";
import {
  TRIAGE_OUTCOME_AGENT,
  TRIAGE_OUTCOME_HUMAN,
  triageIncidentDiagnostics,
} from "../../incident/incidentTriage.mjs";

test("triageIncidentDiagnostics returns agent for TypeError", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [
      {
        name: "TypeError",
        message: "x.map is not a function",
        at: "2026-07-25T12:00:00.000Z",
      },
    ],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_AGENT);
  assert.equal(result.reason, "client_exception");
  assert.equal(result.matchedErrorName, "TypeError");
});

test("triageIncidentDiagnostics returns agent when posthogExceptionId present", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [
      {
        name: "Error",
        message: "something odd",
        at: "2026-07-25T12:00:00.000Z",
        posthogExceptionId: "abc123",
      },
    ],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_AGENT);
  assert.equal(result.reason, "posthog_exception");
});

test("triageIncidentDiagnostics dual-reads legacy sentryEventId as posthog_exception", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [
      {
        name: "Error",
        message: "legacy id",
        at: "2026-07-25T12:00:00.000Z",
        sentryEventId: "legacy-evt",
      },
    ],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_AGENT);
  assert.equal(result.reason, "posthog_exception");
});

test("triageIncidentDiagnostics returns human without clear bug signals", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [{ name: "Boom", message: "map felt stuck", at: "2026-07-25T12:00:00.000Z" }],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_HUMAN);
  assert.equal(result.reason, "no_clear_bug_signal");
});

test("triageIncidentDiagnostics returns human when errors empty", () => {
  const result = triageIncidentDiagnostics({ lastClientErrors: [] });
  assert.equal(result.outcome, TRIAGE_OUTCOME_HUMAN);
});

test("triageIncidentDiagnostics returns human when the only errors are known noise", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [
      {
        name: "TypeError",
        message:
          "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
        at: "2026-10-17T15:27:38.560Z",
      },
    ],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_HUMAN);
  assert.equal(result.reason, "no_clear_bug_signal");
});

test("triageIncidentDiagnostics still returns agent when a real error sits beside noise", () => {
  const result = triageIncidentDiagnostics({
    lastClientErrors: [
      {
        name: "TypeError",
        message:
          "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
        at: "2026-10-17T15:27:38.560Z",
      },
      {
        name: "TypeError",
        message: "x.map is not a function",
        at: "2026-10-17T15:27:40.000Z",
      },
    ],
  });
  assert.equal(result.outcome, TRIAGE_OUTCOME_AGENT);
  assert.equal(result.reason, "client_exception");
});
