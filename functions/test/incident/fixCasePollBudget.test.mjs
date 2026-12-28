import assert from "node:assert/strict";
import test from "node:test";
import { pollSessionOpsAndFixCaseCode } from "../../incident/fixCaseCodePoller.mjs";
import { pollSessionOpsRuns } from "../../incident/sessionOpsRunPoller.mjs";

function readPath(data, field) {
  if (field === "__name__") {
    return undefined;
  }
  return field.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), data);
}

function rowOrderValue(row, field) {
  if (field === "__name__") {
    return row.id;
  }
  const value = readPath(row.data, field);
  return value == null ? undefined : String(value);
}

function createPagingDb(seed = {}) {
  const documents = new Map(Object.entries(seed));
  const orderLogs = [];

  function incidentRows() {
    const rows = [];
    for (const [path, data] of documents) {
      const parts = path.split("/");
      if (parts.length === 2 && parts[0] === "incidents") {
        rows.push({ id: parts[1], data });
      }
    }
    return rows;
  }

  function query() {
    const state = { filters: [], orders: [], limit: null, cursor: null };
    const api = {
      where(field, op, value) {
        state.filters.push({ field, op, value });
        return api;
      },
      orderBy(field) {
        state.orders.push(field);
        return api;
      },
      startAfter(updatedAt, docId) {
        state.cursor = { updatedAt, docId };
        return api;
      },
      limit(n) {
        state.limit = n;
        return api;
      },
      async get() {
        orderLogs.push([...state.orders]);
        let matched = incidentRows().filter((row) =>
          state.filters.every((filter) => {
            const actual = readPath(row.data, filter.field);
            if (filter.op === "in") {
              return Array.isArray(filter.value) && filter.value.includes(actual);
            }
            return actual === filter.value;
          }),
        );
        if (state.orders.length > 0) {
          matched = matched.filter((row) =>
            state.orders.every(
              (field) => field === "__name__" || rowOrderValue(row, field) !== undefined,
            ),
          );
          matched.sort((a, b) => {
            for (const field of state.orders) {
              const av = rowOrderValue(a, field);
              const bv = rowOrderValue(b, field);
              if (av < bv) {
                return -1;
              }
              if (av > bv) {
                return 1;
              }
            }
            return 0;
          });
        }
        if (state.cursor && state.orders.length > 0) {
          const cursorVals = [String(state.cursor.updatedAt), String(state.cursor.docId)];
          matched = matched.filter((row) => {
            const rowVals = state.orders.map((field) => rowOrderValue(row, field));
            for (let i = 0; i < state.orders.length; i += 1) {
              if (rowVals[i] > cursorVals[i]) {
                return true;
              }
              if (rowVals[i] < cursorVals[i]) {
                return false;
              }
            }
            return false;
          });
        }
        if (state.limit != null) {
          matched = matched.slice(0, state.limit);
        }
        return {
          docs: matched.map((row) => ({
            id: row.id,
            data: () => row.data,
          })),
        };
      },
    };
    return api;
  }

  return {
    documents,
    orderLogs,
    collection(name) {
      return {
        where: (...args) => query().where(...args),
        doc(id) {
          const path = `${name}/${id}`;
          return {
            id,
            path,
            async get() {
              const data = documents.get(path);
              return { exists: data !== undefined, data: () => data };
            },
            async set(data, options = {}) {
              if (options.merge) {
                documents.set(path, { ...(documents.get(path) ?? {}), ...data });
              } else {
                documents.set(path, { ...data });
              }
            },
          };
        },
      };
    },
  };
}

function stamp(index) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, 0, index)).toISOString();
}

