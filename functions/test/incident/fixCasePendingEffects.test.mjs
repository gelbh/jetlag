import assert from "node:assert/strict";
import test from "node:test";
import {
  finalizeFixCaseCodeRunIfReady,
  pollSessionOpsAndFixCaseCode,
} from "../../incident/fixCaseCodePoller.mjs";
import {
  buildSupportNoticeEffect,
  relayPendingSupportEffects,
  withPendingEffect,
} from "../../incident/fixCasePendingEffects.mjs";

test("outcome commit stores pendingEffects and hasPendingEffects when append fails", async () => {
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
      now: () => new Date("2026-12-13T12:00:00.000Z"),
      getRun: async () => ({ status: "ERROR", text: null }),
      writeIncident: async (patch) => {
        writes.push(patch);
      },
      appendSupportMessage: async () => {
        throw new Error("thread down");
      },
    },
  );

  assert.equal(result.handled, true);
  assert.equal(result.phase, "blocked");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "blocked");
  assert.equal(writes[0].fixCase.hasPendingEffects, true);
  assert.equal(writes[0].fixCase.pendingEffects.length, 1);
  assert.equal(writes[0].fixCase.pendingEffects[0].text.length > 0, true);
});

test("relayPendingSupportEffects appends once and clears hasPendingEffects", async () => {
  const sets = [];
  const db = messageDb(sets);
  const effect = buildSupportNoticeEffect({
    id: "fx-1",
    text: "A durable code fix is running.",
    runId: "run-1",
    kind: "status",
  });
  const incident = {
    fixCase: withPendingEffect({ phase: "code_running", codeRunId: "run-1" }, effect),
  };
  const deps = { now: () => new Date("2026-12-13T12:00:00.000Z") };

  const first = await relayPendingSupportEffects(db, "inc-1", incident, deps);
  const threadWrites = sets.filter(
    (row) => row.path === "incidents/inc-1/threads/support/messages/fx-1",
  );
  const incidentWrites = sets.filter((row) => row.path === "incidents/inc-1");

  assert.equal(first.relayed, 1);
  assert.equal(threadWrites.length, 1);
  assert.equal(threadWrites[0].payload.id, "fx-1");
  assert.equal(threadWrites[0].payload.text, "A durable code fix is running.");
  assert.equal(threadWrites[0].payload.kind, "status");
  assert.equal(threadWrites[0].payload.sender, "system");
  assert.equal(threadWrites[0].payload.visibility, "support");
  assert.equal(incidentWrites.length, 1);
  assert.equal(incidentWrites[0].payload.fixCase.hasPendingEffects, false);
  assert.deepEqual(incidentWrites[0].payload.fixCase.pendingEffects, []);

  const second = await relayPendingSupportEffects(
    db,
    "inc-1",
    { fixCase: incidentWrites[0].payload.fixCase },
    deps,
  );
  assert.equal(second.relayed, 0);
  assert.equal(
    sets.filter((row) => row.path === "incidents/inc-1/threads/support/messages/fx-1").length,
    1,
  );
});

test("relay clear keeps a newer phase read in the transaction", async () => {
  const writes = [];
  const effect = buildSupportNoticeEffect({
    id: "fx-1",
    text: "A durable code fix is running.",
    kind: "status",
  });
  const incident = {
    fixCase: withPendingEffect({ phase: "code_running", codeRunId: "run-1" }, effect),
  };
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-1" };
        },
      };
    },
    async runTransaction(fn) {
      return fn({
        get: async () => ({
          exists: true,
          data: () => ({
            fixCase: withPendingEffect({ phase: "closed", codeRunId: "run-1" }, effect),
          }),
        }),
        set: async (_ref, patch) => {
          writes.push(patch);
        },
      });
    },
  };

  const result = await relayPendingSupportEffects(db, "inc-1", incident, {
    now: () => new Date("2026-12-13T12:06:00.000Z"),
    appendSupportMessage: async () => ({ messageId: "fx-1" }),
  });

  assert.equal(result.relayed, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.phase, "closed");
  assert.equal(writes[0].fixCase.hasPendingEffects, false);
  assert.deepEqual(writes[0].fixCase.pendingEffects, []);
  assert.equal(writes[0].fixCase.codeRunId, "run-1");
});

test("support notice createdAt stays stable across relay retries", async () => {
  const sets = [];
  const effect = buildSupportNoticeEffect({
    id: "fx-1",
    text: "A durable code fix is running.",
    kind: "status",
    createdAt: "2026-12-13T11:00:00.000Z",
  });
  const incident = {
    fixCase: withPendingEffect({ phase: "code_running", codeRunId: "run-1" }, effect),
  };
  await relayPendingSupportEffects(messageDb(sets), "inc-1", incident, {
    now: () => new Date("2026-12-13T12:00:00.000Z"),
  });
  const thread = sets.find((row) => row.path === "incidents/inc-1/threads/support/messages/fx-1");
  assert.equal(thread.payload.createdAt, "2026-12-13T11:00:00.000Z");
});

