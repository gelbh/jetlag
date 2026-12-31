import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import area from "@turf/area";
import bbox from "@turf/bbox";
import { featureCollection } from "@turf/helpers";
import simplify from "@turf/simplify";
import union from "@turf/union";
import { LEIPZIG_STADTBEZIRKE } from "./leipzig-stadtbezirk-table.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = path.join(root, "public", "geo", "leipzig");
const UA = "JetlagLeipzigPackBuild/1.0 (https://github.com/gelbh/jetlag)";
const BASE =
  "https://static.leipzig.de/fileadmin/mediendatenbank/leipzig-de/Stadt/02.1_Dez1_Allgemeine_Verwaltung/12_Statistik_und_Wahlen/Geodaten";
const SQ_M_TO_SQ_MI = 2589988.110336;

function utm33ToLonLat([easting, northing]) {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const x = easting - 500000;
  const mu = northing / k0 / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const fp =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin = Math.sin(fp);
  const cos = Math.cos(fp);
  const tan = Math.tan(fp);
  const c1 = ep2 * cos ** 2;
  const t1 = tan ** 2;
  const n1 = a / Math.sqrt(1 - e2 * sin ** 2);
  const r1 = (a * (1 - e2)) / (1 - e2 * sin ** 2) ** 1.5;
  const d = x / (n1 * k0);
  const lat =
    fp -
    ((n1 * tan) / r1) *
      (d ** 2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2 - 3 * c1 ** 2) * d ** 6) / 720);
  const lon =
    (15 * Math.PI) / 180 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2) * d ** 5) / 120) /
      cos;
  const round = (rad) => Number(((rad * 180) / Math.PI).toFixed(6));
  return [round(lon), round(lat)];
}

function toWgs84(geometry) {
  const ring = (coords) => coords.map(utm33ToLonLat);
  if (geometry.type === "Polygon") {
    return { type: "Polygon", coordinates: geometry.coordinates.map(ring) };
  }
  if (geometry.type === "MultiPolygon") {
    return { type: "MultiPolygon", coordinates: geometry.coordinates.map((p) => p.map(ring)) };
  }
  throw new Error(`Unsupported geometry ${geometry.type}`);
}

function feature(properties, geometry) {
  return simplify(
    { type: "Feature", properties, geometry },
    { tolerance: 0.00015, highQuality: true, mutate: false },
  );
}

async function fetchCollection(name, expected) {
  const res = await fetch(`${BASE}/${name}`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  const collection = await res.json();
  if (collection.crs?.properties?.name !== "EPSG:25833") {
    throw new Error(`${name} is not EPSG:25833`);
  }
  if (collection.features?.length !== expected) {
    throw new Error(`${name}: expected ${expected} features, got ${collection.features?.length}`);
  }
  return collection.features;
}

async function writeJson(file, value, pretty = false) {
  await writeFile(path.join(outDir, file), `${JSON.stringify(value, null, pretty ? 2 : 0)}\n`);
}

function closeStadtbezirkGaps(primary, secondary) {
  return primary.map((district) => {
    const id = district.properties.stadtbezirkId;
    const children = secondary.filter((child) => child.properties.parentId === id);
    const merged = union(featureCollection([district, ...children]));
    if (!merged) throw new Error(`Stadtbezirk union failed ${id}`);
    return { ...district, geometry: merged.geometry };
  });
}

function withoutInteriorRings(geometry) {
  if (geometry.type === "Polygon") {
    return { type: "Polygon", coordinates: [geometry.coordinates[0]] };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map((polygon) => [polygon[0]]),
    };
  }
  throw new Error(`Unsupported geometry ${geometry.type}`);
}

function cityFromPrimary(primary) {
  const merged = union(featureCollection(primary));
  if (!merged) throw new Error("City union failed");
  return feature({ name: "Leipzig" }, withoutInteriorRings(merged.geometry));
}

