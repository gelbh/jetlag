import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { LatLngTuple } from "../../geometry/gameArea/geometry";
import { getBoundaryPreviewStyle } from "../../map/annotations/mapBoundaryOverlayStyle";
import type { MapDraftOverlay } from "../../map/annotations/mapDraftOverlay";
import type { MapStyle, StreetBasemap } from "../../map/mapBasemaps";

export interface PendingQuestionOverlayResult {
  questionId: string;
  overlays: MapDraftOverlay[];
  badgeAnchor: LatLngTuple | null;
}

export type OverlayBuildResult = {
  overlays: MapDraftOverlay[];
  badgeAnchor: LatLngTuple | null;
};

export function pushBoundaryOverlay(
  overlays: MapDraftOverlay[],
  id: string,
  feature: Feature<Polygon | MultiPolygon> | null,
  mapStyle: MapStyle,
  streetBasemap: StreetBasemap = "light",
): void {
  if (!feature) {
    return;
  }

  overlays.push({
    kind: "polygon",
    id,
    feature,
    layer: "boundary",
    style: getBoundaryPreviewStyle(mapStyle, streetBasemap),
  });
}
