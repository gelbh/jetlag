import type { SessionRecord } from "@/domain/map/annotations";
import { resolveTransitMetroId } from "@/services/transit/transitCatalog";
import type { RegionPackId } from "./regionPack";

export interface DataCredit {
  id: string;
  text: string;
  links: readonly { label: string; href: string }[];
}

const DL_DE_BY = { label: "dl-de/by-2-0", href: "https://www.govdata.de/dl-de/by-2-0" };

const LEIPZIG_CREDIT: DataCredit = {
  id: "leipzig",
  text: "Leipzig boundaries: Stadt Leipzig, Amt für Statistik und Wahlen, 2026 (simplified)",
  links: [DL_DE_BY],
};

const GTFS_DE_CREDIT: DataCredit = {
  id: "gtfs-de",
  text: "Transit: gtfs.de, data from DELFI e.V. (clipped)",
  links: [
    { label: "gtfs.de", href: "https://gtfs.de" },
    { label: "CC BY 4.0", href: "https://creativecommons.org/licenses/by/4.0/" },
  ],
};

const PACK_CREDITS: Partial<Record<RegionPackId, readonly DataCredit[]>> = {
  leipzig: [LEIPZIG_CREDIT],
};

const METRO_CREDITS: Record<string, readonly DataCredit[]> = {
  leipzig: [GTFS_DE_CREDIT],
};

export function dataCreditsForSession(session: SessionRecord | null | undefined): DataCredit[] {
  if (!session) {
    return [];
  }
  const pack = session.regionPackId ? (PACK_CREDITS[session.regionPackId] ?? []) : [];
  const metroId = resolveTransitMetroId(session.transitMetroId, session.gameArea);
  const metro = metroId ? (METRO_CREDITS[metroId] ?? []) : [];
  return [...pack, ...metro];
}
