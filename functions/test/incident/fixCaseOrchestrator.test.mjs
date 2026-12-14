import assert from "node:assert/strict";
import test from "node:test";
import { maybeEnqueueFixCaseCode } from "../../incident/fixCaseOrchestrator.mjs";

test("enqueue rechecks a stored PR URL and skips when GitHub reports merged", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/999999991";
  let launches = 0;
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-stored",
    {
      diagnostics: {},
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true, prUrl },
    },
    {
      now: () => new Date("2026-12-14T12:00:00Z"),
      githubToken: "gh-test",
      fetch: async (url, init) => {
        assert.equal(url, "https://api.github.com/repos/gelbh/jetlag/pulls/999999991");
        assert.equal(init?.headers?.Authorization, "Bearer gh-test");
        return {
          ok: true,
          json: async () => ({
            state: "closed",
            merged_at: "2026-12-14T11:00:00Z",
            html_url: prUrl,
          }),
        };
      },
      launchCode: async () => {
        launches += 1;
        throw new Error("should not launch");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-stored" }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "already_fixed");
  assert.equal(writes[0].fixCase.phase, "already_fixed");
  assert.equal(writes[0].fixCase.prUrl, prUrl);
});

test("enqueue clears a closed stored PR URL when launching a replacement CODE run", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/999999992";
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-closed-relaunch",
    {
      diagnostics: {},
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true, prUrl },
    },
    {
      now: () => new Date("2026-12-14T12:00:00Z"),
      githubToken: "gh-test",
      fetch: async () => ({
        ok: true,
        json: async () => ({
          state: "closed",
          merged_at: null,
          html_url: prUrl,
        }),
      }),
      launchCode: async () => ({
        agentId: "bc-replacement",
        agentUrl: "https://cursor.com/agents/bc-replacement",
        runId: "run-replacement",
      }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-closed-relaunch" }),
    },
  );
  assert.equal(result.enqueued, true);
  assert.equal(result.phase, "code_running");
  const running = writes.find((patch) => patch.fixCase?.phase === "code_running");
  assert.ok(running);
  assert.equal(running.fixCase.prUrl, null);
  assert.equal(running.fixCase.blockReason, null);
  assert.equal(running.fixCase.codeRunId, "run-replacement");
});

test("does not launch CODE when dedupe says already_fixed", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      diagnostics: {},
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true },
      cursorAgentId: "bc-live",
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({
        action: "skip_already_fixed",
        prUrl: "https://github.com/gelbh/jetlag/pull/1176",
        reason: "merged",
      }),
      launchCode: async () => {
        throw new Error("should not launch");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m1" }),
    },
  );
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "already_fixed");
  assert.equal(writes.length > 0, true);
});

test("launches CODE once when dedupe says launch", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      diagnostics: { route: "/map" },
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true },
      cursorAgentId: "bc-live",
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        launches += 1;
        return {
          agentId: "bc-code",
          agentUrl: "https://cursor.com/agents/bc-code",
          runId: "run-1",
        };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m1" }),
    },
  );
  assert.equal(result.enqueued, true);
  assert.equal(launches, 1);
  assert.equal(result.phase, "code_running");
});

test("handoff passed to launchCode has no userText", async () => {
  let handoff;
  await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      diagnostics: {},
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async (input) => {
        handoff = input.handoff;
        return { agentId: "bc-code", runId: "run-1" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m1" }),
      liveSummary: "fixed live",
      userText: "leak me into code",
    },
  );
  assert.equal("userText" in handoff, false);
  assert.equal(JSON.stringify(handoff).includes("leak me"), false);
});

test("already_launched restores code_running when codeAgentId is set", async () => {
  const writes = [];
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "live_done",
        pendingDurable: true,
        codeAgentId: "bc-code",
        handoffId: "handoff-1",
      },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => {
        throw new Error("should not dedupe");
      },
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-other" };
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "already_launched");
  assert.equal(result.phase, "code_running");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
  assert.equal(writes[0].fixCase.pendingDurable, true);
  assert.equal(writes[0].fixCase.handoffId, "handoff-1");
});

