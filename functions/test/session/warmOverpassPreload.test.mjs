import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildWarmPreloadQueries,
  handleSessionWarmPreloadWrite,
} from "../../session/warmOverpassPreload.mjs";

const measuringWarmGolden = JSON.parse(
  readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../src/services/geo/overpass/measuringWarmQuery.golden.json",
    ),
    "utf8",
  ),
);

describe("warmOverpassPreload", () => {
  it("builds coastline, landmass, and measuring warm queries", () => {
    const queries = buildWarmPreloadQueries({
      south: 40.74,
      west: -74.01,
      north: 40.77,
      east: -73.97,
    });

    assert.equal(queries.length, 5);
    assert.match(queries[0], /natural"="coastline"/);
    assert.match(queries[1], /natural"="water"/);
    assert.doesNotMatch(queries[1], /area\.searchArea/);
    assert.match(queries[1], /out geom;/);
    assert.match(queries[2], /leisure"="park"/);
  });

  it("omits coastline and landmass warm queries for large AABBs", () => {
    const queries = buildWarmPreloadQueries({
      south: 52.2782562,
      west: 4.7287776,
      north: 52.4310394,
      east: 5.0791622,
    });

    assert.equal(queries.length, 3);
    for (const query of queries) {
      assert.doesNotMatch(query, /natural"="coastline"/);
      assert.doesNotMatch(query, /natural"="water"/);
    }
    assert.match(queries[0], /leisure"="park"/);
  });

  it("matches the client measuring warm golden for park, museum, and hospital", () => {
    const queries = buildWarmPreloadQueries(measuringWarmGolden.bbox);
    const park = queries.find((query) => query.includes('["leisure"="park"]'));
    const museum = queries.find((query) => query.includes('["tourism"="museum"]'));
    const hospital = queries.find((query) => query.includes('["amenity"="hospital"]'));
    assert.equal(park, measuringWarmGolden.park);
    assert.equal(museum, measuringWarmGolden.museum);
    assert.equal(hospital, measuringWarmGolden.hospital);
    assert.equal(park, park.trim());
    assert.equal(museum, museum.trim());
    assert.equal(hospital, hospital.trim());
  });

  it("skips warm preload for free sessions", async () => {
    const result = await handleSessionWarmPreloadWrite({
      data: {
        before: { data: () => undefined },
        after: {
          data: () => ({
            tier: "free",
            gameArea: { south: 40.74, west: -74.01, north: 40.77, east: -73.97 },
          }),
        },
      },
    });

    assert.equal(result.skipped, true);
  });

  it("skips warm preload when game area is unchanged", async () => {
    const gameArea = { south: 40.74, west: -74.01, north: 40.77, east: -73.97 };
    const result = await handleSessionWarmPreloadWrite({
      data: {
        before: { data: () => ({ tier: "premium", gameArea }) },
        after: { data: () => ({ tier: "premium", gameArea }) },
      },
    });

    assert.equal(result.skipped, true);
  });
});
