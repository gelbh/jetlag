import assert from "node:assert/strict";
import test from "node:test";
import { launchFixCaseCode } from "../../incident/fixCaseCodeLaunch.mjs";
import { maybeEnqueueFixCaseCode } from "../../incident/fixCaseOrchestrator.mjs";
import {
  finalizeSessionOpsRunIfReady,
  pollSessionOpsRuns,
  SESSION_OPS_RUN_FAILURE_TEXT,
} from "../../incident/sessionOpsRunPoller.mjs";
import { SUPPORT_AGENT_WORKING_TEXT } from "../../incident/sessionOpsThread.mjs";

function createInMemoryFirestore(seed = {}) {
  const documents = new Map(Object.entries(seed));

  function createDocRef(parts) {
    const path = parts.join("/");
    return {
      path,
      id: parts[parts.length - 1],
      get: async () => {
        const data = documents.get(path);
        return { exists: data !== undefined, data: () => data };
      },
      set: async (data, options = {}) => {
        if (options.merge) {
          documents.set(path, { ...(documents.get(path) ?? {}), ...data });
        } else {
          documents.set(path, { ...data });
        }
      },
      collection: (name) => ({
        doc: (id) => createDocRef([...parts, name, id]),
      }),
    };
  }

  return {
    documents,
    collection(name) {
      return {
        doc(id) {
          return createDocRef([name, id]);
        },
      };
    },
    async runTransaction(fn) {
      const transaction = {
        get: async (ref) => ref.get(),
        set: async (ref, data, options) => ref.set(data, options),
      };
      return fn(transaction);
    },
  };
}

test("finalizeSessionOpsRunIfReady persists FINISHED text and clears working", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  });

  let id = 0;
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => `msg-${(id += 1)}`,
      getRun: async () => ({
        status: "FINISHED",
        text: "Soft-reload sent to clients.",
      }),
    },
  );

  assert.equal(result.handled, true);
  assert.equal(result.status, "FINISHED");
  const incident = db.documents.get("incidents/inc-1");
  assert.equal(incident.supportAgentRun.status, "finished");
  assert.equal(db.documents.get("incidents/inc-1/threads/support/messages/work-1").working, false);
  assert.equal(db.documents.get("incidents/inc-1/messages/work-1").working, false);
  assert.ok(
    [...db.documents.values()].some(
      (data) =>
        data?.sender === "ops_agent" &&
        data?.text === "Soft-reload sent to clients." &&
        data?.working === false,
    ),
  );
});

test("failed or aged-out live run leaves live_running", async () => {
  const cases = [
    {
      name: "error",
      startedAt: "2026-07-26T00:50:00.000Z",
      maxAgeMs: undefined,
      status: "ERROR",
    },
    {
      name: "aged-out",
      startedAt: "2026-07-26T00:00:00.000Z",
      maxAgeMs: 15 * 60 * 1000,
      status: "RUNNING",
    },
  ];
  for (const sample of cases) {
    const db = createInMemoryFirestore({
      "incidents/inc-1": {
        cursorAgentId: "bc-1",
        triage: { outcome: "agent", reason: "clear_bug" },
        fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-1" },
        supportAgentRun: {
          runId: "run-1",
          agentId: "bc-1",
          status: "working",
          startedAt: sample.startedAt,
        },
      },
    });
    let enqueued = 0;
    await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => `msg-${sample.name}`,
      maxAgeMs: sample.maxAgeMs,
      getRun: async () => ({ status: sample.status, text: null }),
      maybeEnqueueFixCaseCode: async () => {
        enqueued += 1;
        return { enqueued: false };
      },
    });
    const fixCase = db.documents.get("incidents/inc-1").fixCase;
    assert.notEqual(fixCase.phase, "live_running", sample.name);
    assert.ok(fixCase.phase === "blocked" || fixCase.phase === "live_done", sample.name);
    assert.equal(enqueued, 0, sample.name);
  }
});

