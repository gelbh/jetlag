import {
  parseGeometryJson,
  pointFromGeometryFeature,
} from "../../geometry/gameArea/geometryParsing";
import {
  buildMeasuringBoundaryPreview,
  type MeasuringRegionInput,
} from "../../geometry/measuring/measuringRegions";
import type { GameArea } from "../../map/annotations";
import { MAP_ANNOTATION_COLORS } from "../../map/annotations/mapAnnotationColors";
import type { MapDraftOverlay } from "../../map/annotations/mapDraftOverlay";
import type { MapStyle, StreetBasemap } from "../../map/mapBasemaps";
import type { PendingQuestionRecord } from "../../session/activity/sessionChat";
import { measuringPlacesFromMetadata } from "../measuringPlacesFromMetadata";
import { type OverlayBuildResult, pushBoundaryOverlay } from "./shared";

export async function buildMeasuringOverlays(
  question: PendingQuestionRecord,
  gameArea: GameArea,
  prefix: string,
  mapStyle: MapStyle,
  streetBasemap: StreetBasemap = "light",
): Promise<OverlayBuildResult> {
  const metadata = question.placement.metadata;
  const regionInputJson = metadata.measuringRegionInputJson;
  const geometry = parseGeometryJson(question.placement.geometryJson);
  const anchor = geometry ? pointFromGeometryFeature(geometry) : null;
  const overlays: MapDraftOverlay[] = [];

  if (anchor) {
    overlays.push({
      kind: "marker",
      id: `${prefix}-seeker`,
      point: anchor,
      style: { fillColor: MAP_ANNOTATION_COLORS.pin },
    });
  }

  if (typeof regionInputJson === "string") {
    try {
      const regionInput = JSON.parse(regionInputJson) as Omit<
        MeasuringRegionInput,
        "measuringAnswer" | "gameArea"
      > & { gameArea?: GameArea };
      pushBoundaryOverlay(
        overlays,
        `${prefix}-boundary`,
        await buildMeasuringBoundaryPreview({
          ...regionInput,
          measuringPlaces: measuringPlacesFromMetadata(metadata, regionInput.measuringPlaces),
          gameArea,
        }),
        mapStyle,
        streetBasemap,
      );
    } catch {}
  }

  const targetPoint = metadata.measuringCoastPoint as { lat: number; lng: number } | undefined;
  if (targetPoint) {
    overlays.push({
      kind: "marker",
      id: `${prefix}-target`,
      point: [targetPoint.lat, targetPoint.lng],
      style: { fillColor: MAP_ANNOTATION_COLORS.measuring },
    });
  }

  return { overlays, badgeAnchor: anchor };
}