function scriptedRows(prefix, count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${String(index).padStart(2, "0")}`,
    data: {
      fixCase: { updatedAt: `2026-01-01T00:${String(index).padStart(2, "0")}:00.000Z` },
    },
  }));
}

test("pageIncidentQuery continues with startAfter until budget or exhaustion", async () => {
  const { pageIncidentQuery } = await import("../../incident/fixCasePollBudget.mjs");
  const pages = [scriptedRows("a", 50), scriptedRows("b", 10)];
  const seen = [];
  const result = await pageIncidentQuery({
    pageSize: 50,
    maxPages: 5,
    maxMs: 10_000,
    now: () => 0,
    budget: { maxItems: 200, itemsUsed: 0, startedAt: 0, maxMs: 10_000 },
    cursor: null,
    runQueryPage: async (cursor, pageSize) => {
      seen.push({ cursor, pageSize });
      if (seen.length > 3) {
        throw new Error("too many pages");
      }
      return pages[seen.length - 1] ?? [];
    },
  });
  assert.equal(result.rows.length, 60);
  assert.equal(result.truncated, false);
  assert.equal(result.nextCursor, null);
  assert.equal(seen[0].cursor, null);
  assert.equal(seen[0].pageSize, 50);
  assert.deepEqual(seen[1].cursor, {
    updatedAt: "2026-01-01T00:49:00.000Z",
    docId: "a-49",
  });
  assert.equal(result.budget.itemsUsed, 60);
});

test("pageIncidentQuery sets truncated when maxPages hit", async () => {
  const { pageIncidentQuery } = await import("../../incident/fixCasePollBudget.mjs");
  let calls = 0;
  const result = await pageIncidentQuery({
    pageSize: 50,
    maxPages: 1,
    maxMs: 10_000,
    now: () => 0,
    budget: { maxItems: 1000, itemsUsed: 0, startedAt: 0, maxMs: 10_000 },
    runQueryPage: async () => {
      calls += 1;
      if (calls > 3) {
        throw new Error("too many pages");
      }
      return scriptedRows("p", 50);
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.rows.length, 50);
  assert.equal(result.nextCursor.docId, "p-49");
});

test("shared budget 50/50: CODE still receives its half when LIVE has more rows than its half", async () => {
  const seed = {};
  for (let index = 0; index < 40; index += 1) {
    const at = stamp(index);
    seed[`incidents/live-${index}`] = {
      updatedAt: at,
      supportAgentRun: {
        status: "working",
        agentId: `live-${index}`,
        runId: `run-live-${index}`,
      },
    };
    seed[`incidents/code-${index}`] = {
      updatedAt: at,
      fixCase: {
        phase: "code_running",
        updatedAt: at,
        codeAgentId: `code-${index}`,
        codeRunId: `run-code-${index}`,
      },
    };
  }
  const db = createPagingDb(seed);
  const seen = { live: 0, code: 0 };
  await pollSessionOpsAndFixCaseCode(db, {
    apiKey: "k",
    pollMaxItems: 50,
    now: () => new Date("2026-01-01T00:10:00.000Z"),
    getRun: async ({ agentId }) => {
      if (String(agentId).startsWith("live-")) {
        seen.live += 1;
      }
      if (String(agentId).startsWith("code-")) {
        seen.code += 1;
      }
      return { status: "RUNNING" };
    },
  });
  assert.equal(seen.live, 13);
  assert.equal(seen.code, 25);
});

test("pendingEnqueue still pages when activeSupportRuns would fill the LIVE half", async () => {
  const seed = {};
  for (let index = 0; index < 40; index += 1) {
    const at = stamp(index);
    seed[`incidents/active-${index}`] = {
      updatedAt: at,
      supportAgentRun: {
        status: "working",
        agentId: `active-${index}`,
        runId: `run-active-${index}`,
      },
    };
  }
  for (let index = 0; index < 10; index += 1) {
    const at = stamp(100 + index);
    seed[`incidents/pend-${index}`] = {
      updatedAt: at,
      supportAgentRun: { status: "queued", runId: `run-pend-${index}`, agentId: `pend-${index}` },
      fixCase: {
        pendingEnqueue: true,
        pendingEnqueueRunId: `run-pend-${index}`,
        phase: "live_done",
        updatedAt: at,
      },
    };
  }
  const db = createPagingDb(seed);
  const results = await pollSessionOpsRuns(db, {
    apiKey: "k",
    pollMaxItems: 50,
    now: () => new Date("2026-01-01T00:10:00.000Z"),
    getRun: async () => ({ status: "RUNNING" }),
  });
  const pendingHits = results.filter((row) => String(row.incidentId).startsWith("pend-"));
  assert.ok(pendingHits.length >= 1, "expected at least one pendingEnqueue visit");
  assert.ok(pendingHits.length <= 12);
});

test("CODE empty time-truncated page preserves family cursor", async () => {
  const seed = {};
  for (let index = 0; index < 5; index += 1) {
    const at = stamp(index);
    seed[`incidents/code-${index}`] = {
      updatedAt: at,
      fixCase: {
        phase: "code_running",
        updatedAt: at,
        codeAgentId: `code-${index}`,
        codeRunId: `run-code-${index}`,
      },
    };
  }
  const db = createPagingDb(seed);
  db.documents.set("ops/fixCaseSchedulerCursors", {
    codeFamilyRotate: 0,
    "codePhase:code_running": { updatedAt: stamp(1), docId: "code-1" },
  });
  const start = Date.parse("2026-01-01T00:10:00.000Z");
  let tick = 0;
  await pollSessionOpsAndFixCaseCode(db, {
    apiKey: "k",
    pollMaxItems: 50,
    pollMaxMs: 1,
    now: () => {
      tick += 1;
      return new Date(start + (tick > 1 ? 5 : 0));
    },
    getRun: async () => ({ status: "RUNNING" }),
  });
  const stored = db.documents.get("ops/fixCaseSchedulerCursors");
  assert.deepEqual(stored["codePhase:code_running"], {
    updatedAt: stamp(1),
    docId: "code-1",
  });
});

test("CODE half round-robin gives orphan a turn when code_running alone exceeds the half", async () => {
  const seed = {};
  for (let index = 0; index < 40; index += 1) {
    const at = stamp(index);
    seed[`incidents/code-${index}`] = {
      updatedAt: at,
      fixCase: {
        phase: "code_running",
        updatedAt: at,
        codeAgentId: `code-${index}`,
        codeRunId: `run-code-${index}`,
      },
    };
    seed[`incidents/orphan-${index}`] = {
      updatedAt: stamp(100 + index),
      fixCase: {
        phase: "blocked",
        updatedAt: stamp(100 + index),
        needsOrphanReconcile: true,
        orphanCodeAgentId: `orphan-${index}`,
        orphanCodeRunId: `run-orphan-${index}`,
        blockReason: "orphan_code_launch",
      },
    };
  }
  const db = createPagingDb(seed);
  const perTick = [];
  for (let tick = 0; tick < 2; tick += 1) {
    const seen = { code: 0, orphan: 0 };
    await pollSessionOpsAndFixCaseCode(db, {
      apiKey: "k",
      pollMaxItems: 50,
      now: () => new Date("2026-01-01T00:10:00.000Z"),
      getRun: async ({ agentId }) => {
        const id = String(agentId);
        if (id.startsWith("code-")) {
          seen.code += 1;
        }
        if (id.startsWith("orphan-")) {
          seen.orphan += 1;
        }
        return { status: "RUNNING" };
      },
    });
    perTick.push(seen);
  }
  assert.ok(perTick[0].orphan >= 1);
  assert.ok(perTick[0].code < 25);
  assert.ok(perTick[0].code + perTick[0].orphan <= 25);
  assert.ok(perTick[1].orphan >= 1);
  const cursors = db.documents.get("ops/fixCaseSchedulerCursors");
  assert.equal(cursors.codeFamilyRotate, 2);
});

test("multi-tick drain visits every pendingEnqueue row when each tick budget is smaller than the set", async () => {
  const seed = {};
  const ids = [];
  for (let index = 0; index < 6; index += 1) {
    const id = `pend-${index}`;
    ids.push(id);
    seed[`incidents/${id}`] = {
      updatedAt: stamp(index),
      supportAgentRun: { status: "queued", runId: `run-${id}`, agentId: id },
      fixCase: {
        pendingEnqueue: true,
        phase: "live_done",
        updatedAt: stamp(index),
      },
    };
  }
  const db = createPagingDb(seed);
  const seen = new Set();
  for (let tick = 0; tick < 3; tick += 1) {
    const results = await pollSessionOpsRuns(db, {
      apiKey: "k",
      pollMaxItems: 4,
      now: () => new Date("2026-01-01T00:10:00.000Z"),
    });
    const tickIds = results.map((row) => row.incidentId);
    assert.equal(tickIds.length, 2);
    for (const id of tickIds) {
      assert.equal(seen.has(id), false);
      seen.add(id);
    }
  }
  assert.deepEqual([...seen].sort(), ids);
});

test("truncated page warns and persists nextCursor", async () => {
  const seed = {};
  for (let index = 0; index < 3; index += 1) {
    seed[`incidents/q-${index}`] = {
      updatedAt: stamp(index),
      supportAgentRun: { status: "queued", runId: `run-q-${index}`, agentId: `q-${index}` },
      fixCase: {
        pendingEnqueue: true,
        phase: "live_done",
        updatedAt: stamp(index),
      },
    };
  }
  const db = createPagingDb(seed);
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => {
    warnings.push(args);
  };
  try {
    await pollSessionOpsRuns(db, {
      apiKey: "k",
      pollMaxItems: 2,
      now: () => new Date("2026-01-01T00:10:00.000Z"),
    });
  } finally {
    console.warn = original;
  }
  const stored = db.documents.get("ops/fixCaseSchedulerCursors");
  assert.equal(stored.pendingEnqueue.docId, "q-0");
  assert.equal(stored.pendingEnqueue.updatedAt, stamp(0));
  assert.ok(
    warnings.some((args) => JSON.stringify(args).includes("pendingEnqueue")),
    "expected a truncation warning that names pendingEnqueue",
  );
});

test("listActiveIncidents paging includes an active support run with no fixCase field", async () => {
  const db = createPagingDb({
    "incidents/inc-no-fix": {
      updatedAt: "2026-02-01T00:00:00.000Z",
      supportAgentRun: {
        status: "working",
        agentId: "inc-no-fix",
        runId: "run-no-fix",
      },
    },
    "incidents/inc-with-fix": {
      updatedAt: "2026-01-01T00:00:00.000Z",
      fixCase: {
        phase: "live_done",
        updatedAt: "2026-03-01T00:00:00.000Z",
      },
      supportAgentRun: {
        status: "working",
        agentId: "inc-with-fix",
        runId: "run-with-fix",
      },
    },
  });
  const seen = [];
  await pollSessionOpsRuns(db, {
    apiKey: "k",
    pollMaxItems: 50,
    now: () => new Date("2026-02-01T00:05:00.000Z"),
    getRun: async ({ agentId }) => {
      seen.push(agentId);
      return { status: "RUNNING" };
    },
  });
  assert.ok(seen.includes("inc-no-fix"));
  assert.ok(
    db.orderLogs.some(
      (orders) =>
        orders[0] === "updatedAt" &&
        orders.includes("__name__") &&
        !orders.includes("fixCase.updatedAt"),
    ),
  );
});