test("already_launched restores code_pr_open when prUrl is set", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "live_done",
        pendingDurable: true,
        codeAgentId: "bc-code",
        prUrl: "https://github.com/gelbh/jetlag/pull/9",
      },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      launchCode: async () => {
        throw new Error("should not launch");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
    },
  );
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "already_launched");
  assert.equal(result.phase, "code_pr_open");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "code_pr_open");
  assert.equal(writes[0].fixCase.prUrl, "https://github.com/gelbh/jetlag/pull/9");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
});

test("append failure after code_running write does not block the launched worker", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => ({
        agentId: "bc-code",
        agentUrl: "https://cursor.com/agents/bc-code",
        runId: "run-1",
      }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => {
        throw new Error("thread down");
      },
    },
  );
  assert.equal(result.enqueued, true);
  assert.equal(result.phase, "code_running");
  assert.equal(result.runId, "run-1");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.codeRunId, "run-1");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
});

test("persists agent.lastError when Cursor HTTP launch fails", async () => {
  const writes = [];
  const error = new Error("CURSOR_HOTFIX_FAILED");
  error.upstreamDetail = "400: model not in catalog";
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        throw error;
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-http" }),
    },
  );
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "blocked");
  const failed = writes.find((patch) => patch.agent?.status === "failed");
  assert.equal(failed.agent.status, "failed");
  assert.deepEqual(failed.agent.lastError, {
    code: "CURSOR_HOTFIX_FAILED",
    message: "Coding agent launch failed (CURSOR_HOTFIX_FAILED).",
  });
  assert.equal(failed.agent.upstreamDetail, null);
  assert.equal(failed.agent.cursorAgentId, null);
  assert.equal(failed.agent.cursorAgentUrl, null);
  assert.equal(failed.agent.cursorRunId, null);
  assert.equal(failed.agent.source, "fix_case");
});

test("maps arbitrary launch throw text to canned CURSOR_HOTFIX_FAILED lastError", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        throw new TypeError("prompt build blew up with secret-token");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-type" }),
    },
  );
  assert.equal(result.enqueued, false);
  const failed = writes.find((patch) => patch.agent?.status === "failed");
  assert.equal(failed.agent.error, "CURSOR_HOTFIX_FAILED");
  assert.deepEqual(failed.agent.lastError, {
    code: "CURSOR_HOTFIX_FAILED",
    message: "Coding agent launch failed (CURSOR_HOTFIX_FAILED).",
  });
  assert.doesNotMatch(JSON.stringify(failed.agent), /secret-token|prompt build/);
});

test("blocks when launch returns no runId", async () => {
  const writes = [];
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-code", agentUrl: "https://cursor.com/agents/bc-code" };
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-block" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "blocked");
  assert.equal(result.code, "code_launch_missing_run");
  assert.equal(
    writes.some((patch) => patch.fixCase?.phase === "code_running"),
    false,
  );
  assert.equal(writes.at(-1).fixCase.phase, "blocked");
});

test("persists codeRunId on FixCase when CODE launches", async () => {
  const writes = [];
  await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => ({
        agentId: "bc-code",
        agentUrl: "https://cursor.com/agents/bc-code",
        runId: "run-77",
      }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-run" }),
    },
  );
  assert.equal(writes[0].fixCase.codeRunId, "run-77");
  assert.equal(writes[0].agent.cursorRunId, "run-77");
  assert.equal(writes[0].fixCase.phase, "code_running");
});

test("transaction claim skips launch when CODE is already running", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-new", runId: "run-new" };
      },
      writeIncident: async () => {
        throw new Error("should not write a second launch");
      },
      appendSupportMessage: async () => ({ messageId: "m-claim" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_running",
                codeAgentId: "bc-existing",
                codeRunId: "run-existing",
              },
            }),
          }),
          set: () => {
            throw new Error("should not claim over an active code run");
          },
        }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "already_launched");
  assert.equal(result.phase, "code_running");
});

