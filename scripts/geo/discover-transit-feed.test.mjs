import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertCacheOnlyOutputPath,
  discoverFeedCandidates,
  formatHelp,
  joinFeedCandidates,
  parseArgs,
  parseBbox,
  parseCrosswalkCsv,
  rankFeedCandidates,
  runDiscovery,
  writeDiscoveryProposal,
} from "./discover-transit-feed.mjs";

const FIXTURE_DIR = new URL("./fixtures/discover-transit/", import.meta.url);
const QUERY_BBOX = "-0.5,51.3,0.3,51.7";

function urlHostname(href) {
  try {
    return new URL(String(href)).hostname;
  } catch {
    return "";
  }
}

function isMobilityDatabaseHost(href) {
  const host = urlHostname(href);
  return host === "api.mobilitydatabase.org" || host === "mobilitydatabase.org";
}

function readFixture(name) {
  return JSON.parse(readFileSync(new URL(name, FIXTURE_DIR), "utf8"));
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

describe("parseBbox", () => {
  it("parses minLon,minLat,maxLon,maxLat", () => {
    assert.deepEqual(parseBbox("-0.2,51.4,0.1,51.6"), {
      minLon: -0.2,
      minLat: 51.4,
      maxLon: 0.1,
      maxLat: 51.6,
    });
  });

  it("rejects inverted or equal edges", () => {
    assert.throws(() => parseBbox("0.1,51.4,-0.2,51.6"));
    assert.throws(() => parseBbox("-0.2,51.6,0.1,51.4"));
    assert.throws(() => parseBbox("-0.2,51.4,-0.2,51.6"));
  });

  it("rejects malformed input", () => {
    assert.throws(() => parseBbox("-0.2,51.4,0.1"));
    assert.throws(() => parseBbox("nope"));
    assert.throws(() => parseBbox(""));
  });
});

describe("assertCacheOnlyOutputPath", () => {
  it("refuses paths outside the transit discovery cache", () => {
    assert.throws(() => assertCacheOnlyOutputPath("src/services/transit/transitCatalog.ts"));
    assert.throws(() => assertCacheOnlyOutputPath("public/geo/gtfs/paris.zip"));
    assert.throws(() => assertCacheOnlyOutputPath(".cache/transit-discovery"));
    assert.throws(() =>
      assertCacheOnlyOutputPath(
        ".cache/transit-discovery/../src/services/transit/transitCatalog.ts",
      ),
    );
  });

  it("allows a path under .cache/transit-discovery/<slug>/", () => {
    const resolved = assertCacheOnlyOutputPath(".cache/transit-discovery/london/proposal.json");
    assert.equal(
      resolved.endsWith(
        `${path.sep}.cache${path.sep}transit-discovery${path.sep}london${path.sep}proposal.json`,
      ),
      true,
    );
  });
});

describe("parseArgs", () => {
  it("sets help", () => {
    assert.equal(parseArgs(["--help"]).help, true);
    assert.equal(parseArgs(["-h"]).help, true);
  });

  it("reads bbox, metro id, and label", () => {
    const args = parseArgs([
      "--bbox",
      "-0.2,51.4,0.1,51.6",
      "--metro-id",
      "london",
      "--label",
      "London",
      "--force-draft",
    ]);
    assert.equal(args.bbox, "-0.2,51.4,0.1,51.6");
    assert.equal(args.metroId, "london");
    assert.equal(args.label, "London");
    assert.equal(args.forceDraft, true);
    assert.equal(args.help, false);
  });

  it("parks --pack-geo", () => {
    assert.throws(() => parseArgs(["--pack-geo", "public/geo/london.geojson"]), /parked/i);
  });

  it("help names bbox and the parked pack-geo flag", () => {
    const help = formatHelp();
    assert.match(help, /--bbox/);
    assert.match(help, /--metro-id/);
    assert.match(help, /--radius-km/);
    assert.match(help, /pack-geo/i);
    assert.match(help, /parked/i);
  });

  it("accepts --fixtures-only", () => {
    const args = parseArgs(["--bbox", QUERY_BBOX, "--fixtures-only"]);
    assert.equal(args.fixturesOnly, true);
    assert.equal(args.bbox, QUERY_BBOX);
  });

  it("reads --radius-km", () => {
    const args = parseArgs(["--bbox", QUERY_BBOX, "--radius-km", "12"]);
    assert.equal(args.radiusKm, 12);
    assert.throws(() => parseArgs(["--radius-km", "0"]));
  });
});

describe("discover feed join and rank", () => {
  it("ranks the paired public feed first and fails auth on the distractor", () => {
    const bbox = parseBbox(QUERY_BBOX);
    const ranked = rankFeedCandidates(
      joinFeedCandidates({
        transitlandFeeds: readFixture("transitland-feeds.json"),
        mdbFeeds: readFixture("mdb-gtfs-feeds.json"),
        crosswalk: readFixture("crosswalk.json"),
      }),
      bbox,
    );

    assert.equal(ranked.length, 3);
    const paired = ranked[0];
    assert.equal(paired.rank, 0);
    assert.equal(paired.transitlandOnestopId, "f-gcpv-publicmetro");
    assert.equal(paired.transitlandRtOnestopId, "f-gcpv-publicmetro-rt");
    assert.equal(paired.mdbId, "mdb-1001");
    assert.equal(paired.downloadUrl, "https://files.mobilitydatabase.org/mdb-1001/latest.zip");
    assert.equal(paired.gates.auth, true);

    const distractor = ranked.find((candidate) => candidate.mdbId === "mdb-1002");
    assert.ok(distractor);
    assert.equal(distractor.authenticationType, 2);
    assert.equal(distractor.gates.auth, false);
    assert.ok(distractor.rank > paired.rank);

    const sideBus = ranked.find((candidate) => candidate.transitlandOnestopId === "f-gcpv-sidebus");
    assert.ok(sideBus);
    assert.equal(sideBus.mdbId, null);
    assert.equal(
      ranked.some((candidate) => candidate.transitlandOnestopId === "f-gcpv-publicmetro-rt"),
      false,
    );
  });

  it("joins mdb_source_id on the Transitland feed without a crosswalk", () => {
    const joined = joinFeedCandidates({
      transitlandFeeds: {
        feeds: [{ onestop_id: "f-direct", spec: "gtfs", mdb_source_id: "mdb-9" }],
      },
      mdbFeeds: [
        {
          id: "mdb-9",
          status: "active",
          source_info: {
            authentication_type: 0,
            license_url: "https://example.com/license",
          },
          latest_dataset: { hosted_url: "https://example.com/direct.zip" },
        },
      ],
      crosswalk: [],
    });
    assert.equal(joined.length, 1);
    assert.equal(joined[0].transitlandOnestopId, "f-direct");
    assert.equal(joined[0].mdbId, "mdb-9");
    assert.equal(joined[0].downloadUrl, "https://example.com/direct.zip");
  });

  it("joins tags.mdb_source_id on the Transitland feed", () => {
    const joined = joinFeedCandidates({
      transitlandFeeds: {
        feeds: [
          {
            onestop_id: "f-tagged",
            spec: "gtfs",
            tags: { mdb_source_id: "42" },
          },
        ],
      },
      mdbFeeds: [
        {
          id: "42",
          status: "active",
          source_info: { authentication_type: 0, license_url: "https://example.com/license" },
          latest_dataset: { hosted_url: "https://example.com/tagged.zip" },
        },
      ],
      crosswalk: [],
    });
    assert.equal(joined[0].transitlandOnestopId, "f-tagged");
    assert.equal(joined[0].mdbId, "mdb-42");
  });

  it("joins Atlas numeric external_id to MDB ids that already use the mdb- prefix", () => {
    const joined = joinFeedCandidates({
      transitlandFeeds: {
        feeds: [{ onestop_id: "f-prefixed", spec: "gtfs" }],
      },
      mdbFeeds: [
        {
          id: "mdb-1001",
          status: "active",
          official: true,
          source_info: { authentication_type: 0, license_url: "https://example.com/license" },
          latest_dataset: { hosted_url: "https://files.mobilitydatabase.org/mdb-1001/latest.zip" },
        },
      ],
      crosswalk: [{ onestop_id: "f-prefixed", mdb_source_id: "1001" }],
    });
    assert.equal(joined[0].transitlandOnestopId, "f-prefixed");
    assert.equal(joined[0].mdbId, "mdb-1001");
    assert.equal(joined[0].downloadUrl, "https://files.mobilitydatabase.org/mdb-1001/latest.zip");
  });

  it("parses Atlas mobility-database crosswalk CSV rows", () => {
    const rows = parseCrosswalkCsv(
      "external_id,onestop_id,entity,name,related\n1001,f-gcpv-publicmetro,feed,Public Metro,o-gcpv\n",
    );
    assert.deepEqual(rows, [{ onestop_id: "f-gcpv-publicmetro", mdb_source_id: "1001" }]);
  });

  it("loads local fixtures and skips the network", async () => {
    let called = false;
    const ranked = await discoverFeedCandidates({
      bbox: parseBbox(QUERY_BBOX),
      fixturesOnly: true,
      fetchImpl() {
        called = true;
        throw new Error("network");
      },
    });
    assert.equal(called, false);
    assert.equal(ranked[0].transitlandOnestopId, "f-gcpv-publicmetro");
    assert.equal(ranked[0].mdbId, "mdb-1001");
    assert.equal(ranked.find((candidate) => candidate.mdbId === "mdb-1002").gates.auth, false);
  });

  it("requests Transitland GTFS, GTFS-RT, MDB, and Atlas crosswalk by bbox", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("crosswalks/mobility-database.csv")) {
        return {
          ok: true,
          status: 200,
          async text() {
            return "external_id,onestop_id,entity,name,related\n";
          },
        };
      }
      if (String(url).includes("transit.land")) {
        return jsonResponse({ feeds: [], meta: {} });
      }
      return jsonResponse([]);
    };

    await discoverFeedCandidates({
      bbox: parseBbox(QUERY_BBOX),
      fixturesOnly: false,
      env: {
        TRANSITLAND_API_KEY: "tl-key",
        MOBILITY_DATABASE_ACCESS_TOKEN: "mdb-token",
      },
      fetchImpl,
    });

    const tlUrls = calls
      .filter(
        (call) =>
          call.url.includes("transit.land/api/v2/rest/feeds") ||
          call.url.includes("transit.land/api/v2/rest/feeds?"),
      )
      .map((call) => new URL(call.url));
    const specs = tlUrls.map((url) => url.searchParams.get("spec")).sort();
    assert.deepEqual(specs, ["gtfs", "gtfs-rt"]);
    for (const url of tlUrls) {
      assert.equal(url.origin + url.pathname, "https://transit.land/api/v2/rest/feeds");
      assert.equal(url.searchParams.get("bbox"), QUERY_BBOX);
      assert.equal(url.searchParams.get("apikey"), "tl-key");
    }
    assert.ok(calls.some((call) => call.init?.headers?.apikey === "tl-key"));
    assert.ok(
      calls.some((call) =>
        call.url.includes("transitland-atlas/main/crosswalks/mobility-database.csv"),
      ),
    );

    const mdbCall = calls.find((call) => isMobilityDatabaseHost(call.url));
    assert.ok(mdbCall);
    const mdbUrl = new URL(mdbCall.url);
    assert.equal(mdbUrl.origin + mdbUrl.pathname, "https://api.mobilitydatabase.org/v1/gtfs_feeds");
    assert.equal(mdbUrl.searchParams.get("dataset_latitudes"), "51.3,51.7");
    assert.equal(mdbUrl.searchParams.get("dataset_longitudes"), "-0.5,0.3");
    assert.equal(mdbUrl.searchParams.get("bounding_filter_method"), "partially_enclosed");
    assert.equal(mdbCall.init?.headers?.Authorization, "Bearer mdb-token");
  });

  it("live dual-key path loads Atlas crosswalk so rank-0 keeps Onestop and MDB", async () => {
    const tl = readFixture("transitland-feeds.json");
    const mdb = readFixture("mdb-gtfs-feeds.json");
    const fetchImpl = async (url) => {
      const href = String(url);
      if (href.includes("crosswalks/mobility-database.csv")) {
        return {
          ok: true,
          status: 200,
          async text() {
            return "external_id,onestop_id,entity,name,related\n1001,f-gcpv-publicmetro,feed,Public Metro,o-gcpv\n";
          },
        };
      }
      if (href.includes("transit.land/api/v2/rest/feeds")) {
        const spec = new URL(href).searchParams.get("spec");
        const feeds =
          spec === "gtfs-rt"
            ? tl.feeds.filter((feed) => feed.spec === "gtfs-rt")
            : tl.feeds.filter((feed) => feed.spec !== "gtfs-rt");
        return jsonResponse({ feeds });
      }
      if (isMobilityDatabaseHost(href)) {
        return jsonResponse(mdb);
      }
      throw new Error(`unexpected fetch ${href}`);
    };

    const ranked = await discoverFeedCandidates({
      bbox: parseBbox(QUERY_BBOX),
      fixturesOnly: false,
      env: {
        TRANSITLAND_API_KEY: "tl-key",
        MOBILITY_DATABASE_ACCESS_TOKEN: "mdb-token",
      },
      fetchImpl,
    });

    assert.equal(ranked[0].transitlandOnestopId, "f-gcpv-publicmetro");
    assert.equal(ranked[0].mdbId, "mdb-1001");
    assert.equal(ranked[0].transitlandRtOnestopId, "f-gcpv-publicmetro-rt");
    assert.equal(ranked[0].downloadUrl, "https://files.mobilitydatabase.org/mdb-1001/latest.zip");
  });
});

