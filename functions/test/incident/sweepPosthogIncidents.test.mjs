import assert from "node:assert/strict";
import test from "node:test";
import {
  enrichPosthogIssueFromBody,
  POSTHOG_SWEEP_AUTH_FAILED,
  POSTHOG_SWEEP_MAX_PER_RUN,
  POSTHOG_SWEEP_UID,
  sweepPosthogIncidents,
} from "../../incident/sweepPosthogIncidents.mjs";
import { updateIncidentStatusHandler } from "../../incident/updateIncidentStatus.mjs";

function alertIncident(issueId, overrides = {}) {
  return {
    status: "open",
    source: "posthog_alert",
    posthogIssue: { id: issueId, name: "TypeError", url: null },
    ...overrides,
  };
}

function mockDb(seed) {
  const incidents = new Map(Object.entries(seed));
  const messages = [];
  const updates = [];
  const queries = [];

  function docRef(id) {
    return {
      id,
      get: async () => ({ exists: incidents.has(id), data: () => incidents.get(id) }),
      update: async (data) => {
        updates.push({ id, ...data });
        incidents.set(id, { ...incidents.get(id), ...data });
      },
      collection: (name) => {
        assert.equal(name, "messages");
        return { doc: (msgId) => ({ set: async (data) => messages.push({ id, msgId, ...data }) }) };
      },
    };
  }

  return {
    collection: (name) => {
      assert.equal(name, "incidents");
      return {
        doc: docRef,
        where: (field, op, value) => {
          queries.push([field, op, value]);
          return {
            get: async () => ({
              docs: [...incidents.entries()]
                .filter(([, data]) => op === "==" && data[field] === value)
                .map(([id, data]) => ({ id, data: () => data })),
            }),
          };
        },
      };
    },
    _incidents: incidents,
    _messages: messages,
    _updates: updates,
    _queries: queries,
  };
}

function fakeFetch(statusByIssue) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const issueId = url.split("/").at(-2);
    const entry = statusByIssue[issueId];
    if (entry === undefined) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (entry instanceof Error) {
      throw entry;
    }
    if (typeof entry === "number") {
      return { ok: false, status: entry, json: async () => ({}) };
    }
    if (entry && typeof entry === "object") {
      return { ok: true, status: 200, json: async () => entry };
    }
    return { ok: true, status: 200, json: async () => ({ status: entry }) };
  };
  fn.calls = calls;
  return fn;
}

const now = () => new Date("2026-10-18T05:00:00.000Z");

test("sweep closes resolved and suppressed issues, leaves active and missing ones", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a"),
    "posthog-b": alertIncident("b"),
    "posthog-c": alertIncident("c", {
      posthogIssue: {
        id: "c",
        name: "TypeError",
        url: null,
        description: "kept from ingest",
        firstSeen: "2026-01-01T00:00:00.000Z",
        lastSeen: "2026-01-02T00:00:00.000Z",
        occurrences: 3,
      },
    }),
    "posthog-d": alertIncident("d"),
  });
  const fetch = fakeFetch({ a: "resolved", b: "suppressed", c: "active" });

  const result = await sweepPosthogIncidents(db, { apiKey: "phx_test", fetch, now });

  assert.deepEqual(result, { checked: 4, resolved: 1, dismissed: 1, skipped: 2 });
  assert.equal(db._incidents.get("posthog-a").status, "resolved");
  assert.equal(db._incidents.get("posthog-b").status, "dismissed");
  assert.equal(db._incidents.get("posthog-c").status, "open");
  assert.equal(db._incidents.get("posthog-d").status, "open");
  assert.equal(db._updates.filter((update) => update.status).length, 2);
  assert.equal(db._incidents.get("posthog-c").posthogIssue.description, "kept from ingest");
  assert.equal(db._incidents.get("posthog-c").posthogIssue.firstSeen, "2026-01-01T00:00:00.000Z");
  assert.equal(db._incidents.get("posthog-c").posthogIssue.occurrences, 3);
  assert.equal("description" in db._incidents.get("posthog-d").posthogIssue, false);
  assert.ok(db._messages.every((m) => m.createdByUid === POSTHOG_SWEEP_UID));
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer phx_test");
  assert.equal(
    fetch.calls[0].url,
    "https://eu.posthog.com/api/projects/232295/error_tracking/issues/a/",
  );
});