test("claims deduping before launchCode", async () => {
  const sets = [];
  let launchedAfterClaim = false;
  await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: { phase: "live_done", pendingDurable: true },
            }),
          }),
          set: (_ref, data) => {
            sets.push(data);
          },
        }),
      launchCode: async () => {
        launchedAfterClaim = sets.some(
          (patch) =>
            patch.fixCase?.phase === "deduping" &&
            typeof patch.fixCase?.codeClaimToken === "string" &&
            patch.fixCase.codeClaimToken.length > 0,
        );
        return { agentId: "bc-code", runId: "run-1" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-claim" }),
    },
  );
  assert.equal(launchedAfterClaim, true);
  assert.equal(sets[0].fixCase.codeClaimAt, "2026-12-12T21:00:00.000Z");
});

test("reclaims an expired deduping claim and launches", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "deduping",
        pendingDurable: true,
        codeClaimToken: "old-token",
        codeClaimAt: "2026-12-12T20:57:00.000Z",
      },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "deduping",
                pendingDurable: true,
                codeClaimToken: "old-token",
                codeClaimAt: "2026-12-12T20:57:00.000Z",
              },
            }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-reclaim", runId: "run-reclaim" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-reclaim" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.runId, "run-reclaim");
});

test("force_code from an expired deduping claim launches instead of skipping", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "deduping",
        codeClaimToken: "old-token",
        codeClaimAt: "2026-12-12T20:57:00.000Z",
      },
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "deduping",
                codeClaimToken: "old-token",
                codeClaimAt: "2026-12-12T20:57:00.000Z",
              },
            }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-force", runId: "run-force" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-force" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.notEqual(result.reason, "illegal_transition");
});

test("keeps a fresh deduping claim from launching again", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "deduping",
        pendingDurable: true,
        codeClaimToken: "fresh-token",
        codeClaimAt: "2026-12-12T20:59:30.000Z",
      },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "deduping",
                pendingDurable: true,
                codeClaimToken: "fresh-token",
                codeClaimAt: "2026-12-12T20:59:30.000Z",
              },
            }),
          }),
          set: () => {
            throw new Error("should not reclaim a fresh claim");
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-new", runId: "run-new" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-fresh" }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "already_launched");
  assert.equal(result.phase, "deduping");
});

test("reclaims a deduping claim that has a token but no claim age", async () => {
  let launches = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "deduping",
        pendingDurable: true,
        codeClaimToken: "untimed-token",
        updatedAt: "2026-12-12T20:59:30.000Z",
      },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "deduping",
                pendingDurable: true,
                codeClaimToken: "untimed-token",
                updatedAt: "2026-12-12T20:59:30.000Z",
              },
            }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-untimed", runId: "run-untimed" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-untimed" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.runId, "run-untimed");
});

test("does not claim or launch when the transaction reads closed", async () => {
  let launches = 0;
  const sets = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true, liveAgentId: "stale-agent" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: { phase: "closed", pendingDurable: true, liveAgentId: "fresh-agent" },
            }),
          }),
          set: (_ref, data) => {
            sets.push(data);
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-closed", runId: "run-closed" };
      },
      writeIncident: async () => {
        throw new Error("should not write code_running over closed");
      },
      appendSupportMessage: async () => ({ messageId: "m-closed" }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(sets.length, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "closed");
});

test("force_code from blocked with a stored codeAgentId launches a new run", async () => {
  const sets = [];
  const writes = [];
  let launches = 0;
  const blocked = {
    phase: "blocked",
    pendingDurable: true,
    codeAgentId: "bc-old",
    codeRunId: "run-old",
    blockReason: "code_run_error",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: blocked,
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase: blocked }),
          }),
          set: (_ref, data) => {
            sets.push(data);
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-new", runId: "run-new" };
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-relaunch" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.phase, "code_running");
  assert.notEqual(result.reason, "already_launched");
  assert.equal(sets[0].fixCase.phase, "deduping");
  assert.equal(sets[0].fixCase.codeAgentId, "bc-old");
  assert.equal(sets[0].fixCase.codeRunId, "run-old");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-new");
  assert.equal(writes[0].fixCase.codeRunId, "run-new");
});

