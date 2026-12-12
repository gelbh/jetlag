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