test("enrich keeps only PostHog EU issue URLs", () => {
  const existing = { id: "a", name: "TypeError", url: null };
  const kept = enrichPosthogIssueFromBody(existing, {
    url: "https://eu.posthog.com/project/1/error_tracking/fingerprint/fp",
  });
  assert.equal(kept.url, "https://eu.posthog.com/project/1/error_tracking/fingerprint/fp");
  const dropped = enrichPosthogIssueFromBody(existing, {
    url: "https://evil.example/phish",
  });
  assert.equal(dropped.url, null);
});

test("sweep only queries open docs and ignores player reports", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a", { status: "mitigating" }),
    "posthog-b": alertIncident("b", { status: "chatting" }),
    player: { status: "open", reporterUid: "u1", diagnostics: {} },
  });
  const fetch = fakeFetch({ a: "resolved", b: "resolved" });

  const result = await sweepPosthogIncidents(db, { apiKey: "k", fetch, now });

  assert.deepEqual(db._queries, [["status", "==", "open"]]);
  assert.deepEqual(result, { checked: 0, resolved: 0, dismissed: 0, skipped: 0 });
  assert.equal(fetch.calls.length, 0);
});

test("sweep treats fetch errors as skip and keeps going", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a"),
    "posthog-b": alertIncident("b"),
  });
  const fetch = fakeFetch({ a: new Error("network down"), b: "archived" });

  const result = await sweepPosthogIncidents(db, { apiKey: "k", fetch, now });

  assert.deepEqual(result, { checked: 2, resolved: 0, dismissed: 1, skipped: 1 });
});

test("sweep checks at most POSTHOG_SWEEP_MAX_PER_RUN incidents", async () => {
  const seed = {};
  for (let i = 0; i < POSTHOG_SWEEP_MAX_PER_RUN + 5; i += 1) {
    seed[`posthog-${i}`] = alertIncident(String(i));
  }
  const db = mockDb(seed);
  const fetch = fakeFetch({});

  const result = await sweepPosthogIncidents(db, { apiKey: "k", fetch, now });

  assert.equal(result.checked, POSTHOG_SWEEP_MAX_PER_RUN);
  assert.equal(fetch.calls.length, POSTHOG_SWEEP_MAX_PER_RUN);
});

test("sweep stops PostHog lookups after first auth failure but still throws", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a"),
    "posthog-b": alertIncident("b"),
  });
  const fetch = fakeFetch({ a: 401, b: "resolved" });

  await assert.rejects(
    sweepPosthogIncidents(db, { apiKey: "k", fetch, now }),
    new Error(POSTHOG_SWEEP_AUTH_FAILED),
  );
  assert.equal(fetch.calls.length, 1);
  assert.equal(db._incidents.get("posthog-a").status, "open");
  assert.equal(db._incidents.get("posthog-b").status, "open");
});

test("sweep persists enrich fields when the issue stays open", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a", { updatedAt: "2026-01-01T00:00:00.000Z" }),
    "posthog-b": alertIncident("b", { updatedAt: "2026-01-02T00:00:00.000Z" }),
  });
  const fetch = fakeFetch({
    a: {
      status: "active",
      description: "map blew up",
      first_seen: "2026-09-01T00:00:00.000Z",
      last_seen: "2026-10-01T00:00:00.000Z",
      aggregations: { occurrences: 7 },
    },
    b: {
      status: "active",
      description: "no count",
      first_seen: "2026-09-02T00:00:00.000Z",
      last_seen: "2026-10-02T00:00:00.000Z",
    },
  });

  const result = await sweepPosthogIncidents(db, { apiKey: "k", fetch, now });

  assert.deepEqual(result, { checked: 2, resolved: 0, dismissed: 0, skipped: 2 });
  assert.equal(db._incidents.get("posthog-a").status, "open");
  assert.deepEqual(db._incidents.get("posthog-a").posthogIssue, {
    id: "a",
    name: "TypeError",
    url: null,
    description: "map blew up",
    firstSeen: "2026-09-01T00:00:00.000Z",
    lastSeen: "2026-10-01T00:00:00.000Z",
    occurrences: 7,
  });
  assert.deepEqual(db._incidents.get("posthog-b").posthogIssue, {
    id: "b",
    name: "TypeError",
    url: null,
    description: "no count",
    firstSeen: "2026-09-02T00:00:00.000Z",
    lastSeen: "2026-10-02T00:00:00.000Z",
  });
  assert.equal(db._incidents.get("posthog-a").updatedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(db._incidents.get("posthog-b").updatedAt, "2026-01-02T00:00:00.000Z");
  assert.ok(db._updates.every((update) => !("updatedAt" in update)));
  assert.ok(fetch.calls.every((call) => call.init?.method !== "PATCH"));
});

