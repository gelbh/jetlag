import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HttpsError } from "firebase-functions/v2/https";
import { listAndSeedOpsNoticeTemplates } from "../../admin/listOpsNoticeTemplates.mjs";
import {
  archiveOpsNoticeTemplate,
  listOpsNoticeTemplates,
  OPS_NOTICE_TEMPLATE_ACTIVE_MAX,
  reorderOpsNoticeTemplates,
  SEED_OPS_NOTICE_TEMPLATES,
  seedOpsNoticeTemplatesIfEmpty,
  upsertOpsNoticeTemplate,
} from "../../admin/opsNoticeTemplates.mjs";

const MIRRORED_SEEDS = [
  {
    id: "pause",
    label: "Pause",
    text: "Pause play. Support is checking the board.",
    tone: "warn",
    ttlSeconds: 60,
  },
  {
    id: "resume",
    label: "Resume",
    text: "You can resume. The board is back in play.",
    tone: "info",
    ttlSeconds: 30,
  },
  {
    id: "fair-play",
    label: "Fair play",
    text: "Stay in bounds and keep answers honest.",
    tone: "warn",
    ttlSeconds: 45,
  },
  {
    id: "hold",
    label: "Hold position",
    text: "Hold your position. Do not move until support says so.",
    tone: "warn",
    ttlSeconds: 90,
  },
  {
    id: "wrap-up",
    label: "Wrap up",
    text: "This round is wrapping up. Head to the meetup point.",
    tone: "info",
    ttlSeconds: 60,
  },
];

function createTemplatesDb(initial = new Map()) {
  const docs = new Map(initial);
  const db = {
    _docs: docs,
    _writes: [],
    _commits: 0,
    _failCommit: false,
    collection(name) {
      assert.equal(name, "opsNoticeTemplates");
      return {
        async get() {
          return {
            empty: docs.size === 0,
            docs: [...docs.entries()].map(([id, data]) => ({
              id,
              data: () => data,
            })),
          };
        },
        doc(id) {
          return {
            id,
            async set(data, options) {
              const stored = { ...data };
              db._writes.push({ id, data: stored, op: "set" });
              if (options?.merge) {
                docs.set(id, { ...(docs.get(id) ?? {}), ...stored });
                return;
              }
              docs.set(id, stored);
            },
            async update(data) {
              const prev = docs.get(id);
              if (!prev) {
                throw new Error(`missing doc ${id}`);
              }
              const stored = { ...data };
              db._writes.push({ id, data: stored, op: "update" });
              docs.set(id, { ...prev, ...stored });
            },
            async get() {
              const data = docs.get(id);
              return { exists: Boolean(data), id, data: () => data };
            },
          };
        },
        where(field, op, value) {
          assert.equal(field, "active");
          assert.equal(op, "==");
          return {
            async get() {
              const filtered = [...docs.entries()].filter(([, d]) => d.active === value);
              return {
                empty: filtered.length === 0,
                size: filtered.length,
                docs: filtered.map(([id, data]) => ({ id, data: () => data })),
              };
            },
          };
        },
      };
    },
    batch() {
      const pending = [];
      return {
        set(ref, data) {
          pending.push({ id: ref.id, data: { ...data }, merge: false });
        },
        update(ref, data) {
          pending.push({ id: ref.id, data: { ...data }, merge: true });
        },
        async commit() {
          return commitPending(db, docs, pending);
        },
      };
    },
    async runTransaction(fn) {
      const pending = [];
      const tx = {
        async get(target) {
          return target.get();
        },
        set(ref, data) {
          pending.push({ id: ref.id, data: { ...data }, merge: false });
        },
        update(ref, data) {
          pending.push({ id: ref.id, data: { ...data }, merge: true });
        },
      };
      const result = await fn(tx);
      await commitPending(db, docs, pending);
      return result;
    },
  };
  return db;
}

function commitPending(db, docs, pending) {
  if (pending.length === 0) {
    return;
  }
  if (db._failCommit) {
    throw new Error("commit failed");
  }
  for (const op of pending) {
    if (op.merge) {
      docs.set(op.id, { ...(docs.get(op.id) ?? {}), ...op.data });
    } else {
      docs.set(op.id, op.data);
    }
  }
  db._commits += 1;
  db._writes.push(...pending);
}

