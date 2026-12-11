#!/usr/bin/env node
/**
 * Sync Recommended browse flags.
 *
 * - Countries / England / EU: FlagCDN
 * - North America / Asia continents: regional org flags (OAS, ASEAN)
 * - Oceania continent: local override (PIF Commons art unavailable)
 * - States, provinces, cantons, cities, wards, boroughs: Wikidata P41/P94
 * - Osaka ward flowers from city.osaka.lg.jp 区の花一覧
 * - Hand masters in scripts/flags/flag-overrides/ (e.g. Kansai, Dublin councils)
 * - Generated metro-child pack PNGs are staged in a temp dir during sync
 * - Skip entities with no distinct image (never inherit a parent flag)
 *
 * Usage: node scripts/flags/sync.mjs
 */
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { ensureAllLocalInitialOverridePngs, PACK_FLAG_OVERRIDES } from "./local-initial-packs.mjs";
import { regionFlagDestPath, regionFlagPublicSrc } from "./packPaths.mjs";
import {
  COMMONS_FLAGS,
  FLAGCDN,
  LOCAL_OVERRIDE_CATALOG,
  OSAKA_WARD_FLOWERS,
  OSAKA_WARD_FLOWERS_BASE,
  REGION_ORG,
  WIKIDATA,
} from "./packs/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const outDir = path.join(root, "public", "region-flags");
const handOverrideDir = path.join(__dirname, "flag-overrides");
const outTs = path.join(root, "src", "domain", "regions", "bundledPresetFlagAssets.generated.ts");

const UA = "JetlagFlagSync/1.0 (https://github.com/gelbh/jetlag; flag sync)";