test("enrich re-reads current posthogIssue so a delayed GET cannot clobber newer metadata", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a", {
      posthogIssue: { id: "a", name: "TypeError", url: null },
    }),
  });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const fetch = async () => {
    await gate;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "active", description: null }),
    };
  };
  const sweep = sweepPosthogIncidents(db, { apiKey: "k", fetch, now });
  db._incidents.set("posthog-a", {
    ...db._incidents.get("posthog-a"),
    posthogIssue: {
      id: "a",
      name: "TypeError",
      url: null,
      description: "newer from overlapping sweep",
      firstSeen: "2026-11-01T00:00:00.000Z",
      lastSeen: "2026-11-02T00:00:00.000Z",
      occurrences: 12,
    },
  });
  release();
  const result = await sweep;
  assert.deepEqual(result, { checked: 1, resolved: 0, dismissed: 0, skipped: 1 });
  assert.equal(
    db._incidents.get("posthog-a").posthogIssue.description,
    "newer from overlapping sweep",
  );
  assert.equal(db._incidents.get("posthog-a").posthogIssue.occurrences, 12);
});

test("retrieve-shaped active body keeps ingest description and skips no-op enrich write", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a", {
      updatedAt: "2026-01-01T00:00:00.000Z",
      posthogIssue: {
        id: "a",
        name: "TypeError",
        url: null,
        description: "from webhook",
        firstSeen: "2026-01-01T00:00:00.000Z",
        lastSeen: null,
      },
    }),
  });
  const fetch = fakeFetch({
    a: {
      status: "active",
      name: "TypeError",
      description: null,
      first_seen: "2026-01-01T00:00:00.000Z",
      assignee: null,
      cohort: null,
    },
  });

  const result = await sweepPosthogIncidents(db, { apiKey: "k", fetch, now });

  assert.deepEqual(result, { checked: 1, resolved: 0, dismissed: 0, skipped: 1 });
  assert.deepEqual(db._incidents.get("posthog-a").posthogIssue, {
    id: "a",
    name: "TypeError",
    url: null,
    description: "from webhook",
    firstSeen: "2026-01-01T00:00:00.000Z",
    lastSeen: null,
  });
  assert.equal(db._incidents.get("posthog-a").updatedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(db._updates.length, 0);
});

test("sweep close passes posthogSync skip and does not PATCH", async () => {
  const db = mockDb({
    "posthog-a": alertIncident("a"),
    "posthog-b": alertIncident("b"),
  });
  const fetch = fakeFetch({ a: "resolved", b: "suppressed" });
  const statusCalls = [];

  const result = await sweepPosthogIncidents(db, {
    apiKey: "k",
    fetch,
    now,
    updateIncidentStatus: async (dbArg, input, deps) => {
      statusCalls.push({ input, posthogSync: deps.posthogSync });
      return updateIncidentStatusHandler(dbArg, input, deps);
    },
  });

  assert.deepEqual(result, { checked: 2, resolved: 1, dismissed: 1, skipped: 0 });
  assert.equal(db._incidents.get("posthog-a").status, "resolved");
  assert.equal(db._incidents.get("posthog-b").status, "dismissed");
  assert.deepEqual(
    statusCalls.map((call) => call.posthogSync),
    ["skip", "skip"],
  );
  assert.deepEqual(
    statusCalls.map((call) => call.input.status),
    ["resolved", "dismissed"],
  );
  assert.ok(fetch.calls.every((call) => call.init?.method !== "PATCH"));
});

test("sweep fails loudly on a 403-only run", async () => {
  const db = mockDb({ "posthog-a": alertIncident("a") });
  const fetch = fakeFetch({ a: 403 });

  await assert.rejects(
    sweepPosthogIncidents(db, { apiKey: "k", fetch, now }),
    new Error(POSTHOG_SWEEP_AUTH_FAILED),
  );
});