function templateDoc(overrides = {}) {
  return {
    label: "Label",
    text: "Notice text",
    tone: "info",
    ttlSeconds: 30,
    active: true,
    sortOrder: 0,
    updatedAt: "t",
    updatedByUid: "u",
    ...overrides,
  };
}

function snapshotDocs(db) {
  return JSON.parse(JSON.stringify(Object.fromEntries(db._docs)));
}

function assertHttpsError(code) {
  return (error) => {
    assert.ok(error instanceof HttpsError);
    assert.equal(error.code, code);
    return true;
  };
}

describe("opsNoticeTemplates seed/list", () => {
  it("seeds five defaults when empty and does not duplicate on second call", async () => {
    const db = createTemplatesDb();
    const first = await seedOpsNoticeTemplatesIfEmpty(db, "admin-1");
    assert.equal(first.seeded, true);
    assert.equal(db._docs.size, SEED_OPS_NOTICE_TEMPLATES.length);
    assert.equal(SEED_OPS_NOTICE_TEMPLATES.length, 5);
    assert.deepEqual(SEED_OPS_NOTICE_TEMPLATES, MIRRORED_SEEDS);

    for (const [index, seed] of MIRRORED_SEEDS.entries()) {
      const stored = db._docs.get(seed.id);
      assert.ok(stored, `missing seed ${seed.id}`);
      assert.equal(stored.label, seed.label);
      assert.equal(stored.text, seed.text);
      assert.equal(stored.tone, seed.tone);
      assert.equal(stored.ttlSeconds, seed.ttlSeconds);
      assert.equal(stored.active, true);
      assert.equal(stored.sortOrder, index);
      assert.equal(stored.updatedByUid, "admin-1");
      assert.equal(Number.isNaN(Date.parse(stored.updatedAt)), false);
    }

    const second = await seedOpsNoticeTemplatesIfEmpty(db, "admin-1");
    assert.equal(second.seeded, false);
    assert.equal(db._docs.size, SEED_OPS_NOTICE_TEMPLATES.length);
  });

  it("commits every seed write together", async () => {
    const db = createTemplatesDb();
    await seedOpsNoticeTemplatesIfEmpty(db, "admin-1");
    assert.equal(db._commits, 1);
    assert.equal(db._writes.length, SEED_OPS_NOTICE_TEMPLATES.length);
  });

  it("leaves the collection empty when seed commit fails so a later seed can finish", async () => {
    const db = createTemplatesDb();
    db._failCommit = true;
    await assert.rejects(() => seedOpsNoticeTemplatesIfEmpty(db, "admin-1"));
    assert.equal(db._docs.size, 0);

    db._failCommit = false;
    const seeded = await seedOpsNoticeTemplatesIfEmpty(db, "admin-1");
    assert.equal(seeded.seeded, true);
    assert.equal(db._docs.size, SEED_OPS_NOTICE_TEMPLATES.length);
  });

  it("does not seed when another template is already stored in the commit snapshot", async () => {
    const db = createTemplatesDb();
    const run = db.runTransaction.bind(db);
    db.runTransaction = async (fn) => {
      db._docs.set("other", templateDoc({ label: "Other", text: "Already there" }));
      return run(fn);
    };

    const seeded = await seedOpsNoticeTemplatesIfEmpty(db, "admin-1");
    assert.equal(seeded.seeded, false);
    assert.equal(db._docs.size, 1);
    assert.equal(db._docs.has("pause"), false);
  });

  it("list returns active only ordered by sortOrder", async () => {
    const db = createTemplatesDb(
      new Map([
        [
          "b",
          {
            label: "B",
            text: "b",
            tone: "info",
            ttlSeconds: 30,
            active: true,
            sortOrder: 1,
            updatedAt: "t",
            updatedByUid: "u",
          },
        ],
        [
          "a",
          {
            label: "A",
            text: "a",
            tone: "info",
            ttlSeconds: 30,
            active: true,
            sortOrder: 0,
            updatedAt: "t",
            updatedByUid: "u",
          },
        ],
        [
          "x",
          {
            label: "X",
            text: "x",
            tone: "info",
            ttlSeconds: 30,
            active: false,
            sortOrder: 2,
            updatedAt: "t",
            updatedByUid: "u",
          },
        ],
      ]),
    );
    const { templates } = await listOpsNoticeTemplates(db, { includeArchived: false });
    assert.deepEqual(
      templates.map((t) => t.id),
      ["a", "b"],
    );
    assert.deepEqual(templates[0], {
      id: "a",
      label: "A",
      text: "a",
      tone: "info",
      ttlSeconds: 30,
      active: true,
      sortOrder: 0,
      updatedAt: "t",
      updatedByUid: "u",
    });
  });

  it("list includes archived templates when includeArchived is set", async () => {
    const active = {
      label: "A",
      text: "a",
      tone: "info",
      ttlSeconds: 30,
      active: true,
      sortOrder: 1,
      updatedAt: "t",
      updatedByUid: "u",
    };
    const archived = {
      label: "X",
      text: "x",
      tone: "warn",
      ttlSeconds: 45,
      active: false,
      sortOrder: 0,
      updatedAt: "t",
      updatedByUid: "u",
    };
    const db = createTemplatesDb(
      new Map([
        ["a", active],
        ["x", archived],
      ]),
    );
    const { templates } = await listOpsNoticeTemplates(db, { includeArchived: true });
    assert.deepEqual(
      templates.map((template) => template.id),
      ["x", "a"],
    );
  });
});

