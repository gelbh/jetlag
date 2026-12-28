import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  finalizeFixCaseCodeRunIfReady,
  pollFixCaseCodeRuns,
  pollSessionOpsAndFixCaseCode,
  reconcileOrphanFixCaseCode,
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
  assert.match(source, /pollSessionOpsAndFixCaseCode/);
});

test("finalizes CODE when a LIVE follow-up left phase live_running", async () => {
  const writes = [];
  const result = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "live_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
        liveAgentId: "bc-live",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        prUrl: "https://github.com/gelbh/jetlag/pull/1183",
      }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m-live" }),
    },
  );
  assert.equal(result.handled, true);
  assert.equal(result.phase, "code_pr_open");
  assert.equal(writes[0].fixCase.phase, "code_pr_open");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
});

test("pollFixCaseCodeRuns finds live_running incidents that still have a CODE agent", async () => {
  const db = {
    collection() {
      return {
        where(_field, _op, phase) {
          const rows = [
            {
              id: "live-only",
              data: { fixCase: { phase: "live_running", liveAgentId: "bc-live" } },
            },
            {
              id: "with-code",
              data: {
                fixCase: {
                  phase: "live_running",
                  codeAgentId: "bc-code",
                  codeRunId: "run-9",
                },
              },
            },
          ].filter((row) => row.data.fixCase.phase === phase);
          return {
            limit() {
              return {
                async get() {
                  return {
                    docs: rows.map((row) => ({
                      id: row.id,
                      data: () => row.data,
                    })),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const results = await pollFixCaseCodeRuns(db, {
    now: () => new Date("2026-12-12T21:10:00Z"),
    getRun: async () => ({
      status: "FINISHED",
      prUrl: "https://github.com/gelbh/jetlag/pull/1184",
    }),
    writeIncident: async () => {},
    appendSupportMessage: async () => ({ messageId: "m-list" }),
  });
  const hit = results.find((row) => row.incidentId === "with-code");
  assert.equal(hit?.handled, true);
  assert.equal(
    results.some((row) => row.incidentId === "live-only"),
    false,
  );
});

test("blocks a non-terminal CODE run past the stale deadline", async () => {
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
        updatedAt: "2026-12-12T20:50:00.000Z",
      },
      agent: { launchedAt: "2026-12-12T20:00:00.000Z" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      getRun: async () => ({ status: "RUNNING", text: null }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async (msg) => {
        messages.push(msg);
        return { messageId: "m-stale" };
      },
    },
  );
  assert.equal(result.handled, true);
  assert.equal(result.phase, "blocked");
  assert.equal(result.reason, "code_run_stale");
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "code_run_stale");
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /stalled/);
});

test("leaves a young RUNNING code run alone", async () => {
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
      agent: { launchedAt: "2026-12-12T20:40:00.000Z" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      getRun: async () => ({ status: "RUNNING", text: null }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m-young" }),
    },
  );
  assert.equal(result.handled, false);
  assert.equal(result.reason, "still_running");
  assert.equal(writes.length, 0);
});

test("second poll of a blocked CODE failure does not append another support message", async () => {
  const writes = [];
  const messages = [];
  const deps = {
    now: () => new Date("2026-12-12T21:10:00Z"),
    getRun: async () => ({ status: "ERROR", text: null }),
    writeIncident: async (patch) => {
      writes.push(patch);
    },
    appendSupportMessage: async (msg) => {
      messages.push(msg);
      return { messageId: "m-once" };
    },
  };
  const first = await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-9",
      },
    },
    deps,
  );
  const blocked = writes[0]?.fixCase;
  const second = await finalizeFixCaseCodeRunIfReady({}, "inc-1", { fixCase: blocked }, deps);
  assert.equal(first.handled, true);
  assert.equal(blocked.phase, "blocked");
  assert.equal(blocked.blockReason, "code_run_error");
  assert.equal(blocked.codeAgentId, "bc-code");
  assert.equal(blocked.codeRunId, "run-9");
  assert.equal(messages.length, 1);
  assert.equal(second.handled, false);
  assert.equal(messages.length, 1);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].fixCase.hasPendingEffects, true);
  assert.equal(writes[1].fixCase.hasPendingEffects, false);
  assert.equal(writes[1].fixCase.phase, "blocked");
});

test("second poll of a stale blocked CODE run does not append another support message", async () => {
  const writes = [];
  const messages = [];
  const deps = {
    now: () => new Date("2026-12-12T21:00:00.000Z"),
    getRun: async () => ({ status: "RUNNING", text: null }),
    writeIncident: async (patch) => {
      writes.push(patch);
    },
    appendSupportMessage: async (msg) => {
      messages.push(msg);
      return { messageId: "m-stale-once" };
    },
  };
  const running = {
    fixCase: {
      phase: "code_running",
      codeAgentId: "bc-code",
      codeRunId: "run-9",
      updatedAt: "2026-12-12T20:50:00.000Z",
    },
    agent: { launchedAt: "2026-12-12T20:00:00.000Z" },
  };
  await finalizeFixCaseCodeRunIfReady({}, "inc-1", running, deps);
  await finalizeFixCaseCodeRunIfReady(
    {},
    "inc-1",
    { ...running, fixCase: writes[0].fixCase, agent: running.agent },
    deps,
  );
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "code_run_stale");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
  assert.equal(writes[0].fixCase.codeRunId, "run-9");
  assert.equal(messages.length, 1);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].fixCase.hasPendingEffects, true);
  assert.equal(writes[1].fixCase.hasPendingEffects, false);
  assert.equal(writes[1].fixCase.blockReason, "code_run_stale");
});

