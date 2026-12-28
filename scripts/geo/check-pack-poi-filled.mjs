#!/usr/bin/env node
/**
 * Gate: every public/geo/<pack>/poi bundle must have at least one place across
 * its category JSON files (per-category empties are OK). Packs with a poi/ tree
 * must also be listed in fill-pack PACK_DEFS so fill tooling stays reachable.
 *
 *   node scripts/geo/check-pack-poi-filled.mjs
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_GEO_ROOT = path.join(ROOT, "public", "geo");
const DEFAULT_FILL_PACK_CORE = path.join(ROOT, "scripts", "geo", "fill-pack-core.mjs");

/**
 * Parse PACK_DEFS keys from fill-pack-core.mjs without importing it (avoids jiti).
 * @param {string} source
 * @returns {string[]}
 */
export function parseKnownPackIdsFromSource(source) {
  const start = source.indexOf("const PACK_DEFS = {");
  if (start < 0) {
    throw new Error("PACK_DEFS block not found in fill-pack-core source");
  }
  const ids = [];
  let depth = 0;
  for (const line of source.slice(source.indexOf("{", start)).split("\n")) {
    if (depth === 1) {
      const m = line.match(/^\s*(?:["']([^"']+)["']|([A-Za-z0-9_-]+))\s*:/);
      if (m) ids.push(m[1] ?? m[2]);
    }
    for (const ch of line) {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
    }
    if (depth === 0) return ids;
  }
  throw new Error("PACK_DEFS block is unclosed in fill-pack-core source");
}

/**
 * @param {string} fillPackCorePath
 * @returns {string[]}
 */
export function readKnownPackIds(fillPackCorePath) {
  return parseKnownPackIdsFromSource(readFileSync(fillPackCorePath, "utf8"));
}

/**
 * @param {string} dir
 * @returns {import("node:fs").Dirent[]}
 */
function listEntries(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function listJsonFiles(dir) {
  return listEntries(dir)
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => path.join(dir, e.name));
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function listChildDirs(dir) {
  return listEntries(dir)
    .filter((e) => e.isDirectory())
    .map((e) => path.join(dir, e.name));
}

/**
 * @param {string} geoRoot
 * @returns {string[]}
 */
export function listPacksWithPoi(geoRoot) {
  return listChildDirs(geoRoot)
    .filter((packDir) => listChildDirs(packDir).includes(path.join(packDir, "poi")))
    .map((packDir) => path.basename(packDir));
}

/**
 * Bundle dirs under a pack's poi/: the pack root if it has category JSON, plus
 * each immediate child dir that has category JSON (Australia state slices).
 * @param {string} poiDir
 * @returns {string[]}
 */
export function listPoiBundleDirs(poiDir) {
  return [poiDir, ...listChildDirs(poiDir)].filter((dir) => listJsonFiles(dir).length > 0);
}

/**
 * @param {string} bundleDir
 * @returns {{ categoryCount: number, totalPlaces: number, invalidFiles: string[] }}
 */
export function summarizePoiBundle(bundleDir) {
  const files = listJsonFiles(bundleDir);
  let totalPlaces = 0;
  const invalidFiles = [];
  for (const file of files) {
    try {
      const payload = JSON.parse(readFileSync(file, "utf8"));
      if (!Array.isArray(payload?.places)) throw new Error("places is not an array");
      totalPlaces += payload.places.length;
    } catch {
      invalidFiles.push(file);
    }
  }
  return { categoryCount: files.length, totalPlaces, invalidFiles };
}

/**
 * @param {{
 *   geoRoot: string,
 *   knownPackIds: ReadonlyArray<string>,
 * }} opts
 * @returns {{ ok: boolean, violations: string[], packs: string[] }}
 */
export function evaluatePackPoiFilled({ geoRoot, knownPackIds }) {
  const known = new Set(knownPackIds);
  const packs = listPacksWithPoi(geoRoot);
  /** @type {string[]} */
  const violations = [];

  for (const packId of packs) {
    if (!known.has(packId)) {
      violations.push(
        `${packId}: has public/geo/${packId}/poi but is missing from fill-pack PACK_DEFS (KNOWN_PACK_IDS)`,
      );
    }

    const bundles = listPoiBundleDirs(path.join(geoRoot, packId, "poi"));
    if (bundles.length === 0) {
      violations.push(
        `${packId}: public/geo/${packId}/poi has no category JSON (add stubs then run fill-pack)`,
      );
      continue;
    }

    for (const bundleDir of bundles) {
      const summary = summarizePoiBundle(bundleDir);
      for (const file of summary.invalidFiles) {
        violations.push(
          `${path.relative(geoRoot, file)}: unreadable JSON or missing places[] array`,
        );
      }
      if (summary.invalidFiles.length === 0 && summary.totalPlaces === 0) {
        const isStateSlice = bundleDir !== path.join(geoRoot, packId, "poi");
        const fix = isStateSlice
          ? `node scripts/geo/fill-pack.mjs --pack ${packId} --poi-only, then node scripts/slice-australia-poi-by-state.mjs`
          : `node scripts/geo/fill-pack.mjs --pack ${packId} --poi-only`;
        violations.push(
          `${path.relative(geoRoot, bundleDir)}: all ${summary.categoryCount} category file(s) have empty places[] (run: ${fix})`,
        );
      }
    }
  }

  return { ok: violations.length === 0, violations, packs };
}

function main() {
  const result = evaluatePackPoiFilled({
    geoRoot: DEFAULT_GEO_ROOT,
    knownPackIds: readKnownPackIds(DEFAULT_FILL_PACK_CORE),
  });
  if (!result.ok) {
    console.error("check-pack-poi-filled: FAIL");
    for (const line of result.violations) {
      console.error(`  - ${line}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `check-pack-poi-filled: OK (${result.packs.length} pack(s) with poi/, each has ≥1 place)`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