describe("opsNoticeTemplates upsert", () => {
  it("creates an active template with clamped text, tone, ttl, and label", async () => {
    const db = createTemplatesDb();
    const created = await upsertOpsNoticeTemplate(
      db,
      {
        id: "custom",
        label: "  Custom  ",
        text: "  Hello board  ",
        tone: "warn",
        ttlSeconds: 5,
      },
      "admin-1",
    );

    const stored = db._docs.get("custom");
    assert.equal(stored.label, "Custom");
    assert.equal(stored.text, "Hello board");
    assert.equal(stored.tone, "warn");
    assert.equal(stored.ttlSeconds, 10);
    assert.equal(stored.active, true);
    assert.equal(stored.sortOrder, 0);
    assert.equal(stored.updatedByUid, "admin-1");
    assert.equal(Number.isNaN(Date.parse(stored.updatedAt)), false);
    assert.equal(created.id, "custom");
    assert.equal(created.label, "Custom");
    assert.equal(created.ttlSeconds, 10);
  });

  it("updates an existing template and keeps sortOrder and active", async () => {
    const db = createTemplatesDb(
      new Map([["custom", templateDoc({ label: "Old", text: "old text", sortOrder: 4 })]]),
    );
    await upsertOpsNoticeTemplate(
      db,
      {
        id: "custom",
        label: "New",
        text: "new text",
        tone: "warn",
        ttlSeconds: 40,
      },
      "admin-2",
    );
    const stored = db._docs.get("custom");
    assert.equal(stored.label, "New");
    assert.equal(stored.text, "new text");
    assert.equal(stored.tone, "warn");
    assert.equal(stored.ttlSeconds, 40);
    assert.equal(stored.active, true);
    assert.equal(stored.sortOrder, 4);
    assert.equal(stored.updatedByUid, "admin-2");
  });

  it("rejects invalid text, tone, ttl, and label", async () => {
    const db = createTemplatesDb();
    const base = {
      id: "custom",
      label: "Custom",
      text: "Hello board",
      tone: "info",
      ttlSeconds: 30,
    };

    await assert.rejects(
      () => upsertOpsNoticeTemplate(db, { ...base, text: "  " }, "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    await assert.rejects(
      () => upsertOpsNoticeTemplate(db, { ...base, tone: "loud" }, "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    await assert.rejects(
      () => upsertOpsNoticeTemplate(db, { ...base, ttlSeconds: "slow" }, "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    await assert.rejects(
      () => upsertOpsNoticeTemplate(db, { ...base, label: "" }, "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    await assert.rejects(
      () => upsertOpsNoticeTemplate(db, { ...base, label: "x".repeat(33) }, "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    assert.equal(db._docs.size, 0);
  });

  it("rejects a Firestore-reserved id before writing", async () => {
    const db = createTemplatesDb();
    await assert.rejects(
      () =>
        upsertOpsNoticeTemplate(
          db,
          {
            id: "__example__",
            label: "Example",
            text: "Hello board",
            tone: "info",
            ttlSeconds: 30,
          },
          "admin-1",
        ),
      assertHttpsError("invalid-argument"),
    );
    assert.equal(db._docs.size, 0);
  });

  it("rejects a create when 20 templates are already active", async () => {
    const entries = Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX }, (_, index) => [
      `id-${index}`,
      templateDoc({ label: `L${index}`, text: `text ${index}`, sortOrder: index }),
    ]);
    const db = createTemplatesDb(new Map(entries));
    const before = snapshotDocs(db);

    await assert.rejects(
      () =>
        upsertOpsNoticeTemplate(
          db,
          {
            id: "extra",
            label: "Extra",
            text: "One more notice",
            tone: "info",
            ttlSeconds: 30,
          },
          "admin-1",
        ),
      assertHttpsError("failed-precondition"),
    );
    assert.deepEqual(snapshotDocs(db), before);
    assert.equal(db._docs.has("extra"), false);
  });

  it("updates an existing active template when the active cap is full", async () => {
    const entries = Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX }, (_, index) => [
      `id-${index}`,
      templateDoc({ label: `L${index}`, text: `text ${index}`, sortOrder: index }),
    ]);
    const db = createTemplatesDb(new Map(entries));

    await upsertOpsNoticeTemplate(
      db,
      {
        id: "id-0",
        label: "Renamed",
        text: "Updated copy",
        tone: "warn",
        ttlSeconds: 45,
      },
      "admin-2",
    );

    const stored = db._docs.get("id-0");
    assert.equal(stored.label, "Renamed");
    assert.equal(stored.text, "Updated copy");
    assert.equal(stored.tone, "warn");
    assert.equal(stored.ttlSeconds, 45);
    assert.equal(stored.active, true);
    assert.equal(stored.sortOrder, 0);
    assert.equal(db._docs.size, OPS_NOTICE_TEMPLATE_ACTIVE_MAX);
  });

  it("places a new template after the highest sortOrder", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ sortOrder: 0 })],
        ["b", templateDoc({ sortOrder: 4, active: false })],
      ]),
    );
    await upsertOpsNoticeTemplate(
      db,
      {
        id: "custom",
        label: "Custom",
        text: "Hello board",
        tone: "info",
        ttlSeconds: 30,
      },
      "admin-1",
    );
    assert.equal(db._docs.get("custom").sortOrder, 5);
    assert.equal(db._docs.get("custom").active, true);
    assert.equal(db._docs.get("a").sortOrder, 0);
    assert.equal(db._docs.get("b").sortOrder, 4);
  });

  it("reactivates an archived template and writes owned fields only", async () => {
    const db = createTemplatesDb(
      new Map([
        [
          "custom",
          templateDoc({
            active: false,
            label: "Old",
            text: "old text",
            sortOrder: 4,
            legacyNote: "keep",
          }),
        ],
      ]),
    );

    const result = await upsertOpsNoticeTemplate(
      db,
      {
        id: "custom",
        label: "New",
        text: "new text",
        tone: "warn",
        ttlSeconds: 40,
      },
      "admin-2",
    );

    const write = db._writes.at(-1);
    assert.deepEqual(Object.keys(write.data).sort(), [
      "active",
      "label",
      "sortOrder",
      "text",
      "tone",
      "ttlSeconds",
      "updatedAt",
      "updatedByUid",
    ]);
    assert.equal(write.data.active, true);
    const stored = db._docs.get("custom");
    assert.equal(stored.active, true);
    assert.equal(stored.label, "New");
    assert.equal(stored.text, "new text");
    assert.equal(stored.tone, "warn");
    assert.equal(stored.ttlSeconds, 40);
    assert.equal(stored.sortOrder, 5);
    assert.equal(stored.legacyNote, "keep");
    assert.equal(result.active, true);
    assert.equal(result.sortOrder, 5);
  });

  it("rejects reactivating an archived template when already at the active cap", async () => {
    const entries = Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX }, (_, index) => [
      `id-${index}`,
      templateDoc({ label: `L${index}`, text: `text ${index}`, sortOrder: index }),
    ]);
    entries.push([
      "archived",
      templateDoc({
        active: false,
        label: "Archived",
        text: "was archived",
        sortOrder: 99,
      }),
    ]);
    const db = createTemplatesDb(new Map(entries));

    await assert.rejects(
      () =>
        upsertOpsNoticeTemplate(
          db,
          {
            id: "archived",
            label: "Back",
            text: "should not revive",
            tone: "info",
            ttlSeconds: 30,
          },
          "admin-1",
        ),
      assertHttpsError("failed-precondition"),
    );
    assert.equal(db._docs.get("archived").active, false);
  });

  it("rejects a create when the transaction snapshot is already at the active cap", async () => {
    const entries = Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX - 1 }, (_, index) => [
      `id-${index}`,
      templateDoc({ label: `L${index}`, text: `text ${index}`, sortOrder: index }),
    ]);
    const db = createTemplatesDb(new Map(entries));
    const run = db.runTransaction.bind(db);
    db.runTransaction = async (fn) => {
      db._docs.set("racer", templateDoc({ label: "Racer", text: "Race text", sortOrder: 50 }));
      return run(fn);
    };

    await assert.rejects(
      () =>
        upsertOpsNoticeTemplate(
          db,
          {
            id: "extra",
            label: "Extra",
            text: "One more notice",
            tone: "info",
            ttlSeconds: 30,
          },
          "admin-1",
        ),
      assertHttpsError("failed-precondition"),
    );
    assert.equal(db._docs.has("extra"), false);
    assert.equal(db._docs.size, OPS_NOTICE_TEMPLATE_ACTIVE_MAX);
  });
});

