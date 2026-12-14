import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertCacheOnlyOutputPath,
  formatHelp,
  parseArgs,
  parseBbox,
} from "./discover-transit-feed.mjs";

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
});
