import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildModAdminSeed, clearPriorAdminOps, parseSeedTargets } from "./seed-local.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const seedScript = resolve(root, "scripts/dev/seed-local.mjs");

function runSeed(args) {
  const env = { ...process.env };
  delete env.FIRESTORE_EMULATOR_HOST;
  delete env.FIREBASE_AUTH_EMULATOR_HOST;
  return spawnSync(process.execPath, [seedScript, ...args], {
    cwd: root,
    encoding: "utf8",
    env,
  });
}

function boardState(id, data) {
  const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  const geometryJson = typeof data.geometryJson === "string" ? data.geometryJson : "";
  return {
    id,
    status: typeof data.status === "string" ? data.status : "active",
    thermometerAnswer: metadata.thermometerAnswer ?? null,
    hotterTowards: metadata.hotterTowards ?? null,
    geometryDigest: createHash("sha256").update(geometryJson).digest("hex"),
  };
}

describe("parseSeedTargets", () => {
  it("returns the explicit target list", () => {
    assert.deepEqual(parseSeedTargets(["--targets=base"]), ["base"]);
    assert.deepEqual(parseSeedTargets(["--targets=base,session"]), ["base", "session"]);
    assert.deepEqual(parseSeedTargets(["--targets=base,mod-admin"]), ["base", "mod-admin"]);
  });

  it("rejects a missing list, all, and unknown names", () => {
    assert.throws(() => parseSeedTargets([]), /--targets=/);
    assert.throws(() => parseSeedTargets(["--targets=all"]), /all/);
    assert.throws(() => parseSeedTargets(["--targets=base,insights"]), /insights/);
  });
});

describe("seed-local CLI targets", () => {
  it("rejects missing --targets", () => {
    const result = runSeed([]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing --targets/);
  });

  it("rejects --targets=all", () => {
    const result = runSeed(["--targets=all"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--targets=all/);
  });

  it("rejects an unknown target", () => {
    const result = runSeed(["--targets=nope"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unknown seed target/);
  });
});

describe("seed catalog", () => {
  it("uses a <targets> entry and tags mod-admin with undo", () => {
    const catalog = JSON.parse(readFileSync(resolve(root, "seed-catalog.json"), "utf8"));
    assert.equal(typeof catalog.entry, "string");
    assert.ok(catalog.entry.includes("<targets>"));
    const modAdmin = catalog.surfaces.find((surface) => surface.id === "mod-admin");
    assert.ok(modAdmin);
    assert.ok(modAdmin.match.keywords.includes("undo"));
  });
});

describe("mod-admin soft-delete receipt", () => {
  it("matches before and after to the seeded annotation states", () => {
    const seed = buildModAdminSeed({
      hostUid: "host-1",
      byUid: "admin-1",
    });
    const deleted = seed.annotations.find((entry) => entry.data.status === "deleted");
    assert.ok(deleted);
    const beforeAnnotation = seed.deletedPinBefore;
    assert.equal(beforeAnnotation.status, "active");
    assert.deepEqual(seed.receipt.before, [boardState(deleted.id, beforeAnnotation)]);
    assert.deepEqual(seed.receipt.after, [boardState(deleted.id, deleted.data)]);
    assert.equal(seed.receipt.kind, "board");
    assert.equal(seed.receipt.action, "softDeleteAnnotation");
    assert.deepEqual(seed.receipt.annotationIds, [deleted.id]);
  });
});

function fakeAdminOpsCollection(initialDocs) {
  const docs = new Map(initialDocs.map((entry) => [entry.id, { ...entry.data }]));
  return {
    async get() {
      return {
        docs: [...docs.entries()].map(([id, data]) => ({
          id,
          data: () => data,
          ref: {
            delete: async () => {
              docs.delete(id);
            },
          },
        })),
      };
    },
    ids() {
      return [...docs.keys()].sort();
    },
  };
}

describe("mod-admin reseed adminOps", () => {
  it("drops every prior receipt so later restores cannot stale the seeded undo", async () => {
    const adminOps = fakeAdminOpsCollection([
      { id: "mod-undo-soft-delete", data: { action: "softDeleteAnnotation" } },
      { id: "later-restore", data: { action: "restoreAnnotation" } },
    ]);
    await clearPriorAdminOps(adminOps);
    assert.deepEqual(adminOps.ids(), []);
  });
});
