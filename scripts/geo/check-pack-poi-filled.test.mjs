import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  evaluatePackPoiFilled,
  listPacksWithPoi,
  listPoiBundleDirs,
  parseKnownPackIdsFromSource,
  readKnownPackIds,
  summarizePoiBundle,
} from "./check-pack-poi-filled.mjs";
import { KNOWN_PACK_IDS } from "./fill-pack-core.mjs";

/** @type {string[]} */
const temps = [];

function tempGeo() {
  const root = mkdtempSync(path.join(tmpdir(), "pack-poi-gate-"));
  temps.push(root);
  return root;
}

/**
 * @param {string} geoRoot
 * @param {string} packId
 * @param {Record<string, unknown[]>} categories
 * @param {string} [subdir]
 */
function writeBundle(geoRoot, packId, categories, subdir) {
  const dir = subdir
    ? path.join(geoRoot, packId, "poi", subdir)
    : path.join(geoRoot, packId, "poi");
  mkdirSync(dir, { recursive: true });
  for (const [category, places] of Object.entries(categories)) {
    writeFileSync(
      path.join(dir, `${category}.json`),
      JSON.stringify({ category, source: places.length ? "wikidata" : "none", places }),
      "utf8",
    );
  }
}

after(() => {
  for (const root of temps) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("listPacksWithPoi / listPoiBundleDirs", () => {
  it("finds pack-level and nested australia-style bundles", () => {
    const geo = tempGeo();
    writeBundle(geo, "alpha", { museum: [{ id: "1" }] });
    writeBundle(geo, "australia", { museum: [{ id: "n" }] });
    writeBundle(geo, "australia", { museum: [{ id: "s" }] }, "nsw");
    mkdirSync(path.join(geo, "beta"), { recursive: true });

    assert.deepEqual(listPacksWithPoi(geo), ["alpha", "australia"]);
    assert.deepEqual(
      listPoiBundleDirs(path.join(geo, "australia", "poi"))
        .map((d) => path.basename(d))
        .sort(),
      ["nsw", "poi"],
    );
  });
});

describe("summarizePoiBundle", () => {
  it("counts categories and places", () => {
    const geo = tempGeo();
    writeBundle(geo, "x", {
      museum: [{ id: "1" }, { id: "2" }],
      mountain: [],
    });
    const s = summarizePoiBundle(path.join(geo, "x", "poi"));
    assert.equal(s.categoryCount, 2);
    assert.equal(s.totalPlaces, 2);
    assert.deepEqual(s.invalidFiles, []);
  });
});

describe("parseKnownPackIdsFromSource", () => {
  it("reads top-level PACK_DEFS keys", () => {
    const source = `
const PACK_DEFS = {
  switzerland: { ua: "x" },
  "ile-de-france": boxPack("IleDeFrance", "Q142"),
  nested: { inner: { skip: true } },
};
export const KNOWN_PACK_IDS = Object.freeze(Object.keys(PACK_DEFS));
`;
    assert.deepEqual(parseKnownPackIdsFromSource(source), [
      "switzerland",
      "ile-de-france",
      "nested",
    ]);
  });

  it("throws on missing or unclosed PACK_DEFS", () => {
    assert.throws(() => parseKnownPackIdsFromSource("const OTHER = {};"), /not found/);
    assert.throws(() => parseKnownPackIdsFromSource("const PACK_DEFS = {\n  a: 1,\n"), /unclosed/);
  });

  it("matches the exported KNOWN_PACK_IDS so source drift fails here", () => {
    const ids = readKnownPackIds(new URL("./fill-pack-core.mjs", import.meta.url).pathname);
    assert.deepEqual(ids, [...KNOWN_PACK_IDS]);
  });
});

describe("evaluatePackPoiFilled", () => {
  it("passes when every bundle has at least one place", () => {
    const geo = tempGeo();
    writeBundle(geo, "alpha", { museum: [{ id: "1" }], mountain: [] });
    writeBundle(geo, "australia", { museum: [{ id: "n" }] });
    writeBundle(geo, "australia", { museum: [], mountain: [{ id: "s" }] }, "nsw");

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["alpha", "australia"],
    });
    assert.equal(r.ok, true);
    assert.deepEqual(r.violations, []);
    assert.deepEqual(r.packs, ["alpha", "australia"]);
  });

  it("fails when a pack's categories are all empty", () => {
    const geo = tempGeo();
    writeBundle(geo, "stub-pack", { museum: [], park: [] });

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["stub-pack"],
    });
    assert.equal(r.ok, false);
    assert.equal(r.violations.length, 1);
    assert.match(r.violations[0], /stub-pack\/poi/);
    assert.match(r.violations[0], /fill-pack/);
  });

  it("fails when a nested state slice is all empty", () => {
    const geo = tempGeo();
    writeBundle(geo, "australia", { museum: [{ id: "n" }] });
    writeBundle(geo, "australia", { museum: [], park: [] }, "tas");

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["australia"],
    });
    assert.equal(r.ok, false);
    assert.match(r.violations[0], /australia\/poi\/tas/);
    assert.match(r.violations[0], /slice-australia-poi-by-state\.mjs/);
  });

  it("fails when poi/ has no category JSON", () => {
    const geo = tempGeo();
    mkdirSync(path.join(geo, "empty", "poi"), { recursive: true });

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["empty"],
    });
    assert.equal(r.ok, false);
    assert.match(r.violations[0], /no category JSON/);
  });

  it("fails when poi pack is missing from PACK_DEFS", () => {
    const geo = tempGeo();
    writeBundle(geo, "orphan", { museum: [{ id: "1" }] });

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["other"],
    });
    assert.equal(r.ok, false);
    assert.match(r.violations[0], /missing from fill-pack PACK_DEFS/);
  });

  it("fails on an unreadable category file even when siblings are filled", () => {
    const geo = tempGeo();
    writeBundle(geo, "alpha", { museum: [{ id: "1" }] });
    writeFileSync(path.join(geo, "alpha", "poi", "park.json"), "{not json", "utf8");

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["alpha"],
    });
    assert.equal(r.ok, false);
    assert.deepEqual(r.violations, [
      "alpha/poi/park.json: unreadable JSON or missing places[] array",
    ]);
  });

  it("reports only the invalid file when it is the bundle's sole category", () => {
    const geo = tempGeo();
    mkdirSync(path.join(geo, "beta", "poi"), { recursive: true });
    writeFileSync(path.join(geo, "beta", "poi", "park.json"), '{"places":null}', "utf8");

    const r = evaluatePackPoiFilled({
      geoRoot: geo,
      knownPackIds: ["beta"],
    });
    assert.deepEqual(r.violations, [
      "beta/poi/park.json: unreadable JSON or missing places[] array",
    ]);
  });
});
