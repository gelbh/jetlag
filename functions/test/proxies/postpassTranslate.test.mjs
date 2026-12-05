import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { geoJsonToOverpassElements } from "../../proxies/geoJsonToOverpassElements.mjs";
import { classifyOverpassQuery } from "../../proxies/postpassClassify.mjs";
import { buildPostpassSql } from "../../proxies/postpassSql.mjs";

function pointInRing(point, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    if (y > point.lat !== previousY > point.lat) {
      const intersection = ((previousX - x) * (point.lat - y)) / (previousY - y) + x;
      if (point.lon < intersection) inside = !inside;
    }
  }
  return inside;
}

describe("postpassTranslate", () => {
  it("classifies admin QL and builds polygon SQL", () => {
    const ql = `
      [out:json][timeout:25];
      ( relation["boundary"="administrative"]["admin_level"="8"]["name"](53.2,-6.4,53.4,-6.1); );
      out center; >; out geom qt;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "admin");
    assert.equal(c.meta.adminLevel, "8");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_polygon/i);
    assert.match(sql, /admin_level/);
    assert.match(sql, /ST_MakeEnvelope/i);
    assert.equal(sql.endsWith(";"), false);
  });

  it("normalizes admin MultiPolygon to relation + outer ways", () => {
    const fc = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            osm_type: "R",
            osm_id: 42,
            tags: {
              boundary: "administrative",
              admin_level: "8",
              name: "Example",
            },
          },
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [-6.3, 53.3],
                  [-6.2, 53.3],
                  [-6.2, 53.35],
                  [-6.3, 53.35],
                  [-6.3, 53.3],
                ],
              ],
            ],
          },
        },
      ],
    };
    const { elements } = geoJsonToOverpassElements(fc, "admin");
    assert.ok(elements.some((e) => e.type === "relation" && e.id === 42));
    assert.ok(elements.some((e) => e.type === "way" && e.geometry?.length >= 4));
  });

  it("keeps an admin MultiPolygon center inside its largest component", () => {
    const { elements } = geoJsonToOverpassElements(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { osm_type: "R", osm_id: 43 },
            geometry: {
              type: "MultiPolygon",
              coordinates: [
                [
                  [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 1],
                    [0, 0],
                  ],
                ],
                [
                  [
                    [2, 0],
                    [4, 0],
                    [4, 2],
                    [2, 2],
                    [2, 0],
                  ],
                ],
              ],
            },
          },
        ],
      },
      "admin",
    );

    const center = elements[0].center;
    assert.ok(center);
    assert.equal(
      pointInRing(center, [
        [2, 0],
        [4, 0],
        [4, 2],
        [2, 2],
        [2, 0],
      ]),
      true,
    );
  });

  it("classifies places QL", () => {
    const ql = `
      [out:json][timeout:25];
      ( node["amenity"="cafe"](53.3,-6.3,53.4,-6.2); );
      out center 200;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "places");
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_pointlinepolygon /);
    assert.match(sql, /SELECT osm_id, osm_type, tags, ST_PointOnSurface\(geom\) AS geom /);
    assert.match(sql, /ST_MakeEnvelope/i);
    assert.match(sql, /amenity/);
  });

  it("classifies unquoted (tentacle-shaped) around QL with prefiltered DWithin", () => {
    const ql = `[out:json][timeout:25];(node(around:1609.344,51.5,-0.12)[amenity=hospital];way(around:1609.344,51.5,-0.12)[amenity=hospital];);out center 40;`;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "around");
    assert.deepEqual(c.meta.clauses, [[{ key: "amenity", op: "eq", value: "hospital" }]]);
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_pointlinepolygon /);
    assert.match(sql, /ST_PointOnSurface\(geom\) AS geom/);
    assert.match(sql, /geom && ST_Expand\(/);
    assert.match(sql, /ST_DWithin/i);
  });

  it("keeps way identity for places rows so way N and node N do not collide", () => {
    const { elements } = geoJsonToOverpassElements(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { osm_type: "W", osm_id: 5, tags: { leisure: "park" } },
            geometry: { type: "Point", coordinates: [-0.15, 51.5] },
          },
          {
            type: "Feature",
            properties: { osm_type: "N", osm_id: 5, tags: { leisure: "park" } },
            geometry: { type: "Point", coordinates: [-0.1, 51.51] },
          },
        ],
      },
      "places",
    );
    assert.deepEqual(elements[0], {
      type: "way",
      id: 5,
      lat: 51.5,
      lon: -0.15,
      center: { lat: 51.5, lon: -0.15 },
      tags: { leisure: "park" },
    });
    assert.deepEqual(elements[1], {
      type: "node",
      id: 5,
      lat: 51.51,
      lon: -0.1,
      tags: { leisure: "park" },
    });
  });

  it("quotes apostrophes in filter values", () => {
    const ql = `[out:json];( node["name"="McDonald's"](53.3,-6.3,53.4,-6.2); );out center 200;`;
    assert.match(buildPostpassSql(classifyOverpassQuery(ql)), /tags->>'name' = 'McDonald''s'/);
  });

  it("classifies metro QL", () => {
    const ql = `
      [out:json][timeout:25];
      ( relation(around:1609,51.5,-0.12)["route"~"subway|light_rail|tram|monorail"]["name"]; );
      out center 40;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "metro");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_line/i);
    assert.match(sql, /ST_DWithin/i);
    assert.match(sql, /subway/);
  });

  it("classifies linear QL and normalizes LineString ways", () => {
    const ql = `
      [out:json][timeout:25];
      ( way["highway"="primary"](53.2,-6.4,53.4,-6.1); );
      out geom;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "linear");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_line/i);
    assert.match(sql, /ST_MakeEnvelope/i);
    assert.match(sql, /highway/);

    const { elements } = geoJsonToOverpassElements(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              osm_type: "W",
              osm_id: 7,
              tags: { highway: "primary" },
            },
            geometry: {
              type: "LineString",
              coordinates: [
                [-6.3, 53.3],
                [-6.2, 53.31],
                [-6.1, 53.32],
              ],
            },
          },
        ],
      },
      "linear",
    );
    assert.equal(elements.length, 1);
    assert.equal(elements[0].type, "way");
    assert.equal(elements[0].geometry.length, 3);
    assert.equal(elements[0].geometry[0].lat, 53.3);
    assert.equal(elements[0].geometry[0].lon, -6.3);
  });

  it("classifies coastline QL", () => {
    const ql = `
      [out:json][timeout:25];
      way["natural"="coastline"](53.2,-6.4,53.4,-6.1);
      out geom;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "coastline");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_line/i);
    assert.match(sql, /coastline/);
    assert.match(sql, /ST_MakeEnvelope/i);
  });

  it("classifies landmass QL", () => {
    const ql = `
      [out:json][timeout:25];
      (
        way["natural"="water"](53.2,-6.4,53.4,-6.1);
        way["waterway"~"^(river|canal|dock)$"](53.2,-6.4,53.4,-6.1);
        relation["place"~"^(island|islet)$"]["name"](53.2,-6.4,53.4,-6.1);
      );
      out geom;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "landmass");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_line/i);
    assert.match(sql, /postpass_polygon/i);
    assert.match(sql, /natural.*=.*water|water.*natural/i);
    assert.match(sql, /waterway/);
    assert.match(sql, /ST_MakeEnvelope/i);
  });

  it("normalizes landmass water polygons to tagged ways", () => {
    const { elements } = geoJsonToOverpassElements(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              osm_type: "W",
              osm_id: 9,
              tags: { natural: "water" },
            },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [-6.3, 53.3],
                  [-6.2, 53.3],
                  [-6.2, 53.35],
                  [-6.3, 53.35],
                  [-6.3, 53.3],
                ],
              ],
            },
          },
        ],
      },
      "landmass",
    );
    const waterWays = elements.filter((e) => e.type === "way" && e.tags?.natural === "water");
    assert.equal(waterWays.length, 1);
    assert.ok(waterWays[0].geometry?.length >= 4);
  });

  it("classifies measuring admin borders as linear, not admin polygons", () => {
    const ql = `
      [out:json][timeout:25];
      (
        way["boundary"="administrative"]["admin_level"="8"](53.2,-6.4,53.4,-6.1);
      );
      out geom;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "linear");
    const sql = buildPostpassSql(c);
    assert.match(sql, /postpass_line/i);
    assert.doesNotMatch(sql, /postpass_polygon/i);
  });

  it("fails closed when places QL has no bbox or around", () => {
    const c = classifyOverpassQuery(`[out:json];(node["amenity"="cafe"];);out center;`);
    assert.equal(c, null);
  });

  it("ORs union selectors and dedupes node/way/relation clauses", () => {
    const ql = `
      [out:json][timeout:25];
      (
        node["railway"="station"](51.48,-0.2,51.55,0.0);
        way["railway"="station"](51.48,-0.2,51.55,0.0);
        relation["railway"="station"](51.48,-0.2,51.55,0.0);
        node["railway"="halt"](51.48,-0.2,51.55,0.0);
        way["railway"="halt"](51.48,-0.2,51.55,0.0);
        relation["railway"="halt"](51.48,-0.2,51.55,0.0);
      );
      out center 200;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "places");
    assert.equal(c.meta.clauses.length, 2);
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_pointlinepolygon /);
    assert.match(sql, /\(\(tags->>'railway' = 'station'\) OR \(tags->>'railway' = 'halt'\)\)/);
  });

  it("keeps filters inside one clause ANDed and maps ,i to ~*", () => {
    const ql = `
      [out:json][timeout:25];
      ( node["amenity"="fast_food"]["name"~"McDonald",i](53.3,-6.3,53.4,-6.2); );
      out center 200;
    `;
    const sql = buildPostpassSql(classifyOverpassQuery(ql));
    assert.match(sql, /\(tags->>'amenity' = 'fast_food' AND tags->>'name' ~\* 'McDonald'\)/);
  });

  it("translates existence filters", () => {
    const ql = `
      [out:json][timeout:25];
      ( way["highway"]["name"](53.3,-6.3,53.4,-6.2); );
      out center 200;
    `;
    const sql = buildPostpassSql(classifyOverpassQuery(ql));
    assert.match(sql, /\(tags \? 'highway' AND tags \? 'name'\)/);
  });

  it("leaves regex unanchored for around queries", () => {
    const ql = `
      [out:json][timeout:25];
      (
        node(around:1609.344,51.5,-0.12)["amenity"~"cafe|restaurant"];
        way(around:1609.344,51.5,-0.12)["amenity"~"cafe|restaurant"];
      );
      out center 40;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "around");
    assert.equal(c.meta.clauses.length, 1);
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_pointlinepolygon /);
    assert.match(sql, /tags->>'amenity' ~ 'cafe\|restaurant'/);
    assert.doesNotMatch(sql, /\^\(/);
  });

  it("ORs linear union clauses on postpass_line", () => {
    const ql = `
      [out:json][timeout:25];
      (
        way["railway"="rail"]["highspeed"="yes"](53.2,-6.4,53.4,-6.1);
        way["railway"="light_rail"](53.2,-6.4,53.4,-6.1);
      );
      out geom;
    `;
    const c = classifyOverpassQuery(ql);
    assert.equal(c.family, "linear");
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_line /);
    assert.match(
      sql,
      /\(\(tags->>'railway' = 'rail' AND tags->>'highspeed' = 'yes'\) OR \(tags->>'railway' = 'light_rail'\)\)/,
    );
  });

  it("ORs unquoted catalog-shaped bbox union selectors", () => {
    const b = "51.48,-0.2,51.55,0.0";
    const selectors = ["[tourism=museum]", "[amenity=museum]"]
      .flatMap((s) => ["node", "way", "relation"].map((t) => `${t}${s}(${b});`))
      .join("");
    const c = classifyOverpassQuery(`[out:json][timeout:25];(${selectors});out center 200;`);
    assert.equal(c.family, "places");
    assert.equal(c.meta.clauses.length, 2);
    const sql = buildPostpassSql(c);
    assert.match(sql, /FROM postpass_pointlinepolygon /);
    assert.match(sql, /\(\(tags->>'tourism' = 'museum'\) OR \(tags->>'amenity' = 'museum'\)\)/);
  });

  it("ANDs unquoted multi-filter clauses with existence", () => {
    const ql = `[out:json][timeout:25];(node[aeroway=aerodrome][iata](51.48,-0.2,51.55,0.0);way[aeroway=aerodrome][iata](51.48,-0.2,51.55,0.0););out center 200;`;
    const sql = buildPostpassSql(classifyOverpassQuery(ql));
    assert.match(sql, /\(tags->>'aeroway' = 'aerodrome' AND tags \? 'iata'\)/);
  });

  it("classifies nwr statements", () => {
    const c = classifyOverpassQuery(
      `[out:json];( nwr["amenity"="cafe"](53.3,-6.3,53.4,-6.2); );out center 200;`,
    );
    assert.equal(c.family, "places");
    assert.equal(c.meta.clauses.length, 1);
  });

  it("fails closed on filters Postpass SQL cannot mirror", () => {
    for (const filter of [
      '["amenity"!="cafe"]',
      '[!"name"]',
      '[~"^addr"~"."]',
      '["name"="x",i]',
      '["name"!~"x"]',
      "[amenity!=cafe]",
      "[!name]",
    ]) {
      const ql = `[out:json];( node${filter}(53.3,-6.3,53.4,-6.2); );out center 200;`;
      assert.equal(classifyOverpassQuery(ql), null, filter);
    }
  });

  it("fails closed when a union statement cannot be parsed", () => {
    const b = "53.3,-6.3,53.4,-6.2";
    for (const statement of [
      `way(${b})["amenity"="pub"];`,
      `node(area.a)["amenity"="pub"];`,
      `nw["amenity"="pub"](${b});`,
      `node(${b});`,
    ]) {
      const ql = `[out:json];( node["amenity"="cafe"](${b}); ${statement} );out center 200;`;
      assert.equal(classifyOverpassQuery(ql), null, statement);
    }
  });

  it("parses rel shorthand statements", () => {
    const c = classifyOverpassQuery(
      `[out:json];( node["amenity"="cafe"](53.3,-6.3,53.4,-6.2); rel["amenity"="pub"](53.3,-6.3,53.4,-6.2); );out center 200;`,
    );
    assert.equal(c.meta.clauses.length, 2);
  });

  it("fails closed on unions with different around filters", () => {
    const ql = `[out:json];( node(around:100,51.5,-0.12)["amenity"="cafe"]; node(around:9000,51.5,-0.12)["amenity"="pub"]; );out center 40;`;
    assert.equal(classifyOverpassQuery(ql), null);
  });
});
