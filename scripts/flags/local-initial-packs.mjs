import { AMSTERDAM_STADSDELEN } from "../geo/amsterdam-stadsdeel-table.mjs";
import { BRISBANE_WARDS } from "../geo/brisbane-ward-table.mjs";
import { LEIPZIG_STADTBEZIRKE } from "../geo/leipzig-stadtbezirk-table.mjs";
import { SINGAPORE_PLANNING_AREAS } from "../geo/singapore-planning-area-table.mjs";
import { UTRECHT_WIJKEN } from "../geo/utrecht-wijk-table.mjs";
import { WROCLAW_DZIELNICE } from "../geo/wroclaw-dzielnica-table.mjs";
import { createLocalInitialFlagPack } from "./create-local-initial-flag-pack.mjs";

function brisbaneInitials(name) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

function singaporeInitials(name) {
  const stop = new Set(["of", "and", "the"]);
  const parts = name.split(/\s+/).filter((part) => !stop.has(part.toLowerCase()));
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function wroclawInitials(name) {
  const stop = new Set(["-", "–"]);
  const parts = name.split(/\s+/).filter((part) => !stop.has(part));
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

const packs = [
  createLocalInitialFlagPack({
    rows: AMSTERDAM_STADSDELEN,
    identityPrefix: "amsterdam-stadsdeel",
    altSuffix: "Stadsdeel",
  }),
  createLocalInitialFlagPack({
    rows: BRISBANE_WARDS,
    identityPrefix: "brisbane-ward",
    altSuffix: "Ward",
    saturation: 62,
    lightness: 42,
    initials: brisbaneInitials,
  }),
  createLocalInitialFlagPack({
    rows: SINGAPORE_PLANNING_AREAS,
    identityPrefix: "singapore-planning",
    altSuffix: "Planning Area",
    initials: singaporeInitials,
  }),
  createLocalInitialFlagPack({
    rows: UTRECHT_WIJKEN,
    identityPrefix: "utrecht-wijk",
    altSuffix: "Wijk",
  }),
  createLocalInitialFlagPack({
    rows: WROCLAW_DZIELNICE,
    identityPrefix: "wroclaw-dzielnica",
    altSuffix: "Dzielnica",
    initials: wroclawInitials,
  }),
  createLocalInitialFlagPack({
    rows: LEIPZIG_STADTBEZIRKE,
    identityPrefix: "leipzig-stadtbezirk",
    altSuffix: "Stadtbezirk",
    initials: (name) => name.slice(0, 2).toUpperCase(),
  }),
];

export const PACK_FLAG_OVERRIDES = Object.assign({}, ...packs.map((pack) => pack.FLAG_OVERRIDES));

export async function ensureAllLocalInitialOverridePngs(outDir) {
  for (const pack of packs) {
    await pack.ensureOverridePngs(outDir);
  }
}