test("live poll failure still polls CODE runs", async () => {
  assert.equal(typeof pollSessionOpsAndFixCaseCode, "function");
  let codePolled = false;
  const results = await pollSessionOpsAndFixCaseCode(
    {},
    {
      apiKey: "k",
      listActiveIncidents: async () => {
        throw new Error("live poll down");
      },
      listCodeRunningIncidents: async () => {
        codePolled = true;
        return [];
      },
    },
  );
  assert.equal(codePolled, true);
  assert.deepEqual(results, []);
});

test("blocks an aged CODE run when status lookup throws and keeps run ids", async () => {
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
      agent: { launchedAt: "2026-12-12T20:00:00.000Z" },
    },
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      getRun: async () => {
        throw new Error("cursor run missing");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-lookup" }),
    },
  );
  assert.equal(result.handled, true);
  assert.equal(result.phase, "blocked");
  assert.equal(result.reason, "code_run_lookup_failed");
  assert.equal(writes[0].fixCase.blockReason, "code_run_lookup_failed");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-code");
  assert.equal(writes[0].fixCase.codeRunId, "run-9");
});

test("status lookup failure before the deadline stays retryable", async () => {
  const writes = [];
  const results = await pollFixCaseCodeRuns(
    {},
    {
      now: () => new Date("2026-12-12T21:00:00.000Z"),
      listCodeRunningIncidents: async () => [
        {
          id: "inc-young",
          data: {
            fixCase: {
              phase: "code_running",
              codeAgentId: "bc-code",
              codeRunId: "run-9",
            },
            agent: { launchedAt: "2026-12-12T20:40:00.000Z" },
          },
        },
      ],
      getRun: async () => {
        throw new Error("cursor blip");
      },
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => ({ messageId: "m-blip" }),
    },
  );
  assert.equal(results[0].reason, "error");
  assert.equal(writes.length, 0);
});

test("does not commit a CODE outcome or notice when the polled run id no longer matches", async () => {
  const writes = [];
  const sets = [];
  const messages = [];
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-1" };
        },
      };
    },
  };
  const result = await finalizeFixCaseCodeRunIfReady(
    db,
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-a",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        prUrl: "https://github.com/gelbh/jetlag/pull/9",
      }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async (msg) => {
        messages.push(msg);
        return { messageId: "m-stale-run" };
      },
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_running",
                codeAgentId: "bc-code",
                codeRunId: "run-b",
              },
            }),
          }),
          set: async (_ref, data) => {
            sets.push(data);
          },
        }),
    },
  );
  assert.equal(result.handled, false);
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
  assert.equal(messages.length, 0);
});

test("commits a CODE pull request onto the fresh fixCase for the same run", async () => {
  const sets = [];
  const messages = [];
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-1" };
        },
      };
    },
  };
  const result = await finalizeFixCaseCodeRunIfReady(
    db,
    "inc-1",
    {
      fixCase: {
        phase: "code_running",
        codeAgentId: "bc-code",
        codeRunId: "run-a",
      },
    },
    {
      now: () => new Date("2026-12-12T21:10:00Z"),
      getRun: async () => ({
        status: "FINISHED",
        prUrl: "https://github.com/gelbh/jetlag/pull/9",
      }),
      appendSupportMessage: async (msg) => {
        messages.push(msg);
        return { messageId: "m-fresh-pr" };
      },
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_running",
                codeAgentId: "bc-code",
                codeRunId: "run-a",
                liveAgentId: "kept-live",
              },
            }),
          }),
          set: async (_ref, data) => {
            sets.push(data);
          },
        }),
    },
  );
  assert.equal(result.handled, true);
  assert.equal(result.phase, "code_pr_open");
  assert.equal(sets.length, 1);
  assert.equal(sets[0].fixCase.phase, "code_pr_open");
  assert.equal(sets[0].fixCase.liveAgentId, "kept-live");
  assert.equal(sets[0].fixCase.codeRunId, "run-a");
  assert.equal(messages.length, 1);
});