test("clearRelayedEffect uses transaction.set even when writeIncident is injected", async () => {
  const txnWrites = [];
  const outsideWrites = [];
  const effect = buildSupportNoticeEffect({
    id: "fx-1",
    text: "A durable code fix is running.",
    kind: "status",
  });
  const incident = {
    fixCase: withPendingEffect({ phase: "code_running", codeRunId: "run-1" }, effect),
  };
  const db = {
    collection() {
      return {
        doc() {
          return { id: "inc-1" };
        },
      };
    },
    async runTransaction(fn) {
      return fn({
        get: async () => ({
          exists: true,
          data: () => incident,
        }),
        set: async (_ref, patch) => {
          txnWrites.push(patch);
        },
      });
    },
  };

  const result = await relayPendingSupportEffects(db, "inc-1", incident, {
    now: () => new Date("2026-12-13T12:06:00.000Z"),
    appendSupportMessage: async () => ({ messageId: "fx-1" }),
    writeIncident: async (patch) => {
      outsideWrites.push(patch);
    },
  });

  assert.equal(result.relayed, 1);
  assert.equal(txnWrites.length, 1);
  assert.equal(txnWrites[0].fixCase.hasPendingEffects, false);
  assert.equal(outsideWrites.length, 0);
});

test("relay heals hasPendingEffects when nothing is relayable", async () => {
  const writes = [];
  const incident = {
    fixCase: {
      phase: "blocked",
      pendingEffects: [{ id: "junk", text: "x" }],
      hasPendingEffects: true,
    },
  };
  const db = {
    collection() {
      return {
        doc() {
          return {
            async set(patch) {
              writes.push(patch);
            },
          };
        },
      };
    },
  };

  const result = await relayPendingSupportEffects(db, "inc-1", incident, {
    now: () => new Date("2026-12-13T12:00:00.000Z"),
    appendSupportMessage: async () => {
      throw new Error("should not append");
    },
    writeIncident: async (patch) => {
      writes.push(patch);
    },
  });

  assert.equal(result.relayed, 0);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].fixCase.hasPendingEffects, false);
  assert.deepEqual(writes[0].fixCase.pendingEffects, []);
});

test("notice relay still runs when code poll throws", async () => {
  const messages = [];
  const effect = buildSupportNoticeEffect({
    id: "fx-pr",
    text: "A pull request is open for this fix: https://github.com/gelbh/jetlag/pull/9",
    kind: "status",
  });
  const row = {
    id: "inc-pr",
    data: {
      fixCase: withPendingEffect(
        {
          phase: "code_pr_open",
          prUrl: "https://github.com/gelbh/jetlag/pull/9",
        },
        effect,
      ),
    },
  };
  const writes = [];
  const results = await pollSessionOpsAndFixCaseCode(pendingEffectsDb([row]), {
    now: () => new Date("2026-12-13T12:00:00.000Z"),
    listActiveIncidents: async () => [],
    listCodeRunningIncidents: async () => {
      throw new Error("code list down");
    },
    listOrphanReconcileIncidents: async () => [],
    listPendingEffectIncidents: async () => [row],
    appendSupportMessage: async (message) => {
      messages.push(message);
      return { messageId: message.id };
    },
    writeIncident: async (patch) => {
      writes.push(patch);
    },
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, "fx-pr");
  assert.equal(writes.at(-1)?.fixCase.hasPendingEffects, false);
  const relayed = results.find((entry) => entry.incidentId === "inc-pr");
  assert.equal(relayed?.relayed, 1);
});

test("poller lists hasPendingEffects even when phase is code_pr_open", async () => {
  const messages = [];
  const writes = [];
  const effect = buildSupportNoticeEffect({
    id: "fx-pr",
    text: "A pull request is open for this fix: https://github.com/gelbh/jetlag/pull/9",
    kind: "status",
  });
  const row = {
    id: "inc-pr",
    data: {
      fixCase: withPendingEffect(
        {
          phase: "code_pr_open",
          prUrl: "https://github.com/gelbh/jetlag/pull/9",
        },
        effect,
      ),
    },
  };
  const results = await pollSessionOpsAndFixCaseCode(pendingEffectsDb([row]), {
    now: () => new Date("2026-12-13T12:00:00.000Z"),
    listActiveIncidents: async () => [],
    listCodeRunningIncidents: async () => [],
    listOrphanReconcileIncidents: async () => [],
    appendSupportMessage: async (message) => {
      messages.push(message);
      return { messageId: message.id };
    },
    writeIncident: async (patch) => {
      writes.push(patch);
    },
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, "fx-pr");
  assert.equal(messages[0].text, effect.text);
  assert.equal(writes.at(-1).fixCase.hasPendingEffects, false);
  assert.equal(writes.at(-1).fixCase.phase, "code_pr_open");
  const relayed = results.find((entry) => entry.incidentId === "inc-pr");
  assert.equal(relayed?.relayed, 1);
});

function messageDb(sets) {
  const ref = (parts) => ({
    collection(name) {
      return ref([...parts, name]);
    },
    doc(id) {
      return ref([...parts, id]);
    },
    async set(payload) {
      sets.push({ path: parts.join("/"), payload });
    },
  });
  return {
    collection(name) {
      return ref([name]);
    },
  };
}

function pendingEffectsDb(rows) {
  return {
    collection() {
      return {
        where(field, _op, value) {
          const matched = rows.filter((row) => {
            const fixCase = row.data.fixCase ?? {};
            if (field === "fixCase.hasPendingEffects") {
              return fixCase.hasPendingEffects === value;
            }
            if (field === "fixCase.needsOrphanReconcile") {
              return fixCase.needsOrphanReconcile === value;
            }
            if (field === "fixCase.phase") {
              return fixCase.phase === value;
            }
            return false;
          });
          const query = {
            limit() {
              return query;
            },
            async get() {
              return {
                docs: matched.map((row) => ({
                  id: row.id,
                  data: () => row.data,
                })),
              };
            },
          };
          return query;
        },
      };
    },
  };
}