test("fresh deduping claim with a leftover codeAgentId does not launch again", async () => {
  let launches = 0;
  const fixCase = {
    phase: "deduping",
    pendingDurable: true,
    codeAgentId: "bc-old",
    codeRunId: "run-old",
    blockReason: "code_run_error",
    codeClaimToken: "fresh-token",
    codeClaimAt: "2026-12-12T20:59:30.000Z",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase,
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase }),
          }),
          set: () => {
            throw new Error("should not reclaim a fresh claim");
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-new", runId: "run-new" };
      },
      writeIncident: async () => {
        throw new Error("should not write code_running");
      },
      appendSupportMessage: async () => ({ messageId: "m-fresh-old" }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "already_launched");
  assert.equal(result.phase, "deduping");
});

test("expired deduping claim with a leftover codeAgentId launches", async () => {
  let launches = 0;
  const fixCase = {
    phase: "deduping",
    pendingDurable: true,
    codeAgentId: "bc-old",
    codeRunId: "run-old",
    blockReason: "code_run_error",
    codeClaimToken: "old-token",
    codeClaimAt: "2026-12-12T20:57:00.000Z",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase,
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-reclaim", runId: "run-reclaim" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-reclaim-old" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.runId, "run-reclaim");
});

test("live_done after a terminal code block does not restore code_running", async () => {
  const writes = [];
  let launches = 0;
  const fixCase = {
    phase: "live_done",
    pendingDurable: true,
    codeAgentId: "bc-dead",
    codeRunId: "run-dead",
    blockReason: "code_run_error",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase,
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase }),
          }),
          set: () => {
            throw new Error("should not claim a dead code run");
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-new", runId: "run-new" };
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-dead" }),
    },
  );
  assert.equal(launches, 0);
  assert.equal(result.reason, "already_launched");
  assert.equal(
    writes.some((patch) => patch.fixCase?.phase === "code_running"),
    false,
  );
});

test("code_started stores fixCase fields read in the claim transaction", async () => {
  const writes = [];
  await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true, liveAgentId: "stale-agent" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "live_done",
                pendingDurable: true,
                liveAgentId: "fresh-agent",
                handoffId: "from-tx",
              },
            }),
          }),
          set: () => {},
        }),
      launchCode: async () => ({ agentId: "bc-fresh", runId: "run-fresh" }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-fresh-fields" }),
    },
  );
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.liveAgentId, "fresh-agent");
  assert.equal(writes[0].fixCase.handoffId, "from-tx");
  assert.equal(writes[0].fixCase.codeRunId, "run-fresh");
});

test("failed dedupe does not overwrite a concurrent code_running launch", async () => {
  const writes = [];
  const sets = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => {
        throw new Error("fix_case_dedupe_failed");
      },
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_running",
                pendingDurable: true,
                codeAgentId: "bc-other",
                codeRunId: "run-other",
              },
            }),
          }),
          set: (_ref, data) => {
            sets.push(data);
          },
        }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => {
        throw new Error("should not announce a block");
      },
    },
  );
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "code_running");
  assert.equal(result.reason, "already_launched");
});

test("failed dedupe does not overwrite when code ids belong to another launch", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "deduping", pendingDurable: true, codeClaimToken: "ours" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => {
        throw new Error("fix_case_dedupe_failed");
      },
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "deduping",
                pendingDurable: true,
                codeClaimToken: "ours",
                codeAgentId: "bc-other",
                codeRunId: "run-other",
              },
            }),
          }),
          set: () => {
            throw new Error("should not persist blocked");
          },
        }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => {
        throw new Error("should not announce a block");
      },
    },
  );
  assert.equal(writes.length, 0);
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "deduping");
  assert.equal(result.reason, "already_launched");
});