test("finalizeSessionOpsRunIfReady writes canned failure on ERROR", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "ERROR", text: null }),
  });
  const incident = db.documents.get("incidents/inc-1");
  assert.equal(incident.supportAgentRun.status, "failed");
  assert.ok([...db.documents.values()].some((data) => data?.text === SESSION_OPS_RUN_FAILURE_TEXT));
});

test("finalizeSessionOpsRunIfReady fails FINISHED when text is unusable", async (t) => {
  const samples = [
    { name: "null text", text: null },
    { name: "whitespace text", text: "   " },
  ];
  for (const sample of samples) {
    await t.test(sample.name, async () => {
      const db = createInMemoryFirestore({
        "incidents/inc-1": {
          cursorAgentId: "bc-1",
          triage: { outcome: "agent", reason: "clear_bug" },
          fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-1" },
          supportAgentRun: {
            runId: "run-1",
            agentId: "bc-1",
            status: "working",
            startedAt: "2026-07-26T00:50:00.000Z",
          },
        },
      });
      let enqueued = 0;
      let id = 0;
      await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
        apiKey: "k",
        now: () => new Date("2026-07-26T01:00:00.000Z"),
        generateId: () => `msg-${(id += 1)}`,
        getRun: async () => ({ status: "FINISHED", text: sample.text }),
        maybeEnqueueFixCaseCode: async () => {
          enqueued += 1;
          return { enqueued: false };
        },
      });
      const incident = db.documents.get("incidents/inc-1");
      assert.ok(
        [...db.documents.values()].some((data) => data?.text === SESSION_OPS_RUN_FAILURE_TEXT),
      );
      assert.equal(incident.supportAgentRun.status, "failed");
      assert.equal(incident.supportAgentRun.terminalStatus, "FINISHED");
      assert.equal(enqueued, 0);
    });
  }
});

test("finalizeSessionOpsRunIfReady noops while still running", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:55:00.000Z",
      },
    },
  });
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      getRun: async () => ({ status: "RUNNING", text: null }),
    },
  );
  assert.equal(result.handled, false);
  assert.equal(result.reason, "still_running");
});

test("finalizeSessionOpsRunIfReady refuses stale runId after claim", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      supportAgentRun: {
        runId: "run-old",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    {
      supportAgentRun: {
        runId: "run-old",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => "final-1",
      getRun: async () => {
        // Newer turn claimed the incident before we finalize.
        db.documents.set("incidents/inc-1", {
          supportAgentRun: {
            runId: "run-new",
            agentId: "bc-1",
            status: "working",
            startedAt: "2026-07-26T00:59:00.000Z",
          },
        });
        return { status: "FINISHED", text: "stale text" };
      },
    },
  );
  assert.equal(result.handled, false);
  assert.equal(result.reason, "stale_run");
  assert.equal(db.documents.get("incidents/inc-1").supportAgentRun.runId, "run-new");
  assert.equal(db.documents.get("incidents/inc-1").supportAgentRun.status, "working");
});

test("finalizeSessionOpsRunIfReady second tick is noop after claim", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  let id = 0;
  const deps = {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done once." }),
  };
  const first = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    deps,
  );
  const second = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    deps,
  );
  assert.equal(first.handled, true);
  assert.equal(second.handled, false);
  assert.equal(second.reason, "not_active");
  const threadFinals = [...db.documents.entries()].filter(
    ([path, data]) => path.includes("/threads/support/messages/") && data?.text === "Done once.",
  );
  assert.equal(threadFinals.length, 1);
});

test("finalizeSessionOpsRunIfReady ages out stuck runs", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:00:00.000Z",
      },
    },
  });
  let id = 0;
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => `msg-${(id += 1)}`,
      maxAgeMs: 15 * 60 * 1000,
      getRun: async () => ({ status: "RUNNING", text: null }),
    },
  );
  assert.equal(result.handled, true);
  assert.equal(result.status, "EXPIRED");
  assert.equal(db.documents.get("incidents/inc-1").supportAgentRun.status, "failed");
});

