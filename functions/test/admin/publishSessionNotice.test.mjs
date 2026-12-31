import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildNoticeDocument,
  clampNoticeTtlSeconds,
  normalizeNoticeText,
  normalizeNoticeTone,
  publishSessionNotice,
  SESSION_NOTICE_TEXT_MAX,
  SESSION_NOTICE_TTL_DEFAULT,
} from "../../admin/publishSessionNotice.mjs";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createNoticeDb(options = {}) {
  const notices = new Map();
  const adminOps = [];
  let seq = 0;
  const sessionRef = {
    async get() {
      return { exists: options.exists !== false, data: () => ({}) };
    },
    collection(name) {
      if (name === "notices") {
        return {
          where() {
            return { kind: "notices" };
          },
          doc(id) {
            const noticeId = id ?? `notice-${++seq}`;
            return { id: noticeId };
          },
        };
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
    notices: () => clone(Object.fromEntries(notices)),
    collection(name) {
      if (name !== "sessions") {
        throw new Error(`unexpected collection ${name}`);
      }
      return {
        doc() {
          return sessionRef;
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get() {
          const docs = [...notices.entries()]
            .filter(([, data]) => data.active === true)
            .map(([id, data]) => ({
              id,
              ref: { id },
              data: () => clone(data),
            }));
          return { docs, size: docs.length, empty: docs.length === 0 };
        },
        update(ref, patch) {
          notices.set(ref.id, { ...notices.get(ref.id), ...patch });
        },
        set(ref, data) {
          notices.set(ref.id, clone(data));
        },
      };
      return fn(tx);
    },
  };
}

describe("publishSessionNotice helpers", () => {
  it("clamps ttl to 10–120 with default 30", () => {
    assert.equal(clampNoticeTtlSeconds(undefined), SESSION_NOTICE_TTL_DEFAULT);
    assert.equal(clampNoticeTtlSeconds(5), 10);
    assert.equal(clampNoticeTtlSeconds(200), 120);
    assert.equal(clampNoticeTtlSeconds(45.6), 46);
  });

  it("normalizes notice text", () => {
    assert.equal(normalizeNoticeText("  hello  "), "hello");
    assert.equal(normalizeNoticeText(""), null);
    assert.equal(normalizeNoticeText("x".repeat(SESSION_NOTICE_TEXT_MAX + 1)), null);
  });

  it("normalizes tone", () => {
    assert.equal(normalizeNoticeTone(undefined), "info");
    assert.equal(normalizeNoticeTone("warn"), "warn");
    assert.equal(normalizeNoticeTone("loud"), null);
  });

  it("builds notice with expiry and optional supersede", () => {
    const notice = buildNoticeDocument({
      text: "Board fixed",
      tone: "info",
      ttlSeconds: 30,
      createdByUid: "admin-1",
      createdAt: "2026-11-07T18:00:00.000Z",
      supersedesNoticeId: "old-1",
    });
    assert.equal(notice.active, true);
    assert.equal(notice.expiresAt, "2026-11-07T18:00:30.000Z");
    assert.equal(notice.supersedesNoticeId, "old-1");
    assert.deepEqual(notice.dismissedBy, {});
  });
});

describe("publishSessionNotice adminOps", () => {
  it("appends one notice adminOps doc after a successful publish", async () => {
    const db = createNoticeDb();
    const result = await publishSessionNotice(
      db,
      "session-1",
      { text: "  Stay together  ", tone: "warn", ttlSeconds: 40 },
      "admin-1",
    );

    assert.equal(result.ok, true);
    assert.equal(db.notices()[result.noticeId].text, "Stay together");
    assert.equal(db.notices()[result.noticeId].tone, "warn");
    const ops = db.adminOps();
    assert.equal(ops.length, 1);
    assert.equal(ops[0].kind, "notice");
    assert.equal(ops[0].action, "publish");
    assert.equal(ops[0].byUid, "admin-1");
    assert.equal(ops[0].noticeId, result.noticeId);
    assert.equal(ops[0].summary, "Stay together");
    assert.match(ops[0].at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(ops[0].annotationIds, undefined);
  });

  it("still publishes when the adminOps append fails", async () => {
    const db = createNoticeDb({ adminOpsThrows: true });
    const result = await publishSessionNotice(db, "session-1", { text: "Hold" }, "admin-1");
    assert.equal(result.ok, true);
    assert.equal(db.adminOps().length, 0);
  });

  it("does not append adminOps when publish is rejected", async () => {
    const db = createNoticeDb();
    await assert.rejects(() =>
      publishSessionNotice(db, "session-1", { text: "", tone: "info" }, "admin-1"),
    );
    assert.equal(db.adminOps().length, 0);
    assert.deepEqual(db.notices(), {});
  });
});
