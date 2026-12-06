import type { MatchingFeature } from "@/domain/geo/types";
import type { LatLngTuple } from "@/domain/geometry/kernel/types";
import type { TransitStationFilter } from "@/domain/map/transit";
import type { LoadPriority } from "@/domain/progress/progressTree";
import type { RegionPackId } from "@/domain/regions/regionPack";
import type {
  CustomMatchingAreasByLevel,
  SessionCustomCategory,
} from "@/domain/session/catalog/sessionCustomContent";
import type { PackThenOverpassProgress } from "../overpass/overpassLoad";

export interface MatchingFetchOptions extends PackThenOverpassProgress {
  customMatchingAreas?: CustomMatchingAreasByLevel;
  customCategories?: readonly SessionCustomCategory[];
  regionPackId?: RegionPackId;
  /** Pack subregion (e.g. Australia `stateId`) for bandwidth-scoped POI slices. */
  subregionId?: string;
  transitMetroId?: string | null;
  transitStationFilter?: TransitStationFilter | null;
  /** Map pins tagged with this point category; appended after Overpass / pack features. */
  poiPins?: readonly { id: string; name: string; point: LatLngTuple }[];
  onEnrich?: (features: MatchingFeature[]) => void;
  /** Pool lane when no task drives the point-resolver Overpass load. */
  priority?: LoadPriority;
  /** Cancels point-resolver Overpass when no createEnrichTask / task owns the load. */
  signal?: AbortSignal;
}

export type OverpassElement = {
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
};
