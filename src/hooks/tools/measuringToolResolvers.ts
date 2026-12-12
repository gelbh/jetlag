import type { Feature, Polygon as GeoPolygon, LineString, MultiPolygon } from "geojson";
import type { LatLngTuple } from "../../domain/geometry/gameArea/geometry";
import { nearestPointToCoastlines } from "../../domain/geometry/measuring/geometryMeasuring";
import type { SeaLevelEdgeCase } from "../../domain/geometry/measuring/seaLevel";
import type { GameArea } from "../../domain/map/annotations";
import {
  isMeasuringLinearLocation,
  type MeasuringLocationCategory,
  type MeasuringSubject,
  measuringFromKind,
} from "../../domain/questions";
import type { RegionPackId } from "../../domain/regions/regionPack";
import type { SessionCustomMeasureGeometry } from "../../domain/session/catalog/customMeasureGeometry";
import { isCustomMeasureGeometryId } from "../../domain/session/catalog/customMeasureGeometry";
import type { CustomMatchingAreasByLevel } from "../../domain/session/catalog/sessionCustomContent";
import type { LoadTask } from "../../services/core/progress/loadTask";
import { loadSeaLevelContext, type SeaLevelContext } from "../../services/geo/elevation/seaLevel";
import { loadCoastlineContext } from "../../services/geo/overpass/coastline";
import { loadCustomMeasureGeometryContext } from "../../services/geo/overpass/customMeasureGeometryFeatures";
import {
  loadMeasuringLinearContext,
  measuringLinearNotFoundMessage,
} from "../../services/geo/overpass/measuringLinearFeatures";
import {
  findNearestMeasuringPlace,
  MEASURING_MAP_SNAP_RADIUS_METERS,
  measuringPlaceNotFoundMessage,
} from "../../services/geo/overpass/measuringPlaces";

const SEA_LEVEL_LOWEST_MESSAGE =
  'You\'re at the lowest elevation in this play area. A "closer" answer may be impossible.';

const SEA_LEVEL_HIGHEST_NOTE =
  'You\'re at the highest elevation in this play area. A "further" answer may be impossible.';

export type MeasuringSeaLevelOk = {
  ok: true;
  seekerElevationMeters: number;
  distanceFromSeaLevelMeters: number;
  nearRegion: SeaLevelContext["nearRegion"];
  edgeCase: SeaLevelEdgeCase | null;
  note: string | null;
};

export type MeasuringSeaLevelResult = MeasuringSeaLevelOk | { ok: false; message: string };

function toMeasuringSeaLevelResult(result: SeaLevelContext): MeasuringSeaLevelOk {
  return {
    ok: true,
    seekerElevationMeters: result.seekerElevationMeters,
    distanceFromSeaLevelMeters: result.distanceFromSeaLevelMeters,
    nearRegion: result.nearRegion,
    edgeCase: result.edgeCase,
    note: result.edgeCase === "highest" ? SEA_LEVEL_HIGHEST_NOTE : null,
  };
}

function toMeasuringSeaLevelFailure(reason: "lowest" | "build_failed"): MeasuringSeaLevelResult {
  return {
    ok: false,
    message:
      reason === "lowest"
        ? SEA_LEVEL_LOWEST_MESSAGE
        : "Couldn't build a sea level region for this play area.",
  };
}

export async function fetchMeasuringSeaLevelContext(
  seekerPoint: LatLngTuple,
  gameArea: GameArea,
  options?: {
    regionPackId?: RegionPackId;
    onEnrich?: (result: MeasuringSeaLevelResult) => void;
    task?: LoadTask;
  },
): Promise<MeasuringSeaLevelResult> {
  const result = await loadSeaLevelContext(seekerPoint, gameArea, {
    task: options?.task,
    regionPackId: options?.regionPackId,
    onEnrich: options?.onEnrich
      ? (context) => {
          if ("reason" in context) {
            options.onEnrich?.(toMeasuringSeaLevelFailure(context.reason));
            return;
          }
          options.onEnrich?.(toMeasuringSeaLevelResult(context));
        }
      : undefined,
  });

  if (!result) {
    return {
      ok: false,
      message: "Couldn't read elevation at your anchor. Try a nearby point or retry.",
    };
  }

  if ("reason" in result) {
    return toMeasuringSeaLevelFailure(result.reason);
  }

  return toMeasuringSeaLevelResult(result);
}