function orphanReconcileDb(orphan) {
  const rows = [orphan];
  return {
    collection() {
      return {
        where(field, _op, value) {
          const matched = rows.filter((row) => {
            const fixCase = row.data.fixCase ?? {};
            if (field === "fixCase.phase") {
              return fixCase.phase === value;
            }
            if (field === "fixCase.needsOrphanReconcile") {
              return fixCase.needsOrphanReconcile === value;
            }
            return false;
          });
          return {
            limit() {
              return {
                async get() {
                  return {
                    docs: matched.map((row) => ({
                      id: row.id,
                      data: () => row.data,
                    })),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

test("poll lists needsOrphanReconcile incidents and reconcile reattaches to code_running", async () => {
  const writes = [];
  const orphan = {
    id: "inc-orphan",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date("2026-12-13T12:05:00Z"),
    getRun: async () => ({ status: "RUNNING" }),
    writeIncident: async (patch) => writes.push(patch),
    appendSupportMessage: async () => ({ messageId: "m-orphan" }),
  });
  const reconciled = results.find((row) => row.incidentId === "inc-orphan");
  assert.equal(reconciled?.action, "reattach");
  assert.equal(reconciled?.phase, "code_running");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.needsOrphanReconcile, false);
  assert.equal(writes[0].fixCase.codeAgentId, "bc-orphan");
  assert.equal(writes[0].fixCase.codeRunId, "run-orphan");
  assert.equal(writes[0].fixCase.blockReason, null);
});

test("poll reconcile clears needsOrphanReconcile after a confirmed stop", async () => {
  const writes = [];
  const orphan = {
    id: "inc-stopped",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-stopped",
        orphanCodeRunId: "run-stopped",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date("2026-12-13T12:06:00Z"),
    getRun: async () => ({ status: "CANCELLED" }),
    writeIncident: async (patch) => writes.push(patch),
    appendSupportMessage: async () => {
      throw new Error("should not append when clearing a stopped orphan");
    },
  });
  const reconciled = results.find((row) => row.incidentId === "inc-stopped");
  assert.equal(reconciled?.action, "cleared");
  assert.equal(reconciled?.phase, "blocked");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.needsOrphanReconcile, false);
  assert.equal(writes[0].fixCase.blockReason, "orphan_code_launch");
  assert.equal(writes[0].fixCase.orphanCodeAgentId, "bc-stopped");
  assert.equal(writes[0].fixCase.orphanCodeRunId, "run-stopped");
});

test("poll reconcile reattaches when a missing run still has an agent", async () => {
  const writes = [];
  const calls = [];
  const orphan = {
    id: "inc-missing",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-missing",
        orphanCodeRunId: "run-missing",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date("2026-12-13T12:06:30Z"),
    apiKey: "cursor-test-key",
    fetch: async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      if (init?.method === "DELETE") {
        return { ok: true, status: 200 };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    writeIncident: async (patch) => writes.push(patch),
  });
  const reconciled = results.find((row) => row.incidentId === "inc-missing");
  assert.equal(reconciled?.action, "reattach");
  assert.equal(reconciled?.phase, "code_running");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-missing");
  assert.equal(writes[0].fixCase.codeRunId, "run-missing");
  assert.equal(
    calls.some(
      (call) =>
        call.method === "DELETE" && call.url === "https://api.cursor.com/v1/agents/bc-missing",
    ),
    true,
  );
});

test("poll reconcile clears when a missing run's agent is gone", async () => {
  const writes = [];
  const calls = [];
  const orphan = {
    id: "inc-gone",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-gone",
        orphanCodeRunId: "run-gone",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date("2026-12-13T12:06:35Z"),
    apiKey: "cursor-test-key",
    fetch: async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      return { ok: false, status: 404, json: async () => ({}) };
    },
    writeIncident: async (patch) => writes.push(patch),
    appendSupportMessage: async () => {
      throw new Error("should not append when clearing a missing orphan");
    },
  });
  const reconciled = results.find((row) => row.incidentId === "inc-gone");
  assert.equal(reconciled?.action, "cleared");
  assert.equal(reconciled?.phase, "blocked");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.needsOrphanReconcile, false);
  assert.equal(writes[0].fixCase.blockReason, "orphan_code_launch");
  assert.equal(
    calls.some(
      (call) => call.method === "DELETE" && call.url === "https://api.cursor.com/v1/agents/bc-gone",
    ),
    true,
  );
});

test("poll reconcile reattaches when getRun reports the run missing", async () => {
  const writes = [];
  const orphan = {
    id: "inc-not-found",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-not-found",
        orphanCodeRunId: "run-not-found",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date("2026-12-13T12:06:40Z"),
    getRun: async () => ({ status: "NOT_FOUND" }),
    writeIncident: async (patch) => writes.push(patch),
  });
  const reconciled = results.find((row) => row.incidentId === "inc-not-found");
  assert.equal(reconciled?.action, "reattach");
  assert.equal(reconciled?.phase, "code_running");
  assert.equal(writes[0].fixCase.phase, "code_running");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-not-found");
  assert.equal(writes[0].fixCase.codeRunId, "run-not-found");
});

test("reconcile reattach refreshes agent.launchedAt to the reattach time", async () => {
  const writes = [];
  const reattachAt = "2026-12-13T12:05:00.000Z";
  const orphan = {
    id: "inc-orphan-launch",
    data: {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
      agent: {
        status: "launched",
        cursorAgentId: "bc-old",
        cursorRunId: "run-old",
        launchedAt: "2026-12-12T20:00:00.000Z",
        source: "fix_case",
      },
    },
  };
  const results = await pollFixCaseCodeRuns(orphanReconcileDb(orphan), {
    now: () => new Date(reattachAt),
    getRun: async () => ({ status: "RUNNING" }),
    writeIncident: async (patch) => writes.push(patch),
  });
  const reconciled = results.find((row) => row.incidentId === "inc-orphan-launch");
  assert.equal(reconciled?.action, "reattach");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].agent.launchedAt, reattachAt);
  assert.equal(writes[0].agent.cursorAgentId, "bc-orphan");
  assert.equal(writes[0].agent.cursorRunId, "run-orphan");
  assert.equal(writes[0].fixCase.codeAgentId, "bc-orphan");
  assert.equal(writes[0].fixCase.codeRunId, "run-orphan");
});