describe("opsNoticeTemplates archive", () => {
  it("returns the record committed inside the archive transaction", async () => {
    const db = createTemplatesDb(new Map([["pause", templateDoc({ label: "Old", sortOrder: 0 })]]));
    const run = db.runTransaction.bind(db);
    db.runTransaction = async (fn) => {
      db._docs.set("pause", { ...db._docs.get("pause"), label: "New" });
      return run(fn);
    };

    const archived = await archiveOpsNoticeTemplate(db, "pause", "admin-1");
    assert.equal(archived.label, "New");
    assert.equal(db._docs.get("pause").label, "New");
    assert.equal(db._docs.get("pause").active, false);
  });

  it("rejects a Firestore-reserved id", async () => {
    const db = createTemplatesDb(new Map([["__example__", templateDoc()]]));
    await assert.rejects(
      () => archiveOpsNoticeTemplate(db, "__example__", "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    assert.equal(db._docs.get("__example__").active, true);
  });

  it("sets active false and a second archive stays archived", async () => {
    const db = createTemplatesDb(
      new Map([["pause", templateDoc({ label: "Pause", sortOrder: 0 })]]),
    );
    await archiveOpsNoticeTemplate(db, "pause", "admin-1");
    const archived = db._docs.get("pause");
    assert.equal(archived.active, false);
    assert.equal(archived.updatedByUid, "admin-1");
    assert.equal(archived.label, "Pause");
    const stampedAt = archived.updatedAt;

    await archiveOpsNoticeTemplate(db, "pause", "admin-2");
    const again = db._docs.get("pause");
    assert.equal(again.active, false);
    assert.equal(again.updatedAt, stampedAt);
    assert.equal(again.updatedByUid, "admin-1");
  });

  it("writes only active false and stamps", async () => {
    const db = createTemplatesDb(
      new Map([["pause", templateDoc({ label: "Pause", sortOrder: 0, legacyNote: "keep" })]]),
    );

    await archiveOpsNoticeTemplate(db, "pause", "admin-1");

    assert.equal(db._writes.length, 1);
    assert.deepEqual(Object.keys(db._writes[0].data).sort(), [
      "active",
      "updatedAt",
      "updatedByUid",
    ]);
    assert.equal(db._writes[0].data.active, false);
    const stored = db._docs.get("pause");
    assert.equal(stored.active, false);
    assert.equal(stored.label, "Pause");
    assert.equal(stored.legacyNote, "keep");
    assert.equal(stored.sortOrder, 0);
  });

  it("rejects an unknown template id", async () => {
    const db = createTemplatesDb();
    await assert.rejects(
      () => archiveOpsNoticeTemplate(db, "missing", "admin-1"),
      assertHttpsError("not-found"),
    );
  });
});

describe("opsNoticeTemplates reorder", () => {
  it("rewrites sortOrder for the active id list and leaves archived rows", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0 })],
        ["b", templateDoc({ label: "B", sortOrder: 1 })],
        ["x", templateDoc({ label: "X", sortOrder: 5, active: false })],
      ]),
    );

    await reorderOpsNoticeTemplates(db, ["b", "a"], "admin-1");

    assert.equal(db._docs.get("b").sortOrder, 0);
    assert.equal(db._docs.get("a").sortOrder, 1);
    assert.equal(db._docs.get("b").updatedByUid, "admin-1");
    assert.equal(db._docs.get("a").updatedByUid, "admin-1");
    assert.equal(db._docs.get("x").sortOrder, 5);
    assert.equal(db._docs.get("x").updatedByUid, "u");
    assert.equal(db._docs.get("b").label, "B");
    assert.equal(db._docs.get("a").active, true);
  });

  it("writes only sortOrder and stamps in one batch", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0, legacyNote: "keep-a" })],
        ["b", templateDoc({ label: "B", sortOrder: 1, legacyNote: "keep-b" })],
      ]),
    );

    await reorderOpsNoticeTemplates(db, ["b", "a"], "admin-1");

    assert.equal(db._writes.length, 2);
    for (const write of db._writes) {
      assert.deepEqual(Object.keys(write.data).sort(), ["sortOrder", "updatedAt", "updatedByUid"]);
    }
    assert.equal(db._commits, 1);
    assert.equal(db._docs.get("b").sortOrder, 0);
    assert.equal(db._docs.get("a").sortOrder, 1);
    assert.equal(db._docs.get("b").label, "B");
    assert.equal(db._docs.get("a").legacyNote, "keep-a");
    assert.equal(db._docs.get("b").legacyNote, "keep-b");
  });

  it("does not change sortOrder when reorder commit fails", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0 })],
        ["b", templateDoc({ label: "B", sortOrder: 1 })],
      ]),
    );
    db._failCommit = true;

    await assert.rejects(() => reorderOpsNoticeTemplates(db, ["b", "a"], "admin-1"));
    assert.equal(db._docs.get("a").sortOrder, 0);
    assert.equal(db._docs.get("b").sortOrder, 1);
    assert.equal(db._docs.get("a").updatedByUid, "u");
  });

  it("rejects an unknown id and does not write", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0 })],
        ["b", templateDoc({ label: "B", sortOrder: 1 })],
      ]),
    );
    const before = snapshotDocs(db);

    await assert.rejects(
      () => reorderOpsNoticeTemplates(db, ["b", "missing"], "admin-1"),
      assertHttpsError("invalid-argument"),
    );
    assert.deepEqual(snapshotDocs(db), before);
  });

  it("rejects an archived id and does not write", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0 })],
        ["x", templateDoc({ label: "X", sortOrder: 1, active: false })],
      ]),
    );
    const before = snapshotDocs(db);

    await assert.rejects(
      () => reorderOpsNoticeTemplates(db, ["a", "x"], "admin-1"),
      assertHttpsError("failed-precondition"),
    );
    assert.deepEqual(snapshotDocs(db), before);
  });

  it("rejects a partial active id list and does not write", async () => {
    const db = createTemplatesDb(
      new Map([
        ["a", templateDoc({ label: "A", sortOrder: 0 })],
        ["b", templateDoc({ label: "B", sortOrder: 1 })],
      ]),
    );
    const before = snapshotDocs(db);

    await assert.rejects(
      () => reorderOpsNoticeTemplates(db, ["b"], "admin-1"),
      assertHttpsError("failed-precondition"),
    );
    assert.deepEqual(snapshotDocs(db), before);
  });
});