const SOFT_SIZE_LIMIT_BYTES = 50 * 1024 * 1024;
const EARTH_RADIUS_KM = 6371;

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

function expectedDraftRadiusKm(bbox) {
  const diagonal = haversineKm([bbox.minLat, bbox.minLon], [bbox.maxLat, bbox.maxLon]);
  return Math.ceil(diagonal / 2 + 5);
}

function headResponse(bytes, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        if (String(name).toLowerCase() === "content-length" && bytes != null) return String(bytes);
        return null;
      },
    },
  };
}

async function withOutputRoot(run) {
  const root = await mkdtemp(path.join(tmpdir(), "transit-discovery-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function fixtureCandidates() {
  return discoverFeedCandidates({
    bbox: parseBbox(QUERY_BBOX),
    fixturesOnly: true,
    fetchImpl() {
      throw new Error("network");
    },
  });
}

function proposalInput(root, overrides = {}) {
  return {
    root,
    metroId: "public-metro",
    label: "Public Metro",
    bbox: parseBbox(QUERY_BBOX),
    queriedAt: "2026-12-14T00:00:00.000Z",
    fixturesOnly: true,
    forceDraft: false,
    fetchImpl() {
      throw new Error("network");
    },
    ...overrides,
  };
}

function cacheFile(root, metroId, name) {
  return path.join(root, ".cache", "transit-discovery", metroId, name);
}

describe("discovery proposal writers", () => {
  it("writes proposal schema v1 and both draft snippets", async () => {
    const bbox = parseBbox(QUERY_BBOX);
    const candidates = await fixtureCandidates();
    await withOutputRoot(async (root) => {
      const written = await writeDiscoveryProposal(
        proposalInput(root, {
          candidates: candidates.map((candidate, index) =>
            index === 0 ? { ...candidate, estimatedBytes: 1024 } : candidate,
          ),
        }),
      );
      const proposalPath = cacheFile(root, "public-metro", "proposal.json");
      const metroSnippetPath = cacheFile(root, "public-metro", "draft-transit-metro.ts.snippet");
      const sourcesSnippetPath = cacheFile(root, "public-metro", "draft-metro-sources.mjs.snippet");
      const proposal = JSON.parse(await readFile(proposalPath, "utf8"));
      const metroSnippet = await readFile(metroSnippetPath, "utf8");
      const sourcesSnippet = await readFile(sourcesSnippetPath, "utf8");

      assert.equal(proposal.schemaVersion, 1);
      assert.equal(proposal.queriedAt, "2026-12-14T00:00:00.000Z");
      assert.deepEqual(proposal.bbox, bbox);
      assert.equal(proposal.metroId, "public-metro");
      assert.equal(proposal.label, "Public Metro");
      assert.equal(proposal.selectedRank, 0);
      assert.deepEqual(proposal.degraded, { transitland: false, mobilityDatabase: false });
      assert.equal(proposal.candidates[0].transitlandOnestopId, "f-gcpv-publicmetro");
      assert.equal(proposal.candidates[0].mdbId, "mdb-1001");
      assert.equal(proposal.candidates[0].estimatedBytes, 1024);
      assert.equal(proposal.candidates[0].gates.license, true);
      assert.equal(proposal.candidates[0].gates.auth, true);
      assert.equal(proposal.candidates[0].gates.size, true);
      assert.ok(
        proposal.draftPaths.includes(
          ".cache/transit-discovery/public-metro/draft-transit-metro.ts.snippet",
        ),
      );
      assert.ok(
        proposal.draftPaths.includes(
          ".cache/transit-discovery/public-metro/draft-metro-sources.mjs.snippet",
        ),
      );
      assert.deepEqual(written.proposal, proposal);

      assert.match(metroSnippet, /id:\s*"public-metro"/);
      assert.match(metroSnippet, /transitlandFeed:\s*"f-gcpv-publicmetro"/);
      assert.match(metroSnippet, /transitlandRtFeed:\s*"f-gcpv-publicmetro-rt"/);
      assert.match(metroSnippet, new RegExp(`radiusKm:\\s*${expectedDraftRadiusKm(bbox)}`));
      const centerMatch = metroSnippet.match(/center:\s*\[([^\]]+)\]/);
      assert.ok(centerMatch);
      const [lat, lng] = centerMatch[1].split(",").map((part) => Number(part.trim()));
      assert.equal(lat, (bbox.minLat + bbox.maxLat) / 2);
      assert.equal(lng, (bbox.minLon + bbox.maxLon) / 2);

      assert.match(sourcesSnippet, /feedOnestopId:\s*"f-gcpv-publicmetro"/);
      assert.match(sourcesSnippet, /name:\s*"mdb-1001-latest\.zip"/);
      assert.match(sourcesSnippet, /https:\/\/example\.com\/public-license/);
      assert.match(sourcesSnippet, /https:\/\/files\.mobilitydatabase\.org\/mdb-1001\/latest\.zip/);
      assert.match(sourcesSnippet, /auth/i);
    });
  });

  it("fails the size gate above 50 MiB without a HEAD when estimatedBytes is set", async () => {
    const candidates = await fixtureCandidates();
    const estimatedBytes = SOFT_SIZE_LIMIT_BYTES + 1;
    let headed = false;
    await withOutputRoot(async (root) => {
      const written = await writeDiscoveryProposal(
        proposalInput(root, {
          candidates: candidates.map((candidate, index) =>
            index === 0 ? { ...candidate, estimatedBytes } : candidate,
          ),
          fetchImpl() {
            headed = true;
            throw new Error("head");
          },
        }),
      );
      assert.equal(headed, false);
      assert.equal(written.proposal.candidates[0].estimatedBytes, estimatedBytes);
      assert.equal(written.proposal.candidates[0].gates.size, false);
    });
  });

  it("HEADs the selected download and passes size at or under 50 MiB", async () => {
    const candidates = await fixtureCandidates();
    let method = null;
    let requested = null;
    await withOutputRoot(async (root) => {
      const written = await writeDiscoveryProposal(
        proposalInput(root, {
          candidates,
          fixturesOnly: false,
          fetchImpl(url, init) {
            method = init?.method;
            requested = String(url);
            return headResponse(SOFT_SIZE_LIMIT_BYTES);
          },
        }),
      );
      assert.equal(method, "HEAD");
      assert.equal(requested, candidates[0].downloadUrl);
      assert.equal(written.proposal.candidates[0].estimatedBytes, SOFT_SIZE_LIMIT_BYTES);
      assert.equal(written.proposal.candidates[0].gates.size, true);
    });
  });

  it("does not pass the size gate when HEAD fails", async () => {
    const candidates = await fixtureCandidates();
    await withOutputRoot(async (root) => {
      const written = await writeDiscoveryProposal(
        proposalInput(root, {
          candidates,
          fixturesOnly: false,
          fetchImpl() {
            return headResponse(null, 404);
          },
        }),
      );
      assert.equal(written.proposal.candidates[0].estimatedBytes, null);
      assert.notEqual(written.proposal.candidates[0].gates.size, true);
    });
  });

  it("throws for a shipped metro id unless --force-draft, and still writes only under cache", async () => {
    const candidates = await fixtureCandidates();
    await withOutputRoot(async (root) => {
      await assert.rejects(
        () => writeDiscoveryProposal(proposalInput(root, { metroId: "paris", candidates })),
        /force-draft/,
      );
      await assert.rejects(access(cacheFile(root, "paris", "proposal.json")));

      const written = await writeDiscoveryProposal(
        proposalInput(root, { metroId: "paris", candidates, forceDraft: true }),
      );
      const proposal = JSON.parse(
        await readFile(cacheFile(root, "paris", "proposal.json"), "utf8"),
      );
      assert.equal(proposal.schemaVersion, 1);
      assert.equal(proposal.metroId, "paris");
      assert.equal(written.proposal.metroId, "paris");
      for (const draftPath of proposal.draftPaths) {
        assert.match(draftPath, /^\.cache\/transit-discovery\/paris\//);
      }
      await assert.rejects(access(path.join(root, "src")));

      await assert.rejects(
        () =>
          writeDiscoveryProposal(
            proposalInput(root, { metroId: "..", candidates, forceDraft: true }),
          ),
        /cache/i,
      );
    });
  });

  it("prints a scorecard with rank, ids, license, auth, size, and degraded indexes", async () => {
    await withOutputRoot(async (root) => {
      const lines = [];
      let fetched = false;
      await runDiscovery(
        [
          "--bbox",
          QUERY_BBOX,
          "--metro-id",
          "public-metro",
          "--label",
          "Public Metro",
          "--fixtures-only",
          "--radius-km",
          "12",
        ],
        {
          root,
          stdout(text) {
            lines.push(String(text));
          },
          fetchImpl() {
            fetched = true;
            throw new Error("network");
          },
          queriedAt: "2026-12-14T00:00:00.000Z",
        },
      );
      const scorecard = lines.join("\n");
      assert.equal(fetched, false);
      assert.match(scorecard, /rank/i);
      assert.match(scorecard, /f-gcpv-publicmetro/);
      assert.match(scorecard, /1001/);
      assert.match(scorecard, /license/i);
      assert.match(scorecard, /auth/i);
      assert.match(scorecard, /size/i);
      assert.match(scorecard, /degraded/i);
      assert.match(scorecard, /transitland/i);
      const metroSnippet = await readFile(
        cacheFile(root, "public-metro", "draft-transit-metro.ts.snippet"),
        "utf8",
      );
      assert.match(metroSnippet, /radiusKm:\s*12/);
    });
  });

  it("uses the MDB id and auth info URL when Transitland onestop is missing", async () => {
    await withOutputRoot(async (root) => {
      await writeDiscoveryProposal(
        proposalInput(root, {
          metroId: "shuttle",
          label: "Shuttle",
          candidates: [
            {
              rank: 0,
              transitlandOnestopId: null,
              transitlandRtOnestopId: null,
              mdbId: "mdb-1002",
              provider: "Private Shuttle",
              status: "inactive",
              licenseUrl: "https://example.com/private-license",
              authenticationType: 2,
              authenticationInfoUrl: "https://example.com/private-auth",
              downloadUrl: "https://example.com/private.zip",
              gates: { license: true, auth: false },
              estimatedBytes: 2048,
            },
          ],
        }),
      );
      const sourcesSnippet = await readFile(
        cacheFile(root, "shuttle", "draft-metro-sources.mjs.snippet"),
        "utf8",
      );
      assert.match(sourcesSnippet, /feedOnestopId:\s*"mdb-1002"/);
      assert.match(sourcesSnippet, /https:\/\/example\.com\/private-license/);
      assert.match(sourcesSnippet, /https:\/\/example\.com\/private-auth/);
      assert.match(sourcesSnippet, /auth/i);
    });
  });
});

describe("one-key degrade", () => {
  it("writes an MDB-only proposal with degraded.transitland when the Transitland key is missing", async () => {
    const calls = [];
    await withOutputRoot(async (root) => {
      const { proposal } = await runDiscovery(
        ["--bbox", QUERY_BBOX, "--metro-id", "public-metro", "--label", "Public Metro"],
        {
          root,
          env: { MOBILITY_DATABASE_ACCESS_TOKEN: "mdb-token" },
          queriedAt: "2026-12-14T00:00:00.000Z",
          stdout() {},
          fetchImpl(url) {
            const href = String(url);
            calls.push(href);
            if (
              urlHostname(href) === "transit.land" ||
              urlHostname(href).endsWith(".transit.land")
            ) {
              throw new Error("transitland should be skipped");
            }
            if (isMobilityDatabaseHost(href)) {
              return jsonResponse(readFixture("mdb-gtfs-feeds.json"));
            }
            return headResponse(1024);
          },
        },
      );

      assert.deepEqual(proposal.degraded, { transitland: true, mobilityDatabase: false });
      assert.equal(
        calls.some(
          (href) =>
            urlHostname(href) === "transit.land" || urlHostname(href).endsWith(".transit.land"),
        ),
        false,
      );
      assert.ok(calls.some((href) => isMobilityDatabaseHost(href)));
      assert.ok(proposal.candidates.length > 0);
      for (const candidate of proposal.candidates) {
        assert.equal(candidate.transitlandOnestopId, null);
        assert.ok(candidate.mdbId);
      }
      assert.equal(proposal.candidates[0].mdbId, "mdb-1001");
    });
  });

  it("writes a Transitland-only proposal with failed license and unknown download when the MDB token is missing", async () => {
    const calls = [];
    await withOutputRoot(async (root) => {
      const { proposal, scorecard } = await runDiscovery(
        ["--bbox", QUERY_BBOX, "--metro-id", "public-metro", "--label", "Public Metro"],
        {
          root,
          env: { TRANSITLAND_API_KEY: "tl-key" },
          queriedAt: "2026-12-14T00:00:00.000Z",
          stdout() {},
          fetchImpl(url) {
            const href = String(url);
            calls.push(href);
            if (isMobilityDatabaseHost(href)) {
              throw new Error("mobility database should be skipped");
            }
            const spec = new URL(href).searchParams.get("spec");
            if (spec === "gtfs-rt") return jsonResponse({ feeds: [] });
            return jsonResponse({
              feeds: [
                {
                  onestop_id: "f-gcpv-publicmetro",
                  spec: "gtfs",
                  name: "Public Metro",
                },
              ],
            });
          },
        },
      );

      assert.deepEqual(proposal.degraded, { transitland: false, mobilityDatabase: true });
      assert.equal(
        calls.some((href) => isMobilityDatabaseHost(href)),
        false,
      );
      assert.ok(
        calls.some(
          (href) =>
            urlHostname(href) === "transit.land" || urlHostname(href).endsWith(".transit.land"),
        ),
      );
      const selected = proposal.candidates.find((candidate) => candidate.rank === 0);
      assert.ok(selected);
      assert.equal(selected.transitlandOnestopId, "f-gcpv-publicmetro");
      assert.equal(selected.mdbId, null);
      assert.equal(selected.gates.license, false);
      assert.equal(selected.gates.auth, null);
      assert.equal(selected.downloadUrl, null);
      assert.equal(selected.gates.size, null);
      assert.match(scorecard, /license fail/);
      assert.match(scorecard, /auth unknown/);
      assert.match(scorecard, /size unknown/);
      assert.match(scorecard, /degraded transitland=false mobilityDatabase=true/);
    });
  });
});
