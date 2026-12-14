#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE_ROOT_REL = path.join(".cache", "transit-discovery");

export function parseBbox(str) {
  if (typeof str !== "string") {
    throw new Error("bbox must be minLon,minLat,maxLon,maxLat");
  }
  const parts = str.split(",");
  if (parts.length !== 4) {
    throw new Error("bbox must be minLon,minLat,maxLon,maxLat");
  }
  const [minLon, minLat, maxLon, maxLat] = parts.map((part) => Number(part.trim()));
  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) {
    throw new Error("bbox values must be finite numbers");
  }
  if (!(minLon < maxLon) || !(minLat < maxLat)) {
    throw new Error("bbox min must be less than max");
  }
  return { minLon, minLat, maxLon, maxLat };
}

function isOutsideCacheRoot(relative) {
  return (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  );
}

export function assertCacheOnlyOutputPath(outputPath, root = ROOT) {
  if (typeof outputPath !== "string" || outputPath.trim() === "") {
    throw new Error("refusing empty output path");
  }
  const cacheRoot = path.resolve(root, CACHE_ROOT_REL);
  const resolved = path.resolve(root, outputPath);
  const relative = path.relative(cacheRoot, resolved);
  if (isOutsideCacheRoot(relative)) {
    throw new Error(`refusing output outside .cache/transit-discovery: ${outputPath}`);
  }
  return resolved;
}

export function formatHelp() {
  return `Discover GTFS feed candidates for a bbox. Writes only under .cache/transit-discovery/<metro-id>/.

Usage:
  node scripts/geo/discover-transit-feed.mjs --bbox <minLon,minLat,maxLon,maxLat> --metro-id <slug> [--label <name>]

Options:
  --bbox <minLon,minLat,maxLon,maxLat>   Query bounds (required).
  --metro-id <slug>                      Draft id and cache directory name.
  --label <name>                         Display name for the draft.
  --force-draft                          Allow a shipped metro id (still cache-only).
  --help, -h                             Show this help.

--pack-geo is parked for this tip. Pass --bbox.
`;
}

function requireValue(flag, value) {
  if (!value || value.startsWith("--")) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

export function parseArgs(argv) {
  const args = {
    bbox: null,
    metroId: null,
    label: null,
    forceDraft: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--bbox") {
      args.bbox = requireValue(arg, argv[++i]);
    } else if (arg === "--metro-id") {
      args.metroId = requireValue(arg, argv[++i]);
    } else if (arg === "--label") {
      args.label = requireValue(arg, argv[++i]);
    } else if (arg === "--force-draft") {
      args.forceDraft = true;
    } else if (arg === "--pack-geo") {
      // ponytail: GeoJSON AABB stays parked; bbox string is the input until a later tip.
      throw new Error("--pack-geo is parked; pass --bbox minLon,minLat,maxLon,maxLat");
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(formatHelp());
    return;
  }
  if (!args.bbox) {
    throw new Error("--bbox is required (--pack-geo is parked)");
  }
  parseBbox(args.bbox);
  if (args.metroId) {
    assertCacheOnlyOutputPath(path.join(CACHE_ROOT_REL, args.metroId));
  }
}

if (isDirectRun()) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