test("pollSessionOpsRuns walks listed active incidents", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  const results = await pollSessionOpsRuns(db, {
    apiKey: "k",
    listActiveIncidents: async () => [
      {
        id: "inc-1",
        data: db.documents.get("incidents/inc-1"),
      },
    ],
    getRun: async () => ({ status: "FINISHED", text: "All good." }),
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => "final-1",
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].handled, true);
});

test("pollSessionOpsRuns isolates per-incident errors", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-boom": {
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-ok": {
      supportAgentRun: {
        runId: "run-2",
        agentId: "bc-2",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  let id = 0;
  const results = await pollSessionOpsRuns(db, {
    apiKey: "k",
    listActiveIncidents: async () => [
      {
        id: "inc-boom",
        data: db.documents.get("incidents/inc-boom"),
      },
      {
        id: "inc-ok",
        data: db.documents.get("incidents/inc-ok"),
      },
    ],
    getRun: async ({ runId }) => {
      if (runId === "run-1") {
        throw new Error("cursor down");
      }
      return { status: "FINISHED", text: "ok" };
    },
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `final-${(id += 1)}`,
  });
  assert.equal(results.length, 2);
  assert.equal(results[0].reason, "error");
  assert.equal(results[1].handled, true);
});

test("finalizeSessionOpsRunIfReady enqueues FixCase after a successful live run", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      diagnostics: { route: "/map" },
      fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-1" },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  });

  const enqueues = [];
  let id = 0;
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => `msg-${(id += 1)}`,
      getRun: async () => ({
        status: "FINISHED",
        text: "Cancelled the stuck question.",
      }),
      maybeEnqueueFixCaseCode: async (_db, incidentId, incident, deps) => {
        enqueues.push({
          incidentId,
          phase: incident.fixCase?.phase,
          liveSummary: deps.liveSummary,
        });
        return { enqueued: false, phase: "already_fixed" };
      },
    },
  );

  assert.equal(result.handled, true);
  assert.equal(enqueues.length, 1);
  assert.equal(enqueues[0].incidentId, "inc-1");
  assert.equal(enqueues[0].phase, "live_done");
  assert.equal(enqueues[0].liveSummary, "LIVE support run finished.");
  assert.equal(enqueues[0].liveSummary.includes("Cancelled"), false);
  assert.equal(db.documents.get("incidents/inc-1").fixCase.liveAgentId, "bc-1");
});

test("finalizeSessionOpsRunIfReady blocks FixCase when enqueue throws", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      fixCase: { phase: "live_running", pendingDurable: true },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  });

  let id = 0;
  const result = await finalizeSessionOpsRunIfReady(
    db,
    "inc-1",
    db.documents.get("incidents/inc-1"),
    {
      apiKey: "k",
      now: () => new Date("2026-07-26T01:00:00.000Z"),
      generateId: () => `msg-${(id += 1)}`,
      getRun: async () => ({ status: "FINISHED", text: "Done." }),
      maybeEnqueueFixCaseCode: async () => {
        throw new Error("dedupe down");
      },
    },
  );

  assert.equal(result.handled, true);
  assert.equal(db.documents.get("incidents/inc-1").supportAgentRun.status, "finished");
  assert.equal(db.documents.get("incidents/inc-1").fixCase.phase, "blocked");
});

test("enqueue failure does not block a FixCase that already has a CODE run", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      fixCase: { phase: "live_running", pendingDurable: true },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  });

  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    maybeEnqueueFixCaseCode: async () => {
      const current = db.documents.get("incidents/inc-1");
      db.documents.set("incidents/inc-1", {
        ...current,
        fixCase: {
          ...current.fixCase,
          phase: "code_running",
          codeAgentId: "bc-code",
          codeRunId: "run-code",
        },
      });
      throw new Error("append failed");
    },
  });

  const fixCase = db.documents.get("incidents/inc-1").fixCase;
  assert.equal(fixCase.phase, "code_running");
  assert.equal(fixCase.codeAgentId, "bc-code");
  assert.equal(fixCase.codeRunId, "run-code");
});

