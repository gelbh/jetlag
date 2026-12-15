import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  listOpsNoticeTemplates,
  SEED_OPS_NOTICE_TEMPLATES,
  seedOpsNoticeTemplatesIfEmpty,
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
