import assert from "node:assert/strict";
import test from "node:test";
import { patchPosthogIssueStatus } from "../../incident/posthogIssueStatus.mjs";

const ISSUE_URL = "https://eu.posthog.com/api/projects/232295/error_tracking/issues/iss-1/";

function recordingFetch(response) {
  const calls = [];
  const fetch = async (url, init, timeoutMs) => {
    calls.push({ url, init, timeoutMs });
    return typeof response === "function" ? response() : response;
  };
  return { fetch, calls };
}

test("patchPosthogIssueStatus PATCHes suppressed, resolved, and active on the EU issue", async () => {
  for (const status of ["suppressed", "resolved", "active"]) {
    const { fetch, calls } = recordingFetch({ ok: true, status: 200, json: async () => ({}) });
    await patchPosthogIssueStatus({ fetch, apiKey: "phx_test", issueId: "iss-1", status });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, ISSUE_URL);
    assert.equal(calls[0].timeoutMs, 2_000);
    assert.equal(calls[0].init.method, "PATCH");
    assert.equal(calls[0].init.headers.Authorization, "Bearer phx_test");
    assert.equal(calls[0].init.headers["Content-Type"], "application/json");
    assert.equal(calls[0].init.body, JSON.stringify({ status }));
  }
});

test("patchPosthogIssueStatus rejects unknown status without calling fetch", async () => {
  const { fetch, calls } = recordingFetch({ ok: true, status: 200, json: async () => ({}) });
  await assert.rejects(
    () =>
      patchPosthogIssueStatus({
        fetch,
        apiKey: "phx_test",
        issueId: "iss-1",
        status: "archived",
      }),
    (error) => error instanceof Error && error.message === "POSTHOG_ISSUE_STATUS_INVALID",
  );
  assert.equal(calls.length, 0);
});

test("patchPosthogIssueStatus surfaces non-OK HTTP status", async () => {
  const { fetch } = recordingFetch({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(
    () =>
      patchPosthogIssueStatus({
        fetch,
        apiKey: "phx_test",
        issueId: "iss-1",
        status: "suppressed",
      }),
    (error) => error instanceof Error && error.status === 403,
  );
});

test("patchPosthogIssueStatus rejects an empty api key before fetch", async () => {
  const { fetch, calls } = recordingFetch({ ok: true, status: 200, json: async () => ({}) });
  await assert.rejects(
    () => patchPosthogIssueStatus({ fetch, apiKey: "", issueId: "iss-1", status: "resolved" }),
    (error) => error instanceof Error && error.message === "POSTHOG_SYNC_MISCONFIGURED",
  );
  assert.equal(calls.length, 0);
});
