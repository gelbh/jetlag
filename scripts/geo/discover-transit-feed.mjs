#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE_ROOT_REL = path.join(".cache", "transit-discovery");
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FIXTURES_DIR = path.join(SCRIPT_DIR, "fixtures", "discover-transit");
const TRANSITLAND_FEEDS_URL = "https://transit.land/api/v2/rest/feeds";
const MDB_GTFS_FEEDS_URL = "https://api.mobilitydatabase.org/v1/gtfs_feeds";
const TRANSITLAND_MDB_CROSSWALK_URL =
  "https://raw.githubusercontent.com/transitland/transitland-atlas/main/crosswalks/mobility-database.csv";
const MAX_FEED_PAGES = 20;
const MDB_PAGE_LIMIT = 100;
const SOFT_SIZE_LIMIT_BYTES = 50 * 1024 * 1024;
const RADIUS_MARGIN_KM = 5;
const EARTH_RADIUS_KM = 6371;
const CATALOG_PATH = path.join(ROOT, "src", "services", "transit", "transitCatalog.ts");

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
  --radius-km <km>                       Draft radius. Default is ceil(half diagonal + 5 km).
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
    radiusKm: null,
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
    } else if (arg === "--radius-km") {
      const raw = requireValue(arg, argv[++i]);
      const radiusKm = Number(raw);
      if (!Number.isFinite(radiusKm) || radiusKm <= 0) {
        throw new Error("--radius-km must be a positive number");
      }
      args.radiusKm = radiusKm;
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

function tagMdbSourceId(feed) {
  const tags = feed?.tags;
  if (!tags || typeof tags !== "object") return null;
  const raw = tags.mdb_source_id ?? tags.mdbSourceId;
  if (raw == null || String(raw) === "") return null;
  return String(raw);
}

/** Canonicalize numeric Mobility Database ids to `mdb-<n>`; leave other ids intact. */
export function normalizeMdbId(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (s === "") return null;
  const bare = s.startsWith("mdb-") ? s.slice(4) : s;
  if (/^\d+$/.test(bare)) return `mdb-${bare}`;
  return s.startsWith("mdb-") ? s : s;
}

function mdbIdVariants(raw) {
  const s = String(raw).trim();
  const variants = new Set([s]);
  const normalized = normalizeMdbId(s);
  if (normalized) variants.add(normalized);
  if (normalized?.startsWith("mdb-") && /^\d+$/.test(normalized.slice(4))) {
    variants.add(normalized.slice(4));
  }
  if (/^\d+$/.test(s)) variants.add(`mdb-${s}`);
  return variants;
}

function resolveMdbId(feed, walk) {
  if (feed?.mdb_source_id != null && String(feed.mdb_source_id) !== "") {
    return normalizeMdbId(feed.mdb_source_id) ?? String(feed.mdb_source_id);
  }
  const fromTag = tagMdbSourceId(feed);
  if (fromTag) return normalizeMdbId(fromTag) ?? fromTag;
  const onestop = tlOnestop(feed);
  if (onestop && walk.has(onestop)) {
    const mapped = walk.get(onestop);
    return normalizeMdbId(mapped) ?? mapped;
  }
  return null;
}

export function parseCrosswalkCsv(text) {
  if (typeof text !== "string" || text.trim() === "") return [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return [];
  const header = lines[0].toLowerCase();
  if (!header.includes("onestop_id")) return [];
  if (!header.includes("external_id") && !header.includes("mdb_source_id")) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const match = lines[i].match(/^([^,]+),([^,]+)/);
    if (!match) continue;
    const mdbId = match[1].trim();
    const onestop = match[2].trim();
    if (!mdbId || !onestop.startsWith("f-")) continue;
    rows.push({ onestop_id: onestop, mdb_source_id: mdbId });
  }
  return rows;
}

export async function loadLiveCrosswalk(fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(TRANSITLAND_MDB_CROSSWALK_URL);
  if (!response?.ok) {
    throw new Error(`Transitland MDB crosswalk download failed (${response?.status ?? "unknown"})`);
  }
  const text =
    typeof response.text === "function" ? await response.text() : String(response.body ?? "");
  return parseCrosswalkCsv(text);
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
  const mdbId =
    mdb?.id != null && String(mdb.id) !== "" ? (normalizeMdbId(mdb.id) ?? String(mdb.id)) : null;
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
  const mdbById = new Map();
  for (const feed of mdb) {
    if (feed?.id == null) continue;
    for (const key of mdbIdVariants(feed.id)) {
      mdbById.set(key, feed);
    }
  }
  const usedMdb = new Set();
  const candidates = [];

  for (const feed of staticFeeds) {
    const mdbId = resolveMdbId(feed, walk);
    const matched = mdbId != null ? mdbById.get(mdbId) : undefined;
    if (matched) {
      for (const key of mdbIdVariants(matched.id)) usedMdb.add(key);
    }
    candidates.push(toCandidate(feed, matched));
  }

  for (const feed of mdb) {
    if (feed?.id == null) continue;
    const already = [...mdbIdVariants(feed.id)].some((key) => usedMdb.has(key));
    if (already) continue;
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
  if (authenticationType == null || authenticationType === "") return null;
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

function trimmedEnv(env, name) {
  return env?.[name]?.trim() ?? "";
}

function liveDegradedFlags(env) {
  return {
    transitland: !trimmedEnv(env, "TRANSITLAND_API_KEY"),
    mobilityDatabase: !trimmedEnv(env, "MOBILITY_DATABASE_ACCESS_TOKEN"),
  };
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
    const flags = liveDegradedFlags(env);
    if (flags.transitland && flags.mobilityDatabase) {
      throw new Error("TRANSITLAND_API_KEY or MOBILITY_DATABASE_ACCESS_TOKEN is required");
    }
    const needCrosswalk = walk == null && !flags.transitland && !flags.mobilityDatabase;
    const [tlResult, mdbResult, crosswalkResult] = await Promise.all([
      flags.transitland
        ? { feeds: [] }
        : fetchTransitlandFeeds(bbox, trimmedEnv(env, "TRANSITLAND_API_KEY"), fetchImpl),
      flags.mobilityDatabase
        ? []
        : fetchMdbFeeds(bbox, trimmedEnv(env, "MOBILITY_DATABASE_ACCESS_TOKEN"), fetchImpl),
      needCrosswalk ? loadLiveCrosswalk(fetchImpl).catch(() => []) : Promise.resolve(walk ?? []),
    ]);
    transitlandFeeds = tlResult;
    mdbFeeds = mdbResult;
    walk = walk ?? crosswalkResult;
  }
  return rankFeedCandidates(
    joinFeedCandidates({ transitlandFeeds, mdbFeeds, crosswalk: walk }),
    bbox,
  );
}

function haversineKm(a, b) {
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function draftRadiusKm(bbox, radiusKmOverride) {
  if (radiusKmOverride != null) {
    const value = Number(radiusKmOverride);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error("--radius-km must be a positive number");
    }
    return value;
  }
  const diagonal = haversineKm([bbox.minLat, bbox.minLon], [bbox.maxLat, bbox.maxLon]);
  return Math.ceil(diagonal / 2 + RADIUS_MARGIN_KM);
}

function shippedMetroIdsFromSource(source) {
  const start = source.indexOf("export const TRANSIT_METROS");
  const slice = start >= 0 ? source.slice(start) : source;
  const end = slice.indexOf("];");
  const body = end >= 0 ? slice.slice(0, end) : slice;
  return [...body.matchAll(/^\s*id:\s*"([^"]+)"/gm)].map((match) => match[1]);
}

async function loadShippedMetroIds(catalogPath = CATALOG_PATH) {
  const source = await readFile(catalogPath, "utf8");
  return new Set(shippedMetroIdsFromSource(source));
}

function assertShippedDraftAllowed(metroId, shippedIds, forceDraft) {
  if (!shippedIds.has(metroId) || forceDraft) return;
  throw new Error(
    `metro id ${metroId} is already shipped in TRANSIT_METROS; pass --force-draft (cache-only)`,
  );
}

function finiteBytes(value) {
  if (value == null || value === "") return null;
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return null;
  return bytes;
}

function sizeGate(estimatedBytes) {
  const bytes = finiteBytes(estimatedBytes);
  if (bytes == null) return null;
  return bytes <= SOFT_SIZE_LIMIT_BYTES;
}

function contentLengthHeader(headers) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get("content-length");
  return headers["content-length"] ?? null;
}

async function probeContentLength(url, fetchImpl) {
  if (!url) return null;
  let response;
  try {
    response = await fetchImpl(url, { method: "HEAD" });
  } catch {
    return null;
  }
  if (!response?.ok) return null;
  return finiteBytes(contentLengthHeader(response.headers));
}

async function attachEstimatedBytes(candidates, { selectedRank, fixturesOnly, fetchImpl }) {
  const sized = [];
  for (const candidate of candidates) {
    const selected = candidate.rank === selectedRank;
    let estimatedBytes = finiteBytes(candidate.estimatedBytes);
    if (estimatedBytes == null && selected && !fixturesOnly && candidate.downloadUrl) {
      estimatedBytes = await probeContentLength(candidate.downloadUrl, fetchImpl);
    }
    sized.push({
      ...candidate,
      estimatedBytes,
      gates: {
        ...candidate.gates,
        size: sizeGate(estimatedBytes),
      },
    });
  }
  return sized;
}

function jsPropertyKey(id) {
  return /^[A-Za-z_$][\w$]*$/.test(id) ? id : JSON.stringify(id);
}

function buildTransitMetroDraft({ metroId, label, bbox, radiusKm, candidate }) {
  const draft = {
    id: metroId,
    label,
    center: [(bbox.minLat + bbox.maxLat) / 2, (bbox.minLon + bbox.maxLon) / 2],
    radiusKm: draftRadiusKm(bbox, radiusKm),
  };
  if (candidate?.transitlandOnestopId) {
    draft.transitlandFeed = candidate.transitlandOnestopId;
  }
  if (candidate?.transitlandRtOnestopId) {
    draft.transitlandRtFeed = candidate.transitlandRtOnestopId;
  }
  return draft;
}

function sourceFileName(url, metroId, mdbId) {
  // rebuild caches under `.cache/gtfs-rebuild/<metroId>/<name>`; avoid bare `latest.zip`.
  const normalizedMdb = normalizeMdbId(mdbId);
  try {
    const pathname = new URL(url).pathname;
    const base = path.posix.basename(pathname);
    if (base && base !== "." && base !== "latest.zip") return base;
    if (normalizedMdb) return `${normalizedMdb}-latest.zip`;
    if (base === "latest.zip") return `${metroId}-latest.zip`;
    if (base) return base;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  return normalizedMdb ? `${normalizedMdb}.zip` : `${metroId}.zip`;
}

function feedOnestopIdOf(candidate, metroId) {
  if (candidate?.transitlandOnestopId) return candidate.transitlandOnestopId;
  if (candidate?.mdbId) return normalizeMdbId(candidate.mdbId) ?? String(candidate.mdbId);
  return metroId;
}

function draftNote(candidate) {
  const license = candidate?.licenseUrl ? `License: ${candidate.licenseUrl}.` : "License: missing.";
  const authType = candidate?.authenticationType;
  let auth;
  if (authType == null || authType === "") {
    auth =
      "Auth reminder: authenticationType unknown; confirm before promote; do not embed secrets.";
  } else if (Number(authType) === 0) {
    auth =
      "Auth reminder: authenticationType 0; still confirm provider terms; do not embed secrets.";
  } else {
    auth = `Auth reminder: authenticationType ${authType} needs confirmation; do not embed secrets.`;
  }
  const info = candidate?.authenticationInfoUrl
    ? ` Authentication info: ${candidate.authenticationInfoUrl}.`
    : "";
  return `${license} ${auth}${info}`;
}

function formatTransitMetroSnippet(metro) {
  const lines = [
    "{",
    `  id: ${JSON.stringify(metro.id)},`,
    `  label: ${JSON.stringify(metro.label)},`,
    `  center: [${metro.center[0]}, ${metro.center[1]}],`,
    `  radiusKm: ${metro.radiusKm},`,
  ];
  if (metro.transitlandFeed) {
    lines.push(`  transitlandFeed: ${JSON.stringify(metro.transitlandFeed)},`);
  }
  if (metro.transitlandRtFeed) {
    lines.push(`  transitlandRtFeed: ${JSON.stringify(metro.transitlandRtFeed)},`);
  }
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function formatSourceEntry(source) {
  return [
    "    {",
    `      name: ${JSON.stringify(source.name)},`,
    `      url: ${JSON.stringify(source.url)},`,
    "    },",
  ].join("\n");
}

function formatMetroSourcesSnippet(metroId, entry) {
  const lines = [
    `${jsPropertyKey(metroId)}: {`,
    `  feedOnestopId: ${JSON.stringify(entry.feedOnestopId)},`,
    "  sources: [",
    ...entry.sources.map((source) => formatSourceEntry(source)),
    "  ],",
  ];
  if (entry.note) lines.push(`  note: ${JSON.stringify(entry.note)},`);
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function gateWord(value) {
  if (value === true) return "pass";
  if (value === false) return "fail";
  return "unknown";
}

function formatScorecard({ metroId, label, candidates, selectedRank, degraded }) {
  const lines = [`scorecard ${metroId} (${label})`];
  for (const candidate of candidates) {
    const mark = candidate.rank === selectedRank ? " selected" : "";
    const tl = candidate.transitlandOnestopId ?? "-";
    const rt = candidate.transitlandRtOnestopId ?? "-";
    const mdb = candidate.mdbId ?? "-";
    lines.push(`rank ${candidate.rank}${mark} ids tl=${tl} rt=${rt} mdb=${mdb}`);
    const licenseUrl = candidate.licenseUrl ?? "";
    lines.push(`  license ${gateWord(candidate.gates?.license)} ${licenseUrl}`.trimEnd());
    const authType = candidate.authenticationType ?? "-";
    lines.push(`  auth ${gateWord(candidate.gates?.auth)} authenticationType=${authType}`);
    const bytes = candidate.estimatedBytes == null ? "unknown" : String(candidate.estimatedBytes);
    lines.push(`  size ${gateWord(candidate.gates?.size)} bytes=${bytes}`);
  }
  const transitland = Boolean(degraded?.transitland);
  const mobilityDatabase = Boolean(degraded?.mobilityDatabase);
  lines.push(`degraded transitland=${transitland} mobilityDatabase=${mobilityDatabase}`);
  return lines.join("\n");
}

function relativeDraftPath(metroId, fileName) {
  return [".cache", "transit-discovery", metroId, fileName].join("/");
}

const DRAFT_FILE_NAMES = [
  "proposal.json",
  "draft-transit-metro.ts.snippet",
  "draft-metro-sources.mjs.snippet",
];

export async function writeDiscoveryProposal({
  root = ROOT,
  metroId,
  label,
  bbox,
  candidates,
  selectedRank = 0,
  forceDraft = false,
  fixturesOnly = false,
  radiusKm = null,
  queriedAt = new Date().toISOString(),
  degraded = { transitland: false, mobilityDatabase: false },
  fetchImpl = globalThis.fetch,
  catalogPath,
  catalogSource,
} = {}) {
  if (!metroId) throw new Error("--metro-id is required");
  if (!bbox) throw new Error("bbox is required");
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error("no feed candidates to draft");
  }
  const slugDir = path.join(CACHE_ROOT_REL, metroId);
  assertCacheOnlyOutputPath(slugDir, root);
  const draftPaths = DRAFT_FILE_NAMES.map((fileName) => relativeDraftPath(metroId, fileName));
  for (const draftPath of draftPaths) {
    assertCacheOnlyOutputPath(draftPath, root);
  }
  const shippedIds =
    typeof catalogSource === "string"
      ? new Set(shippedMetroIdsFromSource(catalogSource))
      : await loadShippedMetroIds(catalogPath ?? CATALOG_PATH);
  assertShippedDraftAllowed(metroId, shippedIds, forceDraft);

  const sized = await attachEstimatedBytes(candidates, {
    selectedRank,
    fixturesOnly,
    fetchImpl,
  });
  const selected = sized.find((candidate) => candidate.rank === selectedRank) ?? sized[0];
  const displayLabel = label || metroId;
  const metroDraft = buildTransitMetroDraft({
    metroId,
    label: displayLabel,
    bbox,
    radiusKm,
    candidate: selected,
  });
  const sourcesEntry = {
    feedOnestopId: feedOnestopIdOf(selected, metroId),
    sources: selected.downloadUrl
      ? [
          {
            name: sourceFileName(selected.downloadUrl, metroId, selected.mdbId),
            url: selected.downloadUrl,
          },
        ]
      : [],
    note: draftNote(selected),
  };
  const proposal = {
    schemaVersion: 1,
    queriedAt,
    bbox,
    metroId,
    label: displayLabel,
    candidates: sized,
    selectedRank,
    degraded,
    draftPaths,
  };
  const scorecard = formatScorecard({
    metroId,
    label: displayLabel,
    candidates: sized,
    selectedRank,
    degraded,
  });
  const outDir = assertCacheOnlyOutputPath(slugDir, root);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, DRAFT_FILE_NAMES[0]), `${JSON.stringify(proposal, null, 2)}\n`);
  await writeFile(path.join(outDir, DRAFT_FILE_NAMES[1]), formatTransitMetroSnippet(metroDraft));
  await writeFile(
    path.join(outDir, DRAFT_FILE_NAMES[2]),
    formatMetroSourcesSnippet(metroId, sourcesEntry),
  );
  return { proposal, scorecard };
}

export async function runDiscovery(argv, options = {}) {
  const args = parseArgs(argv);
  const stdout = options.stdout ?? console.log;
  if (args.help) {
    stdout(formatHelp());
    return { exitCode: 0 };
  }
  if (!args.bbox) {
    throw new Error("--bbox is required (--pack-geo is parked)");
  }
  if (!args.metroId) throw new Error("--metro-id is required");
  const bbox = parseBbox(args.bbox);
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const candidates = await discoverFeedCandidates({
    bbox,
    fixturesOnly: args.fixturesOnly,
    fixturesDir: args.fixturesDir ?? options.fixturesDir,
    env,
    fetchImpl,
    crosswalk: options.crosswalk ?? null,
  });
  const degraded =
    options.degraded ??
    (args.fixturesOnly ? { transitland: false, mobilityDatabase: false } : liveDegradedFlags(env));
  const { proposal, scorecard } = await writeDiscoveryProposal({
    root: options.root ?? ROOT,
    metroId: args.metroId,
    label: args.label,
    bbox,
    candidates,
    forceDraft: args.forceDraft,
    fixturesOnly: args.fixturesOnly,
    radiusKm: args.radiusKm,
    queriedAt: options.queriedAt,
    fetchImpl,
    degraded,
    catalogPath: options.catalogPath,
    catalogSource: options.catalogSource,
  });
  stdout(scorecard);
  return { exitCode: 0, proposal, scorecard };
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  await runDiscovery(process.argv.slice(2));
}

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
