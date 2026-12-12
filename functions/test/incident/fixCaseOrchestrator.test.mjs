import assert from "node:assert/strict";
import test from "node:test";
import { maybeEnqueueFixCaseCode } from "../../incident/fixCaseOrchestrator.mjs";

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
