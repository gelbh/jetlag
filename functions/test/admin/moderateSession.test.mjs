import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { moderateSession } from "../../admin/moderateSession.mjs";
import { resolveEnforceAppCheck } from "../../lib/appCheck.mjs";

const SESSION_ID = "session-1";
const ADMIN_UID = "mod-1";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createModerateDb(options = {}) {
  const session = { code: options.code ?? "ABCD", status: "active" };
  const annotations = (options.annotations ?? []).map((data) => ({ ...data }));
  const questions = (options.questions ?? []).map((data) => ({ ...data }));
  const adminOps = [];
  const codeWrites = [];
  let updates = 0;

  function queried(source) {
    return {
      where(field, _op, value) {
        return {
          async get() {
            const matched = source.filter((data) => data[field] === value);
            return {
              empty: matched.length === 0,
              docs: matched.map((data) => ({
                ref: {
                  async update(patch) {
                    Object.assign(data, patch);
                  },
                },
              })),
            };
          },
        };
      },
    };
  }

  const sessionRef = {
    async get() {
      return {
        exists: options.exists !== false,
        data: () => ({ ...session }),
      };
    },
    async update(patch) {
      updates += 1;
      Object.assign(session, patch);
    },
    collection(name) {
      if (name === "annotations") {
        return queried(annotations);
      }
      if (name === "pendingQuestions") {
        return queried(questions);
      }
      if (name === "adminOps") {
        return {
          async add(data) {
            if (options.adminOpsThrows) {
              throw new Error("adminOps write failed");
            }
            adminOps.push(clone(data));
          },
        };
      }
      throw new Error(`unexpected subcollection ${name}`);
    },
  };

  return {
    adminOps: () => adminOps.map((op) => clone(op)),
    annotations: () => clone(annotations),
    session: () => clone(session),
    updateCount: () => updates,
    codeWrites: () => clone(codeWrites),
    collection(name) {
      if (name === "sessions") {
        return {
          doc() {
            return sessionRef;
          },
        };
      }
      if (name === "sessionCodes") {
        return {
          doc(id) {
            return {
              async set(data) {
                codeWrites.push({ id, data: clone(data) });
              },
            };
          },
        };
      }
      throw new Error(`unexpected collection ${name}`);
    },
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push(() => ref.update(patch));
        },
        async commit() {
          for (const op of ops) {
            await op();
          }
        },
      };
    },
  };
}

function createOpsListDb(ops) {
  let rows = ops.map((op) => ({ ...op }));
  const query = {
    orderBy(field, direction) {
      rows = rows.slice().sort((left, right) => {
        const cmp = String(left[field] ?? "").localeCompare(String(right[field] ?? ""));
        return direction === "desc" ? -cmp : cmp;
      });
      return query;
    },
    limit(count) {
      rows = rows.slice(0, count);
      return query;
    },
    async get() {
      return {
        docs: rows.map((row) => ({
          id: row.id,
          data() {
            const { id: _id, ...rest } = row;
            return rest;
          },
        })),
      };
    },
  };

  return {
    collection(name) {
      if (name !== "sessions") {
        throw new Error(`unexpected collection ${name}`);
      }
      return {
        doc() {
          return {
            collection(sub) {
              if (sub !== "adminOps") {
                throw new Error(`unexpected subcollection ${sub}`);
              }
              return query;
            },
          };
        },
      };
    },
  };
}

function atFor(index) {
  return new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
}

function callableRequest(data, extraHeaders = {}) {
  const headers = { "content-type": "application/json", ...extraHeaders };
  const stored = {};
  for (const [key, value] of Object.entries(headers)) {
    stored[key.toLowerCase()] = value;
  }
  return {
    method: "POST",
    body: { data },
    headers: stored,
    header(name) {
      return stored[String(name).toLowerCase()];
    },
  };
}

