import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertCacheOnlyOutputPath,
  discoverFeedCandidates,
  formatHelp,
  joinFeedCandidates,
  parseArgs,
  parseBbox,
  rankFeedCandidates,
} from "./discover-transit-feed.mjs";

const FIXTURE_DIR = new URL("./fixtures/discover-transit/", import.meta.url);
const QUERY_BBOX = "-0.5,51.3,0.3,51.7";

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
    assert.match(help, /pack-geo/i);
    assert.match(help, /parked/i);
  });

  it("accepts --fixtures-only", () => {
    const args = parseArgs(["--bbox", QUERY_BBOX, "--fixtures-only"]);
    assert.equal(args.fixturesOnly, true);
    assert.equal(args.bbox, QUERY_BBOX);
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
    assert.equal(paired.mdbId, "1001");
    assert.equal(paired.downloadUrl, "https://files.mobilitydatabase.org/mdb-1001/latest.zip");
    assert.equal(paired.gates.auth, true);

    const distractor = ranked.find((candidate) => candidate.mdbId === "1002");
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
    assert.equal(ranked[0].mdbId, "1001");
    assert.equal(ranked.find((candidate) => candidate.mdbId === "1002").gates.auth, false);
  });

  it("requests Transitland GTFS, GTFS-RT, and MDB by bbox", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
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
      .filter((call) => call.url.includes("transit.land"))
      .map((call) => new URL(call.url));
    const specs = tlUrls.map((url) => url.searchParams.get("spec")).sort();
    assert.deepEqual(specs, ["gtfs", "gtfs-rt"]);
    for (const url of tlUrls) {
      assert.equal(url.origin + url.pathname, "https://transit.land/api/v2/rest/feeds");
      assert.equal(url.searchParams.get("bbox"), QUERY_BBOX);
      assert.equal(url.searchParams.get("apikey"), "tl-key");
    }
    assert.ok(calls.some((call) => call.init?.headers?.apikey === "tl-key"));

    const mdbCall = calls.find((call) => call.url.includes("mobilitydatabase.org"));
    assert.ok(mdbCall);
    const mdbUrl = new URL(mdbCall.url);
    assert.equal(mdbUrl.origin + mdbUrl.pathname, "https://api.mobilitydatabase.org/v1/gtfs_feeds");
    assert.equal(mdbUrl.searchParams.get("dataset_latitudes"), "51.3,51.7");
    assert.equal(mdbUrl.searchParams.get("dataset_longitudes"), "-0.5,0.3");
    assert.equal(mdbUrl.searchParams.get("bounding_filter_method"), "partially_enclosed");
    assert.equal(mdbCall.init?.headers?.Authorization, "Bearer mdb-token");
  });
});