export type MeasuringSeaLevelEdgeCase = SeaLevelEdgeCase;

export async function fetchMeasuringCoastlineContext(
  seekerPoint: LatLngTuple,
  gameArea: GameArea,
  options?: {
    regionPackId?: RegionPackId;
    onEnrich?: (result: {
      coastPoint: LatLngTuple;
      distanceMeters: number;
      segments: Feature<LineString>[];
    }) => void;
    task?: LoadTask;
    createEnrichTask?: () => LoadTask;
  },
) {
  const result = await loadCoastlineContext(seekerPoint, gameArea, {
    task: options?.task,
    createEnrichTask: options?.createEnrichTask,
    regionPackId: options?.regionPackId,
    onEnrich: options?.onEnrich
      ? (prepared) => {
          const nearest = nearestPointToCoastlines(seekerPoint, prepared.segments, prepared);
          if (!nearest) {
            return;
          }
          options.onEnrich?.({
            coastPoint: nearest.point,
            distanceMeters: nearest.distanceMeters,
            segments: prepared.segments,
          });
        }
      : undefined,
  });

  if (!result) {
    return {
      ok: false as const,
      message:
        "No coastline in this play area under the game definition. Per Jet Lag rules, this is a null answer.",
    };
  }

  return {
    ok: true as const,
    coastPoint: result.coastPoint,
    distanceMeters: result.distanceMeters,
    segments: result.segments,
  };
}

export async function fetchMeasuringLinearContext(
  seekerPoint: LatLngTuple,
  gameArea: GameArea,
  subject: MeasuringSubject,
  locationCategory: MeasuringLocationCategory,
  customMeasureGeometries: readonly SessionCustomMeasureGeometry[] = [],
  customMatchingAreas?: CustomMatchingAreasByLevel,
  regionPackId?: RegionPackId,
  task?: LoadTask,
) {
  const kind = measuringFromKind(subject, locationCategory);

  if (isCustomMeasureGeometryId(kind)) {
    const geometry = customMeasureGeometries.find((item) => item.id === kind);
    if (!geometry) {
      return {
        ok: false as const,
        message: "Custom measuring geometry is not configured for this session.",
      };
    }

    const result = await loadCustomMeasureGeometryContext(seekerPoint, gameArea, geometry);
    if (!result) {
      return {
        ok: false as const,
        message: `No ${geometry.label} intersects the play area near your anchor.`,
      };
    }

    return {
      ok: true as const,
      point: result.point,
      distanceMeters: result.distanceMeters,
      segments: result.segments,
    };
  }

  if (!isMeasuringLinearLocation(subject, locationCategory)) {
    return {
      ok: false as const,
      message: measuringLinearNotFoundMessage(kind),
    };
  }

  const result = await loadMeasuringLinearContext(
    seekerPoint,
    gameArea,
    kind,
    customMatchingAreas,
    regionPackId,
    task,
  );
  if (!result) {
    return {
      ok: false as const,
      message: measuringLinearNotFoundMessage(kind),
    };
  }

  return {
    ok: true as const,
    point: result.point,
    distanceMeters: result.distanceMeters,
    segments: result.segments,
  };
}

export async function fetchMeasuringMapTarget(
  point: LatLngTuple,
  gameArea: GameArea,
  locationCategory: MeasuringLocationCategory,
) {
  const nearest = await findNearestMeasuringPlace(point, gameArea, locationCategory, {
    maxDistanceMeters: MEASURING_MAP_SNAP_RADIUS_METERS,
  });

  if (!nearest) {
    return {
      ok: false as const,
      message: measuringPlaceNotFoundMessage(locationCategory, true),
    };
  }

  return {
    ok: true as const,
    point: nearest.point,
    name: nearest.name,
  };
}

export async function fetchNearestMeasuringPlace(
  seekerPoint: LatLngTuple,
  gameArea: GameArea,
  locationCategory: MeasuringLocationCategory,
) {
  const nearest = await findNearestMeasuringPlace(seekerPoint, gameArea, locationCategory);

  if (!nearest) {
    return {
      ok: false as const,
      message: measuringPlaceNotFoundMessage(locationCategory),
    };
  }

  return {
    ok: true as const,
    point: nearest.point,
    name: nearest.name,
    distanceMeters: nearest.distanceMeters,
  };
}

export type MeasuringCoastSegments = Feature<LineString>[];
export type MeasuringNearRegion = Feature<GeoPolygon | MultiPolygon> | null;
