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
  return {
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
            async set(data) {
              docs.set(id, data);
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
    _docs: docs,
  };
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
});

describe("opsNoticeTemplates archive", () => {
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
