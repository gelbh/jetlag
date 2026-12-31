export interface RegionPackLabelOverride {
  label: string;
  promptNoun: string;
  ruleSummary?: string;
}

export type RegionPackId =
  | "amsterdam"
  | "dublin"
  | "nyc"
  | "london"
  | "tokyo"
  | "osaka"
  | "zurich"
  | "lucerne"
  | "switzerland"
  | "portland-maine"
  | "prince-rupert"
  | "southampton"
  | "australia"
  | "sydney"
  | "brussels"
  | "brisbane"
  | "berlin"
  | "singapore"
  | "utrecht"
  | "wroclaw"
  | "ile-de-france"
  | "leipzig";

export const REGION_PACK_IDS: readonly RegionPackId[] = [
  "amsterdam",
  "dublin",
  "nyc",
  "london",
  "tokyo",
  "osaka",
  "zurich",
  "lucerne",
  "switzerland",
  "portland-maine",
  "prince-rupert",
  "southampton",
  "australia",
  "sydney",
  "brussels",
  "brisbane",
  "berlin",
  "singapore",
  "utrecht",
  "wroclaw",
  "ile-de-france",
  "leipzig",
] as const;

/** Bump when bundled boundary or POI assets change to bust in-memory and Firestore session caches. */
export const BUNDLED_REGION_PACK_GEO_REVISION = 26;

/** @deprecated Use subregionId on presets. Dublin council ids remain valid subregion values. */
export type DublinCouncilFilter = "dcc" | "fingal" | "sdcc" | "dlr";

export function isRegionPackId(value: unknown): value is RegionPackId {
  return typeof value === "string" && (REGION_PACK_IDS as readonly string[]).includes(value);
}

export function isDublinCouncilFilter(value: unknown): value is DublinCouncilFilter {
  return value === "dcc" || value === "fingal" || value === "sdcc" || value === "dlr";
}

export function parseRegionPackId(value: unknown): RegionPackId | undefined {
  return isRegionPackId(value) ? value : undefined;
}

export function parseDublinCouncilFilter(value: unknown): DublinCouncilFilter | undefined {
  return isDublinCouncilFilter(value) ? value : undefined;
}

export function parseSubregionId(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) {
    return undefined;
  }
  return value;
}
