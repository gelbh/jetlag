#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE_ROOT_REL = path.join(".cache", "transit-discovery");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FIXTURES_DIR = path.join(SCRIPT_DIR, "fixtures", "discover-transit");
const TRANSITLAND_FEEDS_URL = "https://transit.land/api/v2/rest/feeds";
const MDB_GTFS_FEEDS_URL = "https://api.mobilitydatabase.org/v1/gtfs_feeds";
const MAX_FEED_PAGES = 20;
const MDB_PAGE_LIMIT = 100;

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
  --fixtures-only                        Rank local fixture JSON and skip the network.
  --fixtures-dir <path>                  Fixture directory for --fixtures-only.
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
    fixturesOnly: false,
    fixturesDir: null,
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
    } else if (arg === "--fixtures-only") {
      args.fixturesOnly = true;
    } else if (arg === "--fixtures-dir") {
      args.fixturesDir = requireValue(arg, argv[++i]);
    } else if (arg === "--pack-geo") {
      // ponytail: GeoJSON AABB stays parked; bbox string is the input until a later tip.
      throw new Error("--pack-geo is parked; pass --bbox minLon,minLat,maxLon,maxLat");
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function unwrapList(payload, keys) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function emptyToNull(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

function feedSpec(feed) {
  return String(feed?.spec ?? "gtfs").toLowerCase();
}

function tlOnestop(feed) {
  if (feed?.onestop_id != null && String(feed.onestop_id) !== "") return String(feed.onestop_id);
  if (typeof feed?.id === "string" && feed.id.startsWith("f-")) return feed.id;
  return null;
}

function crosswalkMap(crosswalk) {
  const map = new Map();
  for (const row of unwrapList(crosswalk, ["crosswalk"])) {
    if (!row || typeof row !== "object") continue;
    if (row.onestop_id == null || row.mdb_source_id == null) continue;
    const onestop = String(row.onestop_id);
    const mdbId = String(row.mdb_source_id);
    if (onestop === "" || mdbId === "") continue;
    map.set(onestop, mdbId);
  }
  return map;
}

function resolveMdbId(feed, walk) {
  if (feed?.mdb_source_id != null && String(feed.mdb_source_id) !== "") {
    return String(feed.mdb_source_id);
  }
  const onestop = tlOnestop(feed);
  if (onestop && walk.has(onestop)) return walk.get(onestop);
  return null;
}

function finiteBox(minLon, minLat, maxLon, maxLat) {
  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) return null;
  if (!(minLon < maxLon) || !(minLat < maxLat)) return null;
  return { minLon, minLat, maxLon, maxLat };
}

function boxFromMdb(mdb) {
  const box = mdb?.latest_dataset?.bounding_box;
  if (!box) return null;
  return finiteBox(
    Number(box.minimum_longitude),
    Number(box.minimum_latitude),
    Number(box.maximum_longitude),
    Number(box.maximum_latitude),
  );
}

function mdbDownloadUrl(mdb) {
  if (!mdb) return null;
  return emptyToNull(mdb.latest_dataset?.hosted_url) ?? emptyToNull(mdb.source_info?.producer_url);
}

function downloadUrlOf(tl, mdb) {
  return mdbDownloadUrl(mdb) ?? emptyToNull(tl?.urls?.static_current);
}

function licenseUrlOf(tl, mdb) {
  return emptyToNull(mdb?.source_info?.license_url) ?? emptyToNull(tl?.license?.url);
}

function authenticationTypeOf(mdb) {
  const raw = mdb?.source_info?.authentication_type;
  if (raw == null || raw === "") return null;
  const numeric = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

function toCandidate(tl, mdb) {
  const onestop = tl ? tlOnestop(tl) : null;
  const mdbId = mdb?.id != null && String(mdb.id) !== "" ? String(mdb.id) : null;
  const downloadUrl = downloadUrlOf(tl, mdb);
  return {
    spec: tl ? feedSpec(tl) : "gtfs",
    feedNamespaceId: tl?.feed_namespace_id ?? null,
    official: mdb?.official === true,
    paired: Boolean(onestop && mdbId && mdbDownloadUrl(mdb)),
    bbox: mdb ? boxFromMdb(mdb) : null,
    transitlandOnestopId: onestop,
    transitlandRtOnestopId: null,
    mdbId,
    provider: emptyToNull(mdb?.provider ?? tl?.name),
    status: emptyToNull(mdb?.status),
    licenseUrl: licenseUrlOf(tl, mdb),
    authenticationType: authenticationTypeOf(mdb),
    authenticationInfoUrl: emptyToNull(mdb?.source_info?.authentication_info_url),
    downloadUrl,
  };
}

function rtStaticOnestop(feed) {
  if (feed.static_onestop_id == null || String(feed.static_onestop_id) === "") return null;
  return String(feed.static_onestop_id);
}

function attachRealtime(candidates, rtFeeds) {
  for (const rt of rtFeeds) {
    const rtId = tlOnestop(rt);
    if (!rtId) continue;
    const staticId = rtStaticOnestop(rt);
    let host = staticId
      ? candidates.find((candidate) => candidate.transitlandOnestopId === staticId)
      : null;
    if (!host && rt.feed_namespace_id) {
      const matches = candidates.filter(
        (candidate) =>
          candidate.feedNamespaceId === rt.feed_namespace_id && candidate.spec !== "gtfs-rt",
      );
      if (matches.length === 1) host = matches[0];
    }
    if (host) {
      if (!host.transitlandRtOnestopId) host.transitlandRtOnestopId = rtId;
      continue;
    }
    candidates.push(toCandidate(rt, null));
  }
}

export function joinFeedCandidates({ transitlandFeeds, mdbFeeds, crosswalk } = {}) {
  const tl = unwrapList(transitlandFeeds, ["feeds"]);
  const mdb = unwrapList(mdbFeeds, ["results", "gtfs_feeds", "feeds"]);
  const walk = crosswalkMap(crosswalk);
  const staticFeeds = tl.filter((feed) => feedSpec(feed) !== "gtfs-rt");
  const rtFeeds = tl.filter((feed) => feedSpec(feed) === "gtfs-rt");
  const mdbById = new Map(
    mdb.filter((feed) => feed?.id != null).map((feed) => [String(feed.id), feed]),
  );
  const usedMdb = new Set();
  const candidates = [];

  for (const feed of staticFeeds) {
    const mdbId = resolveMdbId(feed, walk);
    const matched = mdbId != null ? mdbById.get(mdbId) : undefined;
    if (matched) usedMdb.add(String(matched.id));
    candidates.push(toCandidate(feed, matched));
  }

  for (const feed of mdb) {
    if (feed?.id == null || usedMdb.has(String(feed.id))) continue;
    candidates.push(toCandidate(null, feed));
  }

  attachRealtime(candidates, rtFeeds);
  return candidates;
}

function overlapArea(feedBox, query) {
  if (!feedBox || !query) return 0;
  const lon = Math.min(feedBox.maxLon, query.maxLon) - Math.max(feedBox.minLon, query.minLon);
  const lat = Math.min(feedBox.maxLat, query.maxLat) - Math.max(feedBox.minLat, query.minLat);
  if (lon <= 0 || lat <= 0) return 0;
  return lon * lat;
}

function authGatePasses(authenticationType) {
  if (authenticationType == null || authenticationType === "") return true;
  return Number(authenticationType) === 0;
}

function presentCandidate(candidate, rank) {
  return {
    rank,
    transitlandOnestopId: candidate.transitlandOnestopId,
    transitlandRtOnestopId: candidate.transitlandRtOnestopId,
    mdbId: candidate.mdbId,
    provider: candidate.provider,
    status: candidate.status,
    licenseUrl: candidate.licenseUrl,
    authenticationType: candidate.authenticationType,
    authenticationInfoUrl: candidate.authenticationInfoUrl,
    downloadUrl: candidate.downloadUrl,
    gates: {
      license: Boolean(candidate.licenseUrl),
      auth: authGatePasses(candidate.authenticationType),
    },
  };
}

export function rankFeedCandidates(candidates, bbox) {
  const scored = candidates.map((candidate) => ({
    ...candidate,
    overlap: overlapArea(candidate.bbox, bbox),
  }));
  scored.sort((a, b) => {
    const diff = [
      Number(b.spec !== "gtfs-rt") - Number(a.spec !== "gtfs-rt"),
      Number(b.status === "active") - Number(a.status === "active"),
      Number(b.official) - Number(a.official),
      b.overlap - a.overlap,
      Number(b.paired) - Number(a.paired),
    ];
    for (const delta of diff) {
      if (delta !== 0) return delta;
    }
    const byOnestop = String(a.transitlandOnestopId ?? "").localeCompare(
      String(b.transitlandOnestopId ?? ""),
    );
    if (byOnestop !== 0) return byOnestop;
    return String(a.mdbId ?? "").localeCompare(String(b.mdbId ?? ""));
  });
  return scored.map((candidate, index) => presentCandidate(candidate, index));
}

function buildTransitlandFeedsUrl(bbox, spec, apiKey) {
  const params = new URLSearchParams({
    bbox: `${bbox.minLon},${bbox.minLat},${bbox.maxLon},${bbox.maxLat}`,
    spec,
  });
  if (apiKey) params.set("apikey", apiKey);
  return `${TRANSITLAND_FEEDS_URL}?${params}`;
}

function buildMdbGtfsFeedsUrl(bbox, { limit = MDB_PAGE_LIMIT, offset = 0 } = {}) {
  const params = new URLSearchParams({
    dataset_latitudes: `${bbox.minLat},${bbox.maxLat}`,
    dataset_longitudes: `${bbox.minLon},${bbox.maxLon}`,
    bounding_filter_method: "partially_enclosed",
  });
  params.set("limit", String(limit));
  if (offset > 0) params.set("offset", String(offset));
  return `${MDB_GTFS_FEEDS_URL}?${params}`;
}

async function readJsonResponse(response, label) {
  if (!response?.ok) {
    throw new Error(`${label} request failed (${response?.status ?? "no status"})`);
  }
  return response.json();
}

async function fetchTransitlandSpec(bbox, spec, apiKey, fetchImpl) {
  const feeds = [];
  let url = buildTransitlandFeedsUrl(bbox, spec, apiKey);
  const seen = new Set();
  for (let page = 0; page < MAX_FEED_PAGES && url; page += 1) {
    if (seen.has(url)) break;
    seen.add(url);
    const response = await fetchImpl(url, { headers: { apikey: apiKey } });
    const body = await readJsonResponse(response, "Transitland");
    feeds.push(...unwrapList(body, ["feeds"]));
    const next = body?.meta?.next;
    if (typeof next !== "string" || next === "") break;
    url = new URL(next, url).href;
  }
  return feeds;
}

async function fetchTransitlandFeeds(bbox, apiKey, fetchImpl) {
  const [gtfs, rt] = await Promise.all([
    fetchTransitlandSpec(bbox, "gtfs", apiKey, fetchImpl),
    fetchTransitlandSpec(bbox, "gtfs-rt", apiKey, fetchImpl),
  ]);
  return { feeds: [...gtfs, ...rt] };
}

async function fetchMdbFeeds(bbox, token, fetchImpl) {
  const feeds = [];
  for (let page = 0; page < MAX_FEED_PAGES; page += 1) {
    const url = buildMdbGtfsFeedsUrl(bbox, {
      limit: MDB_PAGE_LIMIT,
      offset: page * MDB_PAGE_LIMIT,
    });
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    const body = await readJsonResponse(response, "Mobility Database");
    const batch = unwrapList(body, ["results", "gtfs_feeds", "feeds"]);
    feeds.push(...batch);
    if (batch.length < MDB_PAGE_LIMIT) break;
  }
  return feeds;
}

async function readJsonFile(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function loadDiscoveryFixtures(dir = DEFAULT_FIXTURES_DIR) {
  const transitlandFeeds = await readJsonFile(path.join(dir, "transitland-feeds.json"));
  const mdbFeeds = await readJsonFile(path.join(dir, "mdb-gtfs-feeds.json"));
  let crosswalk = [];
  try {
    crosswalk = await readJsonFile(path.join(dir, "crosswalk.json"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return { transitlandFeeds, mdbFeeds, crosswalk };
}

function requiredEnv(env, name) {
  const value = env?.[name]?.trim() ?? "";
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export async function discoverFeedCandidates({
  bbox,
  fixturesOnly = false,
  fixturesDir,
  env = process.env,
  fetchImpl = globalThis.fetch,
  crosswalk = null,
} = {}) {
  if (!bbox) throw new Error("bbox is required");
  let transitlandFeeds;
  let mdbFeeds;
  let walk = crosswalk;
  if (fixturesOnly) {
    const loaded = await loadDiscoveryFixtures(fixturesDir ?? DEFAULT_FIXTURES_DIR);
    transitlandFeeds = loaded.transitlandFeeds;
    mdbFeeds = loaded.mdbFeeds;
    walk = walk ?? loaded.crosswalk;
  } else {
    const apiKey = requiredEnv(env, "TRANSITLAND_API_KEY");
    const token = requiredEnv(env, "MOBILITY_DATABASE_ACCESS_TOKEN");
    [transitlandFeeds, mdbFeeds] = await Promise.all([
      fetchTransitlandFeeds(bbox, apiKey, fetchImpl),
      fetchMdbFeeds(bbox, token, fetchImpl),
    ]);
    walk = walk ?? [];
  }
  return rankFeedCandidates(
    joinFeedCandidates({ transitlandFeeds, mdbFeeds, crosswalk: walk }),
    bbox,
  );
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(formatHelp());
    return;
  }
  if (!args.bbox) {
    throw new Error("--bbox is required (--pack-geo is parked)");
  }
  const bbox = parseBbox(args.bbox);
  if (args.metroId) {
    assertCacheOnlyOutputPath(path.join(CACHE_ROOT_REL, args.metroId));
  }
  const candidates = await discoverFeedCandidates({
    bbox,
    fixturesOnly: args.fixturesOnly,
    fixturesDir: args.fixturesDir ?? undefined,
  });
  console.log(JSON.stringify(candidates, null, 2));
}

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