test("stale orphan reconcile is a no-op when needsOrphanReconcile is already cleared", async () => {
  const writes = [];
  const sets = [];
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-stale" };
        },
      };
    },
  };
  const result = await reconcileOrphanFixCaseCode(
    db,
    "inc-stale",
    {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
      agent: {
        launchedAt: "2026-12-12T20:00:00.000Z",
        cursorAgentId: "bc-old",
        cursorRunId: "run-old",
      },
    },
    {
      now: () => new Date("2026-12-13T12:05:00.000Z"),
      getRun: async () => ({ status: "RUNNING" }),
      writeIncident: async (patch) => writes.push(patch),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_pr_open",
                needsOrphanReconcile: false,
                orphanCodeAgentId: "bc-orphan",
                orphanCodeRunId: "run-orphan",
                codeAgentId: "bc-orphan",
                codeRunId: "run-orphan",
                prUrl: "https://github.com/gelbh/jetlag/pull/9",
              },
            }),
          }),
          set: async (_ref, data) => {
            sets.push(data);
          },
        }),
    },
  );
  assert.equal(result.action, "noop");
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
});

test("reconcile is a no-op when phase is code_pr_open with stale orphan flags", async () => {
  const writes = [];
  const sets = [];
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-pr-stale" };
        },
      };
    },
  };
  const result = await reconcileOrphanFixCaseCode(
    db,
    "inc-pr-stale",
    {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
    },
    {
      now: () => new Date("2026-12-13T12:07:00.000Z"),
      getRun: async () => ({ status: "RUNNING" }),
      writeIncident: async (patch) => writes.push(patch),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({
              fixCase: {
                phase: "code_pr_open",
                needsOrphanReconcile: true,
                orphanCodeAgentId: "bc-orphan",
                orphanCodeRunId: "run-orphan",
                codeAgentId: "bc-fresh",
                codeRunId: "run-fresh",
                prUrl: "https://github.com/gelbh/jetlag/pull/9",
              },
            }),
          }),
          set: async (_ref, data) => {
            sets.push(data);
          },
        }),
    },
  );
  assert.equal(result.action, "noop");
  assert.equal(result.phase, "blocked");
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
});