test("quoted player text in the LIVE reply does not reach the CODE prompt", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      adminPrompt: "summary",
      diagnostics: { route: "/map" },
      fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-1" },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  });

  let promptText = "";
  let passedSummary = "";
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({
      status: "FINISHED",
      text: 'I fixed it. You said "the map is haunted".',
    }),
    maybeEnqueueFixCaseCode: async (dbArg, incidentId, incident, deps) => {
      passedSummary = deps.liveSummary;
      return maybeEnqueueFixCaseCode(dbArg, incidentId, incident, {
        ...deps,
        dedupe: async () => ({ action: "launch", reason: "none" }),
        writeIncident: async () => {},
        appendSupportMessage: async () => ({ messageId: "m-code" }),
        launchCode: async (input) =>
          launchFixCaseCode(input, {
            apiKey: "k",
            repositoryUrl: "https://github.com/gelbh/jetlag",
            createCursorCloudAgent: async (payload) => {
              promptText = payload.promptText;
              return { agentId: "bc-code", agentUrl: null, runId: "run-code" };
            },
          }),
      });
    },
  });

  assert.equal(passedSummary.includes("haunted"), false);
  assert.equal(promptText.includes("haunted"), false);
  assert.match(promptText, /LIVE support run finished\./);
});

function liveFinishSeed() {
  return {
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-1" },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "working",
        workingMessageId: "work-1",
        summonId: "sum-1",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
    "incidents/inc-1/threads/support/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
    "incidents/inc-1/messages/work-1": {
      id: "work-1",
      text: SUPPORT_AGENT_WORKING_TEXT,
      working: true,
      sender: "ops_agent",
    },
  };
}

test("writes blocked when CODE enqueue returns CURSOR_HOTFIX_FAILED without persisting", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  const messages = [];
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    appendSupportMessage: async (message) => {
      messages.push(message);
      return { messageId: "m-hotfix" };
    },
    maybeEnqueueFixCaseCode: async () => ({
      enqueued: false,
      code: "CURSOR_HOTFIX_FAILED",
    }),
  });
  assert.equal(db.documents.get("incidents/inc-1").fixCase.phase, "blocked");
  assert.equal(
    messages.filter((message) => message.text === "The durable code fix is blocked.").length,
    1,
  );
});

test("does not append another blocked status when enqueue already persisted blocked", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  const messages = [];
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    appendSupportMessage: async (message) => {
      messages.push(message);
      return { messageId: "m-already" };
    },
    maybeEnqueueFixCaseCode: async () => {
      const current = db.documents.get("incidents/inc-1");
      db.documents.set("incidents/inc-1", {
        ...current,
        fixCase: {
          ...current.fixCase,
          phase: "blocked",
          blockReason: "CURSOR_HOTFIX_MISCONFIGURED",
        },
      });
      return { enqueued: false, phase: "blocked", code: "CURSOR_HOTFIX_MISCONFIGURED" };
    },
  });
  assert.equal(db.documents.get("incidents/inc-1").fixCase.phase, "blocked");
  assert.equal(
    messages.filter((message) => message.text === "The durable code fix is blocked.").length,
    0,
  );
});

test("does not write live_done or enqueue when a newer LIVE run owns the slot", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  let transactions = 0;
  let enqueued = 0;
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Old reply." }),
    maybeEnqueueFixCaseCode: async () => {
      enqueued += 1;
      return { enqueued: true, phase: "code_running" };
    },
    runTransaction: async (fn) => {
      transactions += 1;
      if (transactions === 1) {
        return db.runTransaction(fn);
      }
      return fn({
        get: async () => ({
          exists: true,
          data: () => ({
            supportAgentRun: { runId: "run-newer", status: "working" },
            fixCase: { phase: "live_running", pendingDurable: true, liveAgentId: "bc-new" },
          }),
        }),
        set: () => {
          throw new Error("should not write the older LIVE completion");
        },
      });
    },
  });
  assert.equal(enqueued, 0);
  assert.notEqual(db.documents.get("incidents/inc-1").fixCase.phase, "live_done");
});