async function closeShippedBoundaries() {
  const primary = JSON.parse(
    await readFile(path.join(outDir, "stadtbezirke.geojson"), "utf8"),
  ).features;
  const secondary = JSON.parse(
    await readFile(path.join(outDir, "ortsteile.geojson"), "utf8"),
  ).features;
  const closed = closeStadtbezirkGaps(primary, secondary);
  await writeJson("stadtbezirke.geojson", featureCollection(closed));
  await writeJson("city.geojson", featureCollection([cityFromPrimary(closed)]));
}

async function main() {
  const rawPrimary = await fetchCollection("Stadtbezirke_Leipzig_UTM33N.json", 10);
  const rawSecondary = await fetchCollection("Ortsteile_Leipzig_UTM33N.json", 63);
  const bySbz = new Map(rawPrimary.map((f) => [String(f.properties.SBZ), f]));
  const idBySbz = new Map(LEIPZIG_STADTBEZIRKE.map((row) => [row.sbz, row.id]));

  const primary = LEIPZIG_STADTBEZIRKE.map((row) => {
    const hit = bySbz.get(row.sbz);
    if (!hit?.geometry) throw new Error(`Missing Stadtbezirk ${row.sbz}`);
    return feature({ name: row.name, stadtbezirkId: row.id }, toWgs84(hit.geometry));
  });

  const secondary = rawSecondary
    .map((f) => {
      const ot = String(f.properties.OT).padStart(2, "0");
      const parentId = idBySbz.get(ot[0]);
      if (!parentId || !f.geometry) throw new Error(`Bad Ortsteil ${ot}`);
      return feature({ name: f.properties.Name, ortsteilId: ot, parentId }, toWgs84(f.geometry));
    })
    .sort((a, b) => a.properties.ortsteilId.localeCompare(b.properties.ortsteilId));

  const closedPrimary = closeStadtbezirkGaps(primary, secondary);
  const city = cityFromPrimary(closedPrimary);

  const [west, south, east, north] = bbox(featureCollection(closedPrimary));
  const box = {
    south: Number((south - 0.01).toFixed(4)),
    west: Number((west - 0.01).toFixed(4)),
    north: Number((north + 0.01).toFixed(4)),
    east: Number((east + 0.01).toFixed(4)),
  };
  const sqMi = (f) => Number((area(f) / SQ_M_TO_SQ_MI).toFixed(2));
  console.log("bbox", JSON.stringify(box));
  console.log("bundled:leipzig", sqMi(city));
  for (const f of closedPrimary)
    console.log(`bundled:leipzig-${f.properties.stadtbezirkId}`, sqMi(f));

  await mkdir(path.join(outDir, "ortsteile"), { recursive: true });
  await writeJson("stadtbezirke.geojson", featureCollection(closedPrimary));
  await writeJson("ortsteile.geojson", featureCollection(secondary));
  for (const row of LEIPZIG_STADTBEZIRKE) {
    const children = secondary.filter((f) => f.properties.parentId === row.id);
    await writeJson(`ortsteile/${row.id}.geojson`, featureCollection(children));
  }
  await writeJson("city.geojson", featureCollection([city]));
  await writeJson("coastline.json", { source: "none", bbox: box, segments: [] }, true);
  await writeJson("international_border.json", { source: "none", bbox: box, segments: [] }, true);
  await writeFile(
    path.join(outDir, "ATTRIBUTION.txt"),
    `Leipzig city pack geo

Boundaries
- Stadtbezirk and Ortsteil polygons: Stadt Leipzig, Amt für Statistik und Wahlen, ${new Date().getFullYear()}.
- Datenlizenz Deutschland Namensnennung 2.0, https://www.govdata.de/dl-de/by-2-0
- Source: ${BASE}/
- Modified: reprojected from EPSG:25833 to WGS84 and simplified.

POI
- Wikidata Query Service (CC0).

Sea level seed
- Open-Meteo elevation API.

Coastline and international border
- Inland stubs (empty segments).

GTFS
- gtfs.de Germany full free feed, data from DELFI e.V., CC BY 4.0. Clipped and reduced to a stop and route graph.
`,
  );
}

const run = process.argv.includes("--close-shipped") ? closeShippedBoundaries : main;
run().catch((err) => {
  console.error(err);
  process.exit(1);
});