function callableResponse() {
  const resHeaders = {};
  const res = {
    statusCode: 200,
    headersSent: false,
    body: undefined,
    setHeader(name, value) {
      resHeaders[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return resHeaders[name.toLowerCase()] ?? "";
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(payload) {
      res.body = payload;
      res.headersSent = true;
      return res;
    },
    on() {
      return res;
    },
    end() {
      res.headersSent = true;
    },
    write() {
      return true;
    },
  };
  return res;
}

async function invokeCallable(callable, data) {
  const req = callableRequest(data);
  const res = callableResponse();
  await callable(req, res);
  return { statusCode: res.statusCode, body: res.body };
}

describe("moderateSession adminOps", () => {
  it("appends one adminOps doc after each moderate action", async () => {
    for (const action of ["end", "resetBoard", "cleanupCode"]) {
      const db = createModerateDb({
        annotations: [{ status: "active" }],
        questions: [{ status: "open" }],
      });
      await moderateSession(db, SESSION_ID, action, ADMIN_UID);
      const ops = db.adminOps();
      assert.equal(ops.length, 1, action);
      assert.equal(ops[0].kind, "moderate");
      assert.equal(ops[0].action, action);
      assert.equal(ops[0].byUid, ADMIN_UID);
      assert.match(ops[0].at, /^\d{4}-\d{2}-\d{2}T/);
      assert.equal(ops[0].annotationIds, undefined);
      assert.equal(ops[0].noticeId, undefined);
      assert.equal(ops[0].summary, undefined);
      assert.equal(db.updateCount(), 1, action);
    }
  });

  it("still moderates when the adminOps append fails", async () => {
    const db = createModerateDb({ adminOpsThrows: true });
    await moderateSession(db, SESSION_ID, "end", ADMIN_UID);
    assert.equal(db.updateCount(), 1);
    assert.equal(db.adminOps().length, 0);
  });

  it("does not append adminOps when the session is missing", async () => {
    const db = createModerateDb({ exists: false });
    await assert.rejects(
      () => moderateSession(db, SESSION_ID, "end", ADMIN_UID),
      (error) => {
        assert.equal(error.code, "not-found");
        return true;
      },
    );
    assert.equal(db.adminOps().length, 0);
    assert.equal(db.updateCount(), 0);
  });

  it("stamps sessionResetAt with the completion time after the sweep", async () => {
    const startAt = "2026-12-31T15:00:00.000Z";
    const completeAt = "2026-12-31T15:00:01.000Z";
    const stamps = [startAt, completeAt];
    const RealDate = Date;
    let stampIndex = 0;
    class SteppingDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) {
          super(stamps[Math.min(stampIndex, stamps.length - 1)]);
          stampIndex += 1;
        } else {
          super(...args);
        }
      }
      static now() {
        return RealDate.parse(stamps[Math.min(stampIndex, stamps.length - 1)]);
      }
    }
    globalThis.Date = SteppingDate;
    try {
      const db = createModerateDb({
        annotations: [{ status: "active" }],
        questions: [{ status: "open" }],
      });
      await moderateSession(db, SESSION_ID, "resetBoard", ADMIN_UID);
      assert.equal(db.annotations()[0].updatedAt, startAt);
      assert.equal(db.session().sessionResetAt, completeAt);
      assert.notEqual(db.session().sessionResetAt, startAt);
    } finally {
      globalThis.Date = RealDate;
    }
  });
});

describe("adminListSessionOps", () => {
  it("returns newest adminOps first and caps at 30", async () => {
    const { listSessionOps } = await import("../../admin/listSessionOps.mjs");
    const stored = Array.from({ length: 31 }, (_, index) => ({
      id: `op-${index}`,
      kind: "moderate",
      action: "end",
      at: atFor(index),
      byUid: ADMIN_UID,
    }));
    const result = await listSessionOps(createOpsListDb(stored), SESSION_ID);
    assert.equal(result.ops.length, 30);
    assert.equal(result.ops[0].id, "op-30");
    assert.equal(result.ops[0].at, atFor(30));
    assert.equal(result.ops[29].id, "op-1");
    assert.equal(result.ops[29].at, atFor(1));
    assert.equal(
      result.ops.some((op) => op.id === "op-0"),
      false,
    );
    assert.equal(result.ops[0].undoState, "none");
  });

  it("rejects a non-admin list", async () => {
    const { adminListSessionOps } = await import("../../admin/listSessionOps.mjs");
    await assert.rejects(
      () =>
        adminListSessionOps.run({
          data: { sessionId: SESSION_ID },
          auth: { uid: "user-1", token: { admin: false, email_verified: true } },
        }),
      (error) => {
        assert.equal(error.code, "permission-denied");
        assert.equal(error.message, "Admin access required.");
        return true;
      },
    );
  });

  it("rejects a list without a sessionId before reading Firestore", async () => {
    const { adminListSessionOps } = await import("../../admin/listSessionOps.mjs");
    await assert.rejects(
      () =>
        adminListSessionOps.run({
          data: {},
          auth: { uid: ADMIN_UID, token: { admin: true, email_verified: true } },
        }),
      (error) => {
        assert.equal(error.code, "invalid-argument");
        assert.equal(error.message, "sessionId is required.");
        return true;
      },
    );
  });

  it("enforces App Check on adminListSessionOps outside the emulator", async () => {
    assert.equal(resolveEnforceAppCheck(), true);
    const { adminListSessionOps } = await import("../../admin/listSessionOps.mjs");
    const response = await invokeCallable(adminListSessionOps, { sessionId: SESSION_ID });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body?.error?.status, "UNAUTHENTICATED");
    assert.equal(response.body?.error?.message, "Unauthenticated");
  });
});