describe("adminListOpsNoticeTemplates seed then list", () => {
  it("seeds an empty collection then returns the active templates", async () => {
    const db = createTemplatesDb();
    const first = await listAndSeedOpsNoticeTemplates(db, "admin-1");
    assert.equal(db._docs.size, SEED_OPS_NOTICE_TEMPLATES.length);
    assert.deepEqual(
      first.templates.map((template) => template.id),
      SEED_OPS_NOTICE_TEMPLATES.map((template) => template.id),
    );

    const second = await listAndSeedOpsNoticeTemplates(db, "admin-2");
    assert.equal(second.templates.length, SEED_OPS_NOTICE_TEMPLATES.length);
    assert.equal(db._docs.size, SEED_OPS_NOTICE_TEMPLATES.length);
    assert.equal(db._docs.get("pause").updatedByUid, "admin-1");
  });

  it("does not reseed when only archived templates remain", async () => {
    const db = createTemplatesDb(
      new Map([["old", templateDoc({ label: "Old", active: false, sortOrder: 0 })]]),
    );
    const { templates } = await listAndSeedOpsNoticeTemplates(db, "admin-1");
    assert.deepEqual(templates, []);
    assert.equal(db._docs.size, 1);
    assert.equal(db._docs.get("old").active, false);
  });
});