test("sets pendingEnqueue with LIVE finished and clears it after enqueue", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  let pendingDuringEnqueue = null;
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    maybeEnqueueFixCaseCode: async () => {
      pendingDuringEnqueue = db.documents.get("incidents/inc-1").fixCase.pendingEnqueue;
      return { enqueued: true, phase: "code_running" };
    },
  });
  assert.equal(db.documents.get("incidents/inc-1").supportAgentRun.status, "finished");
  assert.equal(pendingDuringEnqueue, true);
  assert.equal(db.documents.get("incidents/inc-1").fixCase.pendingEnqueue, false);
});

test("keeps pendingEnqueue when a fresh deduping claim returns already_launched", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    maybeEnqueueFixCaseCode: async () => ({
      enqueued: false,
      phase: "deduping",
      reason: "already_launched",
    }),
  });
  assert.equal(db.documents.get("incidents/inc-1").fixCase.pendingEnqueue, true);
});

test("retries a finished LIVE handoff that still has pendingEnqueue", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "live_done",
        pendingDurable: true,
        pendingEnqueue: true,
        liveAgentId: "bc-1",
      },
      supportAgentRun: {
        runId: "run-1",
        agentId: "bc-1",
        status: "finished",
      },
    },
  });
  let calls = 0;
  await pollSessionOpsRuns(db, {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => "retry-1",
    listActiveIncidents: async () => [],
    listPendingEnqueueIncidents: async () => [
      { id: "inc-1", data: db.documents.get("incidents/inc-1") },
    ],
    maybeEnqueueFixCaseCode: async () => {
      calls += 1;
      return { enqueued: true, phase: "code_running" };
    },
  });
  assert.equal(calls, 1);
  assert.equal(db.documents.get("incidents/inc-1").fixCase.pendingEnqueue, false);
});

test("finished LIVE write does not replay a stale fixCase over a newer CODE launch", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  const finishedFixCases = [];
  const originalCollection = db.collection.bind(db);
  db.collection = (name) => {
    const col = originalCollection(name);
    const originalDoc = col.doc.bind(col);
    col.doc = (id) => {
      const ref = originalDoc(id);
      const originalSet = ref.set.bind(ref);
      ref.set = async (data, options) => {
        if (data?.supportAgentRun?.status === "finished") {
          finishedFixCases.push(data.fixCase ?? null);
        }
        return originalSet(data, options);
      };
      return ref;
    };
    return col;
  };
  const originalRunTransaction = db.runTransaction.bind(db);
  let txGets = 0;
  db.runTransaction = async (fn) =>
    originalRunTransaction(async (tx) =>
      fn({
        get: async (ref) => {
          txGets += 1;
          const snap = await tx.get(ref);
          if (txGets === 2) {
            const data = snap.data() ?? {};
            return {
              exists: true,
              data: () => ({
                ...data,
                supportAgentRun: {
                  ...(data.supportAgentRun ?? {}),
                  runId: "run-1",
                  status: "finalizing",
                  agentId: "bc-1",
                },
                fixCase: {
                  phase: "code_running",
                  codeAgentId: "bc-new",
                  codeRunId: "run-new",
                  pendingDurable: true,
                  liveAgentId: "bc-1",
                },
              }),
            };
          }
          return snap;
        },
        set: (ref, data, options) => tx.set(ref, data, options),
      }),
    );
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    maybeEnqueueFixCaseCode: async () => ({ enqueued: true, phase: "code_running" }),
  });
  assert.equal(finishedFixCases.length, 1);
  assert.equal(finishedFixCases[0].phase, "code_running");
  assert.equal(finishedFixCases[0].codeAgentId, "bc-new");
  assert.equal(finishedFixCases[0].codeRunId, "run-new");
  assert.equal(finishedFixCases[0].pendingEnqueue, true);
  assert.equal(finishedFixCases[0].pendingEnqueueRunId, "run-1");
});