async function reconcileAgainstFreshPhase(freshFixCase) {
  const writes = [];
  const sets = [];
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-fresh-phase" };
        },
      };
    },
  };
  const result = await reconcileOrphanFixCaseCode(
    db,
    "inc-fresh-phase",
    {
      fixCase: {
        phase: "blocked",
        blockReason: "orphan_code_launch",
        needsOrphanReconcile: true,
        orphanCodeAgentId: "bc-orphan",
        orphanCodeRunId: "run-orphan",
      },
    },
    {
      now: () => new Date("2026-12-13T12:08:00.000Z"),
      getRun: async () => ({ status: "RUNNING" }),
      writeIncident: async (patch) => writes.push(patch),
      runTransaction: async (fn) =>
        fn({
          get: async () => ({
            exists: true,
            data: () => ({ fixCase: freshFixCase }),
          }),
          set: async (_ref, data) => {
            sets.push(data);
          },
        }),
    },
  );
  return { result, writes, sets };
}

test("reconcile is a no-op when phase is already_fixed with stale orphan flags", async () => {
  const { result, writes, sets } = await reconcileAgainstFreshPhase({
    phase: "already_fixed",
    needsOrphanReconcile: true,
    orphanCodeAgentId: "bc-orphan",
    orphanCodeRunId: "run-orphan",
    prUrl: "https://github.com/gelbh/jetlag/pull/10",
  });
  assert.equal(result.action, "noop");
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
});

test("reconcile is a no-op when healthy code_running has a different codeAgentId", async () => {
  const { result, writes, sets } = await reconcileAgainstFreshPhase({
    phase: "code_running",
    needsOrphanReconcile: true,
    orphanCodeAgentId: "bc-orphan",
    orphanCodeRunId: "run-orphan",
    codeAgentId: "bc-fresh",
    codeRunId: "run-fresh",
  });
  assert.equal(result.action, "noop");
  assert.equal(writes.length, 0);
  assert.equal(sets.length, 0);
});

function phaseQueryDb(rows) {
  return {
    collection() {
      return {
        where(_field, _op, phase) {
          const matched = rows.filter((row) => row.data.fixCase?.phase === phase);
          return {
            limit() {
              return {
                async get() {
                  return {
                    docs: matched.map((row) => ({
                      id: row.id,
                      data: () => row.data,
                    })),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

test("code_pr_open poll upgrades to already_fixed when GitHub reports merged", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/1180";
  const writes = [];
  const results = await pollFixCaseCodeRuns(
    phaseQueryDb([
      {
        id: "inc-merged",
        data: { fixCase: { phase: "code_pr_open", prUrl } },
      },
    ]),
    {
      now: () => new Date("2026-12-14T12:00:00Z"),
      githubToken: "gh-test",
      fetch: async (url, init) => {
        assert.equal(url, "https://api.github.com/repos/gelbh/jetlag/pulls/1180");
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
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m-merged" }),
    },
  );
  const hit = results.find((row) => row.incidentId === "inc-merged");
  assert.equal(hit?.phase, "already_fixed");
  assert.equal(writes[0].fixCase.phase, "already_fixed");
  assert.equal(writes[0].fixCase.prUrl, prUrl);
});

test("code_pr_open poll blocks when GitHub reports the PR closed unmerged", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/1181";
  const writes = [];
  const results = await pollFixCaseCodeRuns(
    phaseQueryDb([
      {
        id: "inc-closed",
        data: { fixCase: { phase: "code_pr_open", prUrl } },
      },
    ]),
    {
      now: () => new Date("2026-12-14T12:00:00Z"),
      fetch: async () => ({
        ok: true,
        json: async () => ({ state: "closed", merged_at: null, html_url: prUrl }),
      }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => ({ messageId: "m-closed" }),
    },
  );
  const hit = results.find((row) => row.incidentId === "inc-closed");
  assert.equal(hit?.phase, "blocked");
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.blockReason, "pr_closed_unmerged");
});

test("code_pr_open poll leaves the phase unchanged when the GitHub GET fails", async () => {
  const writes = [];
  const results = await pollFixCaseCodeRuns(
    phaseQueryDb([
      {
        id: "inc-retry",
        data: {
          fixCase: {
            phase: "code_pr_open",
            prUrl: "https://github.com/gelbh/jetlag/pull/1182",
          },
        },
      },
    ]),
    {
      now: () => new Date("2026-12-14T12:00:00Z"),
      fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
      writeIncident: async (patch) => writes.push(patch),
      appendSupportMessage: async () => {
        throw new Error("should not notify when the pull recheck fails");
      },
    },
  );
  const hit = results.find((row) => row.incidentId === "inc-retry");
  assert.equal(hit?.phase, "code_pr_open");
  assert.equal(writes.length, 0);
});
