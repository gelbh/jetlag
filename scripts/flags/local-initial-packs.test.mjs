import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createLocalInitialFlagPack } from "./create-local-initial-flag-pack.mjs";
import { PACK_FLAG_OVERRIDES } from "./local-initial-packs.mjs";
import { LOCAL_OVERRIDE_CATALOG } from "./local-override-catalog.mjs";

const handDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "flag-overrides");
const leakName = "zz-test-only.png";

const HAND_KEYS = [
  "continent-oceania",
  "dcc",
  "dlr",
  "fingal",
  "metro-portland-maine",
  "metro-prince-rupert",
  "prefecture-osaka",
  "redbridge",
  "region-kansai",
  "region-kanto",
  "sdcc",
  "staten-island",
];

const PACK_SEGMENT_COUNTS = {
  "amsterdam-stadsdeel": 9,
  "brisbane-ward": 26,
  "singapore-planning": 55,
  "utrecht-wijk": 10,
  "wroclaw-dzielnica": 48,
};

describe("createLocalInitialFlagPack ensure outDir", () => {
  it("writes only into the provided staging dir", async () => {
    const staging = await mkdtemp(path.join(os.tmpdir(), "flag-pack-"));
    const beforeHand = new Set(await readdir(handDir));
    try {
      const pack = createLocalInitialFlagPack({
        rows: [{ id: "zz-test-only", name: "Test Only" }],
        identityPrefix: "test",
        altSuffix: "Test",
      });
      await pack.ensureOverridePngs(staging);
      const staged = await readdir(staging);
      assert.deepEqual(staged, [leakName]);
      const afterHand = new Set(await readdir(handDir));
      assert.equal(afterHand.has(leakName), false);
      assert.deepEqual([...afterHand].sort(), [...beforeHand].sort());
    } finally {
      await rm(staging, { recursive: true, force: true });
      // Red run may still leak into hand dir before the factory fix.
      await rm(path.join(handDir, leakName), { force: true });
    }
  });
});

describe("local initial packs registry", () => {
  it("covers each city table and stays disjoint from the hand catalog", () => {
    assert.equal(Object.keys(PACK_FLAG_OVERRIDES).length, 148);
    assert.equal(typeof PACK_FLAG_OVERRIDES["ams-centrum"], "object");
    assert.equal(typeof PACK_FLAG_OVERRIDES["ang-mo-kio"], "object");

    for (const [prefix, count] of Object.entries(PACK_SEGMENT_COUNTS)) {
      const actual = Object.values(PACK_FLAG_OVERRIDES).filter((entry) =>
        entry.identity.startsWith(`local:${prefix}:`),
      ).length;
      assert.equal(actual, count, prefix);
    }

    assert.deepEqual(Object.keys(LOCAL_OVERRIDE_CATALOG).sort(), [...HAND_KEYS].sort());
    for (const key of HAND_KEYS) {
      assert.equal(LOCAL_OVERRIDE_CATALOG[key].file, `${key}.png`);
    }

    const overlap = Object.keys(LOCAL_OVERRIDE_CATALOG).filter((key) =>
      Object.hasOwn(PACK_FLAG_OVERRIDES, key),
    );
    assert.deepEqual(overlap, []);
  });
});