test("blocked fallback does not overwrite code_running or code_pr_open at commit", async () => {
  const db = createInMemoryFirestore(liveFinishSeed());
  const originalRunTransaction = db.runTransaction.bind(db);
  let enqueueStarted = false;
  let afterEnqueue = 0;
  db.runTransaction = async (fn) => {
    if (!enqueueStarted) {
      return originalRunTransaction(fn);
    }
    afterEnqueue += 1;
    if (afterEnqueue !== 1) {
      return originalRunTransaction(fn);
    }
    return fn({
      get: async () => ({
        exists: true,
        data: () => ({
          supportAgentRun: { runId: "run-1", status: "finished", agentId: "bc-1" },
          fixCase: {
            phase: "code_pr_open",
            codeAgentId: "bc-admin",
            codeRunId: "run-admin",
            prUrl: "https://github.com/gelbh/jetlag/pull/9",
            pendingDurable: true,
          },
        }),
      }),
      set: () => {
        throw new Error("should not write blocked over code_pr_open");
      },
    });
  };
  const messages = [];
  let id = 0;
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => `msg-${(id += 1)}`,
    getRun: async () => ({ status: "FINISHED", text: "Done." }),
    maybeEnqueueFixCaseCode: async () => {
      enqueueStarted = true;
      throw new Error("enqueue failed after launch");
    },
    appendSupportMessage: async (message) => {
      messages.push(message);
      return { messageId: "m-fallback" };
    },
  });
  assert.notEqual(db.documents.get("incidents/inc-1").fixCase.phase, "blocked");
  assert.equal(
    messages.filter((message) => message.text === "The durable code fix is blocked.").length,
    0,
  );
});

test("retries a finished LIVE handoff after a newer turn fails", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "live_done",
        pendingDurable: true,
        pendingEnqueue: true,
        pendingEnqueueRunId: "run-a",
        liveAgentId: "bc-1",
      },
      supportAgentRun: {
        runId: "run-b",
        agentId: "bc-2",
        status: "failed",
      },
    },
  });
  let calls = 0;
  await pollSessionOpsRuns(db, {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => "retry-b",
    listActiveIncidents: async () => [],
    listPendingEnqueueIncidents: async () => [
      { id: "inc-1", data: db.documents.get("incidents/inc-1") },
    ],
    maybeEnqueueFixCaseCode: async () => {
      calls += 1;
      return { enqueued: true, phase: "code_running" };
    },
  });
  assert.equal(calls, 1);
  assert.equal(db.documents.get("incidents/inc-1").fixCase.pendingEnqueue, false);
});

test("a failed newer LIVE run does not block a handoff that still needs enqueue", async () => {
  const db = createInMemoryFirestore({
    "incidents/inc-1": {
      cursorAgentId: "bc-1",
      triage: { outcome: "agent", reason: "clear_bug" },
      fixCase: {
        phase: "live_running",
        pendingDurable: true,
        pendingEnqueue: true,
        pendingEnqueueRunId: "run-a",
        liveAgentId: "bc-1",
      },
      supportAgentRun: {
        runId: "run-b",
        agentId: "bc-2",
        status: "working",
        startedAt: "2026-07-26T00:50:00.000Z",
      },
    },
  });
  await finalizeSessionOpsRunIfReady(db, "inc-1", db.documents.get("incidents/inc-1"), {
    apiKey: "k",
    now: () => new Date("2026-07-26T01:00:00.000Z"),
    generateId: () => "msg-newer-fail",
    getRun: async () => ({ status: "ERROR", text: null }),
    maybeEnqueueFixCaseCode: async () => {
      throw new Error("newer failure must not enqueue");
    },
  });
  const fixCase = db.documents.get("incidents/inc-1").fixCase;
  assert.equal(fixCase.pendingEnqueue, true);
  assert.equal(fixCase.pendingEnqueueRunId, "run-a");
  assert.notEqual(fixCase.phase, "blocked");
});