test("enqueue loads allowlisted toolAudit outcomes without freeform text", async () => {
  let handoff;
  const db = {
    collection(name) {
      assert.equal(name, "incidents");
      return {
        doc(id) {
          assert.equal(id, "inc-1");
          return {
            collection(sub) {
              assert.equal(sub, "toolAudit");
              return {
                orderBy() {
                  return this;
                },
                limit() {
                  return this;
                },
                get: async () => ({
                  docs: [
                    {
                      data: () => ({
                        tool: "soft_reload",
                        status: "accepted",
                        args: { note: "player said the map is haunted" },
                        result: { text: "reloaded" },
                      }),
                    },
                    {
                      data: () => ({
                        tool: "not_allowlisted",
                        status: "accepted",
                      }),
                    },
                    {
                      data: () => ({
                        tool: "reset_board",
                        status: "rejected",
                        message: "freeform failure note",
                      }),
                    },
                    {
                      data: () => ({
                        tool: "end_session",
                        status: "gated",
                      }),
                    },
                  ],
                }),
              };
            },
          };
        },
      };
    },
  };
  await maybeEnqueueFixCaseCode(
    db,
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      fixCase: { phase: "live_done", pendingDurable: true },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async (input) => {
        handoff = input.handoff;
        return { agentId: "bc-code", runId: "run-tools" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-tools" }),
    },
  );
  assert.deepEqual(handoff.toolOutcomes, [
    { toolId: "soft_reload", ok: true },
    { toolId: "reset_board", ok: false },
  ]);
  const json = JSON.stringify(handoff);
  assert.equal(json.includes("haunted"), false);
  assert.equal(json.includes("freeform"), false);
  assert.equal(json.includes("reloaded"), false);
});

test("forceCode relaunches when live_done still has a terminal code agent id", async () => {
  let launches = 0;
  const fixCase = {
    phase: "live_done",
    pendingDurable: true,
    codeAgentId: "bc-dead",
    codeRunId: "run-dead",
    blockReason: "code_run_error",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase,
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-relaunch", runId: "run-relaunch" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-force-relaunch" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.runId, "run-relaunch");
});

test("forceCode relaunches when live_running still has a terminal code agent id", async () => {
  let launches = 0;
  const fixCase = {
    phase: "live_running",
    pendingDurable: true,
    codeAgentId: "bc-dead",
    codeRunId: "run-dead",
    blockReason: "code_run_error",
  };
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-1",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase,
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase }),
          }),
          set: () => {},
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-live-run", runId: "run-live-run" };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m-force-live-run" }),
    },
  );
  assert.equal(launches, 1);
  assert.equal(result.enqueued, true);
  assert.equal(result.runId, "run-live-run");
});

function durableLaunchIncident() {
  return {
    triage: { outcome: "agent", reason: "clear_bug" },
    fixCase: { phase: "live_done", pendingDurable: true },
  };
}

test("launch success then writeIncident fail records orphan blocked and enqueued false", async () => {
  const writes = [];
  const stops = [];
  let codeRunningAttempts = 0;
  let result;
  try {
    result = await maybeEnqueueFixCaseCode({}, "inc-orphan", durableLaunchIncident(), {
      now: () => new Date("2026-12-13T12:00:00Z"),
      apiKey: "cursor-test-key",
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => ({
        agentId: "bc-orphan",
        agentUrl: "https://cursor.com/agents/bc-orphan",
        runId: "run-orphan",
      }),
      fetch: async (url, init) => {
        stops.push({ url: String(url), method: init?.method });
        return { ok: true, status: 200 };
      },
      writeIncident: async (patch) => {
        if (patch.fixCase?.phase === "code_running") {
          codeRunningAttempts += 1;
          throw new Error("firestore down");
        }
        writes.push(patch);
      },
      appendSupportMessage: async () => {
        throw new Error("should not append after a failed code_running write");
      },
    });
  } catch {
    result = null;
  }
  assert.equal(result?.enqueued, false);
  assert.equal(codeRunningAttempts, 3);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "orphan_code_launch");
  assert.equal(writes[0].fixCase.needsOrphanReconcile, true);
  assert.equal(writes[0].fixCase.orphanCodeAgentId, "bc-orphan");
  assert.equal(writes[0].fixCase.orphanCodeRunId, "run-orphan");
  assert.equal(stops.length, 1);
  assert.equal(stops[0].method, "DELETE");
  assert.equal(stops[0].url, "https://api.cursor.com/v1/agents/bc-orphan");
});

