import assert from "node:assert/strict";
import test from "node:test";
import { INCIDENT_NOT_FOUND } from "../../incident/postIncidentMessage.mjs";
import {
  INCIDENT_INVALID_STATUS,
  INCIDENT_INVALID_TRANSITION,
  updateIncidentStatusHandler,
} from "../../incident/updateIncidentStatus.mjs";

function mockDb(incident) {
  const messages = [];
  const docs = new Map();
  const notices = new Map();
  if (incident) {
    docs.set("inc-1", { ...incident });
  }
  return {
    messages,
    notices,
    collection(name) {
      if (name === "users") {
        return {
          doc(uid) {
            return {
              collection(sub) {
                assert.equal(sub, "incidentNotices");
                return {
                  doc(incidentId) {
                    return {
                      async set(payload, options) {
                        notices.set(`${uid}/${incidentId}`, {
                          payload,
                          options,
                        });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }
      assert.equal(name, "incidents");
      return {
        doc(id) {
          return {
            async get() {
              const data = docs.get(id);
              return {
                exists: data != null,
                data: () => data,
              };
            },
            async update(patch) {
              const current = docs.get(id);
              assert.ok(current);
              docs.set(id, { ...current, ...patch });
            },
            collection(sub) {
              assert.equal(sub, "messages");
              return {
                doc() {
                  return {
                    async set(payload) {
                      messages.push(payload);
                    },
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

test("updateIncidentStatusHandler resolves open incident", async () => {
  const db = mockDb({ status: "open" });
  const result = await updateIncidentStatusHandler(db, {
    incidentId: "inc-1",
    status: "resolved",
    uid: "admin-1",
  });
  assert.equal(result.status, "resolved");
  assert.equal(db.messages.length, 1);
  assert.match(db.messages[0].text, /resolved/i);
});

test("updateIncidentStatusHandler reopens dismissed incident", async () => {
  const db = mockDb({ status: "dismissed" });
  const result = await updateIncidentStatusHandler(db, {
    incidentId: "inc-1",
    status: "chatting",
    uid: "admin-1",
  });
  assert.equal(result.status, "chatting");
});

test("updateIncidentStatusHandler rejects illegal reopen", async () => {
  const db = mockDb({ status: "open" });
  await assert.rejects(
    () =>
      updateIncidentStatusHandler(db, {
        incidentId: "inc-1",
        status: "chatting",
        uid: "admin-1",
      }),
    (error) => error.message === INCIDENT_INVALID_TRANSITION,
  );
});

test("updateIncidentStatusHandler rejects bad status", async () => {
  const db = mockDb({ status: "open" });
  await assert.rejects(
    () =>
      updateIncidentStatusHandler(db, {
        incidentId: "inc-1",
        status: "mitigating",
        uid: "admin-1",
      }),
    (error) => error.message === INCIDENT_INVALID_STATUS,
  );
});

test("updateIncidentStatusHandler rejects missing incident", async () => {
  const db = mockDb(null);
  await assert.rejects(
    () =>
      updateIncidentStatusHandler(db, {
        incidentId: "missing",
        status: "resolved",
        uid: "admin-1",
      }),
    (error) => error.message === INCIDENT_NOT_FOUND,
  );
});

test("resolve with reporterUid calls notifyReporterResolved once", async () => {
  const db = mockDb({ status: "open", reporterUid: "u1" });
  const notifyCalls = [];
  const result = await updateIncidentStatusHandler(
    db,
    {
      incidentId: "inc-1",
      status: "resolved",
      uid: "admin-1",
    },
    {
      notifyReporterResolved: async (args) => {
        notifyCalls.push(args);
      },
    },
  );
  assert.equal(result.status, "resolved");
  assert.equal(notifyCalls.length, 1);
  assert.deepEqual(notifyCalls[0], {
    incidentId: "inc-1",
    reporterUid: "u1",
  });
});

test("dismiss does not call notifyReporterResolved", async () => {
  const db = mockDb({ status: "open", reporterUid: "u1" });
  const notifyCalls = [];
  const result = await updateIncidentStatusHandler(
    db,
    {
      incidentId: "inc-1",
      status: "dismissed",
      uid: "admin-1",
    },
    {
      notifyReporterResolved: async (args) => {
        notifyCalls.push(args);
      },
    },
  );
  assert.equal(result.status, "dismissed");
  assert.equal(notifyCalls.length, 0);
});

test("notify throw does not reject handler", async () => {
  const db = mockDb({ status: "open", reporterUid: "u1" });
  const result = await updateIncidentStatusHandler(
    db,
    {
      incidentId: "inc-1",
      status: "resolved",
      uid: "admin-1",
    },
    {
      notifyReporterResolved: async () => {
        throw new Error("notify boom");
      },
    },
  );
  assert.equal(result.status, "resolved");
});

test("dismiss with posthogSync object PATCHes suppressed then updates", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const patches = [];
  const result = await updateIncidentStatusHandler(
    db,
    { incidentId: "inc-1", status: "dismissed", uid: "admin-1" },
    {
      posthogSync: {
        apiKey: "phx",
        patch: async (args) => {
          patches.push(args);
        },
      },
    },
  );
  assert.equal(result.status, "dismissed");
  assert.deepEqual(patches, [{ apiKey: "phx", issueId: "iss-1", status: "suppressed" }]);
});

test("resolve with posthogSync object PATCHes resolved then updates", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const patches = [];
  const result = await updateIncidentStatusHandler(
    db,
    { incidentId: "inc-1", status: "resolved", uid: "admin-1" },
    {
      posthogSync: {
        apiKey: "phx",
        patch: async (args) => {
          patches.push(args);
        },
      },
    },
  );
  assert.equal(result.status, "resolved");
  assert.deepEqual(patches, [{ apiKey: "phx", issueId: "iss-1", status: "resolved" }]);
});

test("non-404 PATCH failure leaves the incident unchanged", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const boom = Object.assign(new Error("forbidden"), { status: 403 });
  await assert.rejects(
    () =>
      updateIncidentStatusHandler(
        db,
        { incidentId: "inc-1", status: "dismissed", uid: "admin-1" },
        {
          posthogSync: {
            apiKey: "phx",
            patch: async () => {
              throw boom;
            },
          },
        },
      ),
    (error) => error === boom,
  );
  assert.equal((await db.collection("incidents").doc("inc-1").get()).data().status, "open");
  assert.equal(db.messages.length, 0);
});

test("404 PATCH is treated as success and Firestore still updates", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const result = await updateIncidentStatusHandler(
    db,
    { incidentId: "inc-1", status: "dismissed", uid: "admin-1" },
    {
      posthogSync: {
        apiKey: "phx",
        patch: async () => {
          throw Object.assign(new Error("gone"), { status: 404 });
        },
      },
    },
  );
  assert.equal(result.status, "dismissed");
});

test("missing apiKey in posthogSync object throws without updating", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  await assert.rejects(
    () =>
      updateIncidentStatusHandler(
        db,
        { incidentId: "inc-1", status: "dismissed", uid: "admin-1" },
        { posthogSync: { apiKey: "", patch: async () => {} } },
      ),
    (error) => error.message === "POSTHOG_SYNC_MISCONFIGURED",
  );
  assert.equal((await db.collection("incidents").doc("inc-1").get()).data().status, "open");
});

test("posthogSync skip dismisses a posthog incident without PATCH", async () => {
  const db = mockDb({
    status: "open",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const result = await updateIncidentStatusHandler(
    db,
    { incidentId: "inc-1", status: "dismissed", uid: "admin-1" },
    { posthogSync: "skip" },
  );
  assert.equal(result.status, "dismissed");
});

test("reopen with posthogSync object PATCHes active then updates", async () => {
  const db = mockDb({
    status: "dismissed",
    posthogIssue: { id: "iss-1", name: "TypeError", url: null },
  });
  const patches = [];
  const result = await updateIncidentStatusHandler(
    db,
    { incidentId: "inc-1", status: "chatting", uid: "admin-1" },
    {
      posthogSync: {
        apiKey: "phx",
        patch: async (args) => {
          patches.push(args);
        },
      },
    },
  );
  assert.equal(result.status, "chatting");
  assert.deepEqual(patches, [{ apiKey: "phx", issueId: "iss-1", status: "active" }]);
});
