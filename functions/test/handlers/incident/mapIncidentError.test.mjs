import assert from "node:assert/strict";
import test from "node:test";
import { HttpsError } from "firebase-functions/v2/https";
import { mapIncidentError } from "../../../handlers/incident/shared.mjs";
import {
  POSTHOG_ISSUE_PATCH_FAILED,
  POSTHOG_SYNC_MISCONFIGURED,
} from "../../../incident/posthogIssueStatus.mjs";
import { SESSION_OPS_AGENT_FAILED } from "../../../incident/supportAgentTurn.mjs";

test("mapIncidentError maps PostHog sync misconfig to failed-precondition", () => {
  assert.throws(
    () => mapIncidentError(new Error(POSTHOG_SYNC_MISCONFIGURED)),
    (error) => {
      assert.ok(error instanceof HttpsError);
      assert.equal(error.code, "failed-precondition");
      assert.match(error.message, /PostHog sync/i);
      return true;
    },
  );
});

test("mapIncidentError maps PostHog PATCH failure to failed-precondition", () => {
  assert.throws(
    () => mapIncidentError(new Error(`${POSTHOG_ISSUE_PATCH_FAILED}:403`)),
    (error) => {
      assert.ok(error instanceof HttpsError);
      assert.equal(error.code, "failed-precondition");
      assert.match(error.message, /PostHog issue status/i);
      return true;
    },
  );
});

test("mapIncidentError maps agent failure to support-agent unavailable", () => {
  assert.throws(
    () => mapIncidentError(new Error(SESSION_OPS_AGENT_FAILED)),
    (error) => {
      assert.ok(error instanceof HttpsError);
      assert.equal(error.code, "internal");
      assert.equal(error.message, "Support agent is temporarily unavailable.");
      return true;
    },
  );
});

test("mapIncidentError rethrows existing HttpsError unchanged", () => {
  const original = new HttpsError("permission-denied", "Nope.");
  assert.throws(
    () => mapIncidentError(original),
    (error) => error === original,
  );
});