async function sparql(query, attempt = 1) {
  const url = `https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: "json" })}`;
  const res = await fetch(url, {
    headers: { Accept: "application/sparql-results+json", "User-Agent": UA },
  });
  const text = await res.text();
  if (!res.ok) {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
      return sparql(query, attempt + 1);
    }
    throw new Error(`SPARQL ${res.status}: ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
      return sparql(query, attempt + 1);
    }
    throw new Error(`SPARQL non-JSON: ${text.slice(0, 200)}`);
  }
}

async function fetchWikidataImages(qids) {
  const values = qids.map((qid) => `wd:${qid}`).join(" ");
  const query = `
SELECT ?item ?flag ?arms WHERE {
  VALUES ?item { ${values} }
  OPTIONAL { ?item wdt:P41 ?flag. }
  OPTIONAL { ?item wdt:P94 ?arms. }
}`;
  const data = await sparql(query);
  const byQid = new Map();
  for (const row of data.results.bindings) {
    const qid = row.item.value.split("/").pop();
    byQid.set(qid, {
      flag: row.flag?.value ?? null,
      arms: row.arms?.value ?? null,
    });
  }
  return byQid;
}

function commonsThumbUrl(specialFilePathUrl, width = 128) {
  const url = new URL(specialFilePathUrl.replace("http://", "https://"));
  url.searchParams.set("width", String(width));
  return url.toString();
}

/** Stable image identity so Lucerne canton + city sharing one Commons file dedupe. */
function commonsIdentity(specialFilePathUrl) {
  try {
    const url = new URL(specialFilePathUrl.replace("http://", "https://"));
    const raw = decodeURIComponent(url.pathname.split("/").pop() || "");
    return `commons:${raw.toLowerCase()}`;
  } catch {
    return specialFilePathUrl;
  }
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    throw new Error(`download ${res.status} ${url}`);
  }
  await pipeline(res.body, createWriteStream(dest));
}

/** Re-encode to a stable RGBA PNG; optionally punch near-white to transparent. */
async function finalizePng(srcPath, destPath, presentation) {
  const { data, info } = await sharp(srcPath)
    .resize({
      width: 128,
      height: 128,
      fit: presentation === "cutout" ? "inside" : "inside",
      withoutEnlargement: false,
      background:
        presentation === "flag"
          ? { r: 255, g: 255, b: 255, alpha: 1 }
          : { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (presentation === "cutout") {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Punch paper/white matte; keep pale flower petals that aren't near-white.
      if (r >= 242 && g >= 242 && b >= 242) {
        data[i + 3] = 0;
      }
    }
  }

  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toFile(destPath);
}

async function writeAsset(assets, segmentId, { alt, source, identity, presentation }) {
  assets[segmentId] = {
    src: regionFlagPublicSrc(segmentId),
    alt,
    source,
    identity,
    presentation,
  };
}

async function applyLocalOverrideEntries(assets, entries, srcRoot) {
  for (const [segmentId, { file, alt, identity, presentation }] of Object.entries(entries)) {
    const srcPath = path.join(srcRoot, file);
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    process.stdout.write(`Local ${segmentId} ← ${file}… `);
    try {
      await finalizePng(srcPath, dest, presentation);
      await writeAsset(assets, segmentId, {
        alt,
        source: `local:${file}`,
        identity,
        presentation,
      });
      console.log("ok");
    } catch (error) {
      console.log(`fail (${error.message}) — skip`);
    }
  }
}

async function main() {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  /** @type {Record<string, { src: string; alt: string; source: string; identity: string; presentation: "flag" | "cutout" }>} */
  const assets = {};

  for (const [segmentId, { code, alt }] of Object.entries(FLAGCDN)) {
    const file = `${segmentId}.png`;
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(outDir, `${segmentId}.src.bin`);
    const url = `https://flagcdn.com/w80/${code}.png`;
    process.stdout.write(`FlagCDN ${segmentId} ← ${code}… `);
    await download(url, tmp);
    await finalizePng(tmp, dest, "flag");
    await rm(tmp, { force: true });
    await writeAsset(assets, segmentId, {
      alt,
      source: `flagcdn:${code}`,
      identity: `flagcdn:${code}`,
      presentation: "flag",
    });
    console.log("ok");
  }

  const orgQids = Object.values(REGION_ORG).map((entry) => entry.qid);
  const settlementQids = Object.values(WIKIDATA).map((entry) => entry.qid);
  const images = await fetchWikidataImages([...orgQids, ...settlementQids]);

  for (const [segmentId, { qid, alt, commonsFile }] of Object.entries(REGION_ORG)) {
    const hit = images.get(qid);
    const imageUrl =
      hit?.flag ||
      hit?.arms ||
      `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(commonsFile)}`;
    const prop = hit?.flag ? "P41" : hit?.arms ? "P94" : "commons";
    const presentation = prop === "P94" ? "cutout" : "flag";
    const file = `${segmentId}.png`;
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(outDir, `${segmentId}.src.bin`);
    const url = commonsThumbUrl(imageUrl, 256);
    process.stdout.write(`RegionOrg ${segmentId} ← ${prop}… `);
    try {
      await download(url, tmp);
      await finalizePng(tmp, dest, presentation);
      await rm(tmp, { force: true });
      await writeAsset(assets, segmentId, {
        alt,
        source: `wikidata:${qid}:${prop}`,
        identity: commonsIdentity(imageUrl),
        presentation,
      });
      console.log("ok");
    } catch (error) {
      await rm(tmp, { force: true });
      console.log(`fail (${error.message}) — skip`);
    }
  }

  for (const [segmentId, { qid, alt }] of Object.entries(WIKIDATA)) {
    const hit = images.get(qid);
    const imageUrl = hit?.flag || hit?.arms || null;
    if (!imageUrl) {
      console.log(`Wikidata ${segmentId} (${qid}): no P41/P94 — skip`);
      continue;
    }
    const prop = hit.flag ? "P41" : "P94";
    const presentation = prop === "P94" ? "cutout" : "flag";
    const file = `${segmentId}.png`;
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(outDir, `${segmentId}.src.bin`);
    const url = commonsThumbUrl(imageUrl, 256);
    process.stdout.write(`Wikidata ${segmentId} ← ${prop}… `);
    try {
      await download(url, tmp);
      await finalizePng(tmp, dest, presentation);
      await rm(tmp, { force: true });
      await writeAsset(assets, segmentId, {
        alt,
        source: `wikidata:${qid}:${prop}`,
        identity: commonsIdentity(imageUrl),
        presentation,
      });
      console.log("ok");
    } catch (error) {
      await rm(tmp, { force: true });
      console.log(`fail (${error.message}) — skip`);
    }
  }

  for (const [segmentId, { commonsFile, alt }] of Object.entries(COMMONS_FLAGS)) {
    const imageUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(commonsFile)}`;
    const file = `${segmentId}.png`;
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(outDir, `${segmentId}.src.bin`);
    const url = commonsThumbUrl(imageUrl, 256);
    process.stdout.write(`Commons ${segmentId} ← ${commonsFile}… `);
    try {
      await download(url, tmp);
      await finalizePng(tmp, dest, "flag");
      await rm(tmp, { force: true });
      await writeAsset(assets, segmentId, {
        alt,
        source: `commons:${commonsFile}`,
        identity: commonsIdentity(imageUrl),
        presentation: "flag",
      });
      console.log("ok");
    } catch (error) {
      await rm(tmp, { force: true });
      console.log(`fail (${error.message}) — skip`);
    }
  }

  for (const [segmentId, { jpg, alt }] of Object.entries(OSAKA_WARD_FLOWERS)) {
    const url = `${OSAKA_WARD_FLOWERS_BASE}/${jpg}`;
    const file = `${segmentId}.png`;
    const dest = regionFlagDestPath(outDir, segmentId);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(outDir, `${segmentId}.src.jpg`);
    process.stdout.write(`OsakaFlower ${segmentId} ← ${jpg}… `);
    try {
      await download(url, tmp);
      await finalizePng(tmp, dest, "cutout");
      await rm(tmp, { force: true });
      await writeAsset(assets, segmentId, {
        alt,
        source: `osaka-ward-flower:${jpg}`,
        identity: `osaka-ward-flower:${jpg}`,
        presentation: "cutout",
      });
      console.log("ok");
    } catch (error) {
      await rm(tmp, { force: true });
      console.log(`fail (${error.message}) — skip`);
    }
  }

  await applyLocalOverrideEntries(assets, LOCAL_OVERRIDE_CATALOG, handOverrideDir);

  const staging = await mkdtemp(path.join(os.tmpdir(), "jetlag-flag-overrides-"));
  try {
    await ensureAllLocalInitialOverridePngs(staging);
    await applyLocalOverrideEntries(assets, PACK_FLAG_OVERRIDES, staging);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }

  const ts = `/* Generated by scripts/flags/sync.mjs — do not edit by hand. */
export const BUNDLED_PRESET_FLAG_ASSETS = ${JSON.stringify(assets, null, 2)} as const;

export type BundledPresetFlagSegmentId = keyof typeof BUNDLED_PRESET_FLAG_ASSETS;
`;

  await writeFile(outTs, ts, "utf8");
  console.log(`\nWrote ${Object.keys(assets).length} assets → ${outTs}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
