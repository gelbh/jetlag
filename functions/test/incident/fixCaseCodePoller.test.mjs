import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  finalizeFixCaseCodeRunIfReady,
  pollFixCaseCodeRuns,
} from "../../incident/fixCaseCodePoller.mjs";

test("records prUrl and code_pr_open when CODE run finished with PR", async () => {
  const writes = [];
  const messages = [];
  const result = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        text: "Opened PR",
        prUrl: "https://github.com/gelbh/jetlag/pull/1180",
      }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async (msg) => {
        messages.push(msg);
        return { messageId: "m2" };
      },
    },
  );
  assert.equal(result.handled, true);
  assert.equal(writes[0].fixCase.phase, "code_pr_open");
  assert.match(writes[0].fixCase.prUrl, /1180/);
  assert.equal(
    messages.some((m) => /1180/.test(m.text)),
    true,
  );
});

test("reads prUrl from git.branches when top-level prUrl is missing", async () => {
  const writes = [];
  const result = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        text: "Opened PR",
        raw: {
          git: {
            branches: [{ prUrl: "https://github.com/gelbh/jetlag/pull/1181" }],
          },
        },
      }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m3" }),
    },
  );
  assert.equal(result.handled, true);
  assert.equal(writes[0].fixCase.phase, "code_pr_open");
  assert.match(writes[0].fixCase.prUrl, /1181/);
});

test("blocks when a finished CODE run has no pull request", async () => {
  const writes = [];
  const messages = [];
  const result = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({ status: "FINISHED", text: "No PR" }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async (msg) => {
        messages.push(msg);
        return { messageId: "m4" };
      },
    },
  );
  assert.equal(result.handled, true);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "code_finished_without_pr");
  assert.equal(messages.length, 1);
  assert.equal(/1180|pull\/\d+/.test(messages[0].text), false);
});

test("blocks when a CODE run ends in error, expiry, or cancel", async () => {
  for (const status of ["ERROR", "EXPIRED", "CANCELLED"]) {
    const writes = [];
    const messages = [];
    const result = await finalizeFixCaseCodeRunIfReady(
      {},
      "inc-1",
      {
        fixCase: {
          phase: "code_running",
          codeAgentId: "bc-code",
          codeRunId: "run-9",
        },
      },
      {
        now: () => new Date("2026-12-12T21:10:00Z"),
        getRun: async () => ({ status, text: null }),
        writeIncident: async (patch) => writes.push(patch),
        appendSupportMessage: async (msg) => {
          messages.push(msg);
          return { messageId: "m5" };
        },
      },
    );
    assert.equal(result.handled, true, status);
    assert.equal(writes[0].fixCase.phase, "blocked", status);
    assert.equal(messages.length, 1, status);
  }
});

test("leaves code_running while the CODE run is still active", async () => {
  const writes = [];
  const result = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({ status: "RUNNING", text: null }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m6" }),
    },
  );
  assert.equal(result.handled, false);
  assert.equal(writes.length, 0);
});

test("uses agent.cursorRunId when fixCase has no codeRunId", async () => {
  let seen = null;
  await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: { phase: "code_running", codeAgentId: "bc-code" },
      agent: { cursorAgentId: "bc-code", cursorRunId: "run-from-agent" },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async (input) => {
        seen = input;
        return { status: "RUNNING" };
      },
      writeIncident: async () => {
        throw new Error("should not write");
      },
      appendSupportMessage: async () => {
        throw new Error("should not message");
      },
    },
  );
  assert.equal(seen?.agentId, "bc-code");
  assert.equal(seen?.runId, "run-from-agent");
});

test("pollFixCaseCodeRuns finalizes listed code_running incidents", async () => {
  const writes = [];
  const results = await pollFixCaseCodeRuns(
    {},
    {
      listCodeRunningIncidents: async () => [
        {
          id: "inc-1",
          data: {
            fixCase: {
              phase: "code_running",
              codeAgentId: "bc-code",
              codeRunId: "run-9",
            },
          },
        },
      ],
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        prUrl: "https://github.com/gelbh/jetlag/pull/1180",
      }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m7" }),
    },
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].handled, true);
  assert.equal(writes[0].fixCase.phase, "code_pr_open");
});

test("pollFixCaseCodeRuns continues after one incident fails", async () => {
  const results = await pollFixCaseCodeRuns(
    {},
    {
      listCodeRunningIncidents: async () => [
        {
          id: "inc-boom",
          data: {
            fixCase: { phase: "code_running", codeAgentId: "bc-a", codeRunId: "run-a" },
          },
        },
        {
          id: "inc-ok",
          data: {
            fixCase: { phase: "code_running", codeAgentId: "bc-b", codeRunId: "run-b" },
          },
        },
      ],
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async ({ runId }) => {
        if (runId === "run-a") {
          throw new Error("cursor down");
        }
        return {
          status: "FINISHED",
          prUrl: "https://github.com/gelbh/jetlag/pull/1182",
        };
      },
      writeIncident: async () => {},
      appendSupportMessage: async () => ({ messageId: "m8" }),
    },
  );
  assert.equal(results.length, 2);
  assert.equal(results[0].reason, "error");
  assert.equal(results[1].handled, true);
});

test("scheduled session-ops poll also polls code_running FixCase", () => {
  const source = readFileSync(
    new URL("../../triggers/pollSessionOpsAgentRuns.mjs", import.meta.url),
    "utf8",
  );
  assert.match(source, /pollFixCaseCodeRuns/);
});