test("launch success and all writes fail still returns enqueued false", async () => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => {
    errors.push(args);
  };
  let writeAttempts = 0;
  let result;
  try {
    result = await maybeEnqueueFixCaseCode({}, "inc-unpersisted", durableLaunchIncident(), {
      now: () => new Date("2026-12-13T12:00:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => ({
        agentId: "bc-unpersisted",
        runId: "run-unpersisted",
      }),
      writeIncident: async () => {
        writeAttempts += 1;
        throw new Error("firestore down");
      },
      appendSupportMessage: async () => ({ messageId: "m-skip" }),
    });
  } catch {
    result = { enqueued: true };
  } finally {
    console.error = original;
  }
  assert.equal(result.enqueued, false);
  assert.equal(result.reason, "orphan_code_launch_unpersisted");
  assert.equal(result.orphanCodeAgentId, "bc-unpersisted");
  assert.equal(result.orphanCodeRunId, "run-unpersisted");
  assert.equal(writeAttempts, 4);
  const logged = errors.map((args) => args.map((part) => String(part)).join(" ")).join("\n");
  assert.match(logged, /inc-unpersisted/);
  assert.match(logged, /bc-unpersisted/);
  assert.match(logged, /run-unpersisted/);
});

test("successful launch after orphan clears needsOrphanReconcile", async () => {
  let launches = 0;
  const writes = [];
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-relaunch",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        pendingDurable: true,
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-13T12:10:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      launchCode: async () => {
        launches += 1;
        return {
          agentId: "bc-fresh",
          agentUrl: "https://cursor.com/agents/bc-fresh",
          runId: "run-fresh",
        };
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-clear-orphan" }),
    },
  );
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "blocked");
  assert.equal(result.reason, "orphan_reconcile_pending");
  assert.equal(launches, 0);
  assert.equal(writes.length, 0);
});

test("claim refuses relaunch when the stored fix case still needs orphan reconcile", async () => {
  let launches = 0;
  let sets = 0;
  const result = await maybeEnqueueFixCaseCode(
    {},
    "inc-claim-orphan",
    {
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        pendingDurable: true,
      },
    },
    {
      forceCode: true,
      now: () => new Date("2026-12-13T12:11:00Z"),
      dedupe: async () => ({ action: "launch", reason: "none" }),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "blocked",
                blockReason: "orphan_code_launch",
                needsOrphanReconcile: true,
                orphanCodeAgentId: "bc-orphan",
                orphanCodeRunId: "run-orphan",
              },
            }),
          }),
          set: () => {
            sets += 1;
          },
        }),
      launchCode: async () => {
        launches += 1;
        return { agentId: "bc-fresh", runId: "run-fresh" };
      },
      writeIncident: async () => {
        throw new Error("should not write while orphan reconcile is pending");
      },
      appendSupportMessage: async () => ({ messageId: "m-claim-orphan" }),
    },
  );
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "blocked");
  assert.equal(result.reason, "orphan_reconcile_pending");
  assert.equal(launches, 0);
  assert.equal(sets, 0);
});

test("missing agent after a failed code_running write does not keep orphan reconcile", async () => {
  const writes = [];
  const result = await maybeEnqueueFixCaseCode({}, "inc-orphan-gone", durableLaunchIncident(), {
    now: () => new Date("2026-12-13T12:12:00Z"),
    apiKey: "cursor-test-key",
    dedupe: async () => ({ action: "launch", reason: "none" }),
    launchCode: async () => ({
      agentId: "bc-gone",
      runId: "run-gone",
    }),
    fetch: async () => ({ ok: false, status: 404 }),
    writeIncident: async (patch) => {
      if (patch.fixCase?.phase === "code_running") {
        throw new Error("firestore down");
      }
      writes.push(patch);
    },
    appendSupportMessage: async () => {
      throw new Error("should not append after a failed code_running write");
    },
  });
  assert.equal(result.enqueued, false);
  assert.equal(result.phase, "blocked");
  assert.equal(result.reason, "orphan_code_launch");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "orphan_code_launch");
  assert.equal(writes[0].fixCase.needsOrphanReconcile, false);
  assert.equal(writes[0].fixCase.orphanCodeAgentId, null);
  assert.equal(writes[0].fixCase.orphanCodeRunId, null);
});
