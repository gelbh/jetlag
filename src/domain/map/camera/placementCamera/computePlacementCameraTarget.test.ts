import type { Feature, Polygon } from "geojson";
import { describe, expect, it } from "vitest";
import {
  buildMapDraftOverlays,
  type MapDraftOverlaySources,
} from "@/hooks/map-screen/useMapDraftOverlays";
import { DUBLIN_CITY_GAME_AREA } from "@/test/fixtures/dublinGameArea";
import { gameAreaToPolygon, safeDifference } from "../../../geometry/gameArea/geometry";
import { toMapBounds } from "../../mapBounds";
import {
  type CameraTarget,
  computePlacementCameraTarget,
  MAX_ZOOM_PIN,
  placementCameraDraftFromOverlaySources,
  resolvePlacementPhase,
} from "./index";

const dublinCenter: [number, number] = [53.35, -6.26];

const emptySources: MapDraftOverlaySources = {
  activeTool: "none",
  gameArea: DUBLIN_CITY_GAME_AREA,
  mapStyle: "standard",
  radar: { center: null, radiusMeters: 0, answer: null },
  pin: { point: null },
  tentacle: {
    center: null,
    searchRadiusMeters: 0,
    answerRadiusMeters: 0,
    pois: [],
    selectedPoiId: null,
    outOfReach: false,
    seekerResolving: false,
  },
  thermometer: {
    thermoA: null,
    thermoB: null,
    answer: null,
    targetDistanceMeters: 804,
    walkCurrentPoint: null,
    walkActive: false,
  },
  measuring: {
    seekerPoint: null,
    targetPoint: null,
    placePoints: [],
    siteRadiusMeters: null,
    boundaryPreview: null,
    eliminationPreview: null,
    seekerResolving: false,
  },
  matching: {
    seekerPoint: null,
    nearestFeaturePoint: null,
    boundaryPreview: null,
    eliminationPreview: null,
    seekerResolving: false,
  },
  zone: { vertices: [] },
  draw: { strokePoints: [] },
};

async function buildContext(sources: MapDraftOverlaySources) {
  const { overlays, eliminationFeatures } = await buildMapDraftOverlays(sources);
  const draft = placementCameraDraftFromOverlaySources(sources);
  const phase = resolvePlacementPhase(sources.activeTool, draft);

  return {
    tool: sources.activeTool,
    phase,
    draft,
    gameArea: sources.gameArea,
    overlays,
    eliminationFeatures,
    panelPeekHeightPx: 320,
    selectedPoiId: sources.tentacle.selectedPoiId,
    walkActive: sources.thermometer.walkActive,
  };
}

function boundsSpanMeters(target: CameraTarget | null): number {
  if (!target) {
    return 0;
  }

  const bounds = toMapBounds(target.bounds);
  const southWest = bounds.getSouthWest();
  const northEast = bounds.getNorthEast();
  const latSpan = (northEast.lat - southWest.lat) * 111_320;
  const lngSpan =
    (northEast.lng - southWest.lng) *
    111_320 *
    Math.cos((((northEast.lat + southWest.lat) / 2) * Math.PI) / 180);

  return Math.max(latSpan, lngSpan);
}

describe("computePlacementCameraTarget", () => {
  it("frames pin placement with max zoom and local span", async () => {
    const sources = {
      ...emptySources,
      activeTool: "pin" as const,
      pin: { point: dublinCenter },
    };
    const target = computePlacementCameraTarget(await buildContext(sources));

    expect(target).not.toBeNull();
    expect(target?.maxZoom).toBe(MAX_ZOOM_PIN);
    expect(boundsSpanMeters(target)).toBeGreaterThan(100);
    expect(boundsSpanMeters(target)).toBeLessThan(800);
  });

  it("frames radar draft circle with proportional padding", async () => {
    const sources = {
      ...emptySources,
      activeTool: "radar" as const,
      radar: {
        center: dublinCenter,
        radiusMeters: 500,
        answer: null,
      },
    };
    const target = computePlacementCameraTarget(await buildContext(sources));

    expect(target).not.toBeNull();
    const span = boundsSpanMeters(target);
    expect(span).toBeGreaterThan(900);
    expect(span).toBeLessThan(2_500);
  });

  it("frames tentacle POI pick between center and selected POI", async () => {
    const poi: [number, number] = [53.351, -6.255];
    const sources = {
      ...emptySources,
      activeTool: "tentacle" as const,
      tentacle: {
        center: dublinCenter,
        searchRadiusMeters: 400,
        answerRadiusMeters: 400,
        pois: [
          {
            id: "cafe",
            name: "Cafe",
            lat: poi[0],
            lng: poi[1],
            category: "museum" as const,
          },
        ],
        selectedPoiId: "cafe",
        outOfReach: false,
        seekerResolving: false,
      },
    };
    const target = computePlacementCameraTarget(await buildContext(sources));

    expect(target).not.toBeNull();
    const bounds = toMapBounds(target!.bounds);
    const southWest = bounds.getSouthWest();
    const northEast = bounds.getNorthEast();
    const center = {
      lat: (southWest.lat + northEast.lat) / 2,
      lng: (southWest.lng + northEast.lng) / 2,
    };
    expect(center.lat).toBeGreaterThan(Math.min(dublinCenter[0], poi[0]));
    expect(center.lat).toBeLessThan(Math.max(dublinCenter[0], poi[0]));
    expect(boundsSpanMeters(target)).toBeGreaterThan(200);
  });

  it.each(["pin", "radar", "thermometer", "tentacle"] as const)(
    "does not reframe when %s tool is idle (avoids click races)",
    async (tool) => {
      const sources = {
        ...emptySources,
        activeTool: tool,
      };
      const target = computePlacementCameraTarget(await buildContext(sources));

      expect(target).toBeNull();
    },
  );

  it("still returns null for tool none", async () => {
    expect(computePlacementCameraTarget(await buildContext(emptySources))).toBeNull();
  });

  it("frames thermometer axis between both pins", async () => {
    const sources = {
      ...emptySources,
      activeTool: "thermometer" as const,
      thermometer: {
        thermoA: [53.35, -6.27] as [number, number],
        thermoB: [53.35, -6.25] as [number, number],
        answer: null,
        targetDistanceMeters: 804,
        walkCurrentPoint: null,
        walkActive: false,
      },
    };
    const target = computePlacementCameraTarget(await buildContext(sources));

    expect(target).not.toBeNull();
    expect(boundsSpanMeters(target)).toBeGreaterThan(500);
    expect(boundsSpanMeters(target)).toBeLessThan(5_000);
  });

  it("frames matching yes onto the kept pocket with chrome top padding", async () => {
    const cell: Feature<Polygon> = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-6.265, 53.348],
            [-6.255, 53.348],
            [-6.255, 53.352],
            [-6.265, 53.352],
            [-6.265, 53.348],
          ],
        ],
      },
    };
    const elim = safeDifference(gameAreaToPolygon(DUBLIN_CITY_GAME_AREA), cell);
    expect(elim).not.toBeNull();

    const target = computePlacementCameraTarget({
      tool: "matching",
      phase: "answered",
      draft: placementCameraDraftFromOverlaySources({
        ...emptySources,
        activeTool: "matching",
        matching: {
          seekerPoint: dublinCenter,
          nearestFeaturePoint: [53.35, -6.26],
          boundaryPreview: cell,
          eliminationPreview: elim,
          seekerResolving: false,
        },
      }),
      gameArea: DUBLIN_CITY_GAME_AREA,
      overlays: [
        {
          kind: "marker",
          id: "matching-draft-seeker",
          point: dublinCenter,
        },
        {
          kind: "marker",
          id: "matching-draft-nearest",
          point: [53.35, -6.26],
        },
      ],
      eliminationFeatures: elim ? [elim] : [],
      panelPeekHeightPx: 228,
      panelTopPaddingPx: 120,
    });

    expect(target).not.toBeNull();
    expect(target?.paddingTopBiasPx).toBe(120);
    expect(target?.paddingBiasPx).toBeGreaterThan(228);
    expect(target?.forceReframe).toBe(false);
    expect(boundsSpanMeters(target)).toBeLessThan(3_000);
  });

  it("frames matching no onto the shaded cell", () => {
    const cell: Feature<Polygon> = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-6.265, 53.348],
            [-6.255, 53.348],
            [-6.255, 53.352],
            [-6.265, 53.352],
            [-6.265, 53.348],
          ],
        ],
      },
    };

    const target = computePlacementCameraTarget({
      tool: "matching",
      phase: "answered",
      draft: placementCameraDraftFromOverlaySources({
        ...emptySources,
        activeTool: "matching",
        matching: {
          seekerPoint: dublinCenter,
          nearestFeaturePoint: [53.35, -6.26],
          boundaryPreview: null,
          eliminationPreview: cell,
          seekerResolving: false,
        },
      }),
      gameArea: DUBLIN_CITY_GAME_AREA,
      overlays: [],
      eliminationFeatures: [cell],
      panelPeekHeightPx: 228,
      panelTopPaddingPx: 120,
    });

    expect(target).not.toBeNull();
    expect(target?.paddingTopBiasPx).toBe(120);
    expect(boundsSpanMeters(target)).toBeLessThan(2_500);
  });

  it("prefers draft radar center over a stale overlay marker", () => {
    const staleCenter: [number, number] = [53.34, -6.27];
    const draftCenter: [number, number] = [53.36, -6.25];
    const draft = placementCameraDraftFromOverlaySources({
      ...emptySources,
      activeTool: "radar",
      radar: { center: draftCenter, radiusMeters: 0, answer: null },
    });

    const target = computePlacementCameraTarget({
      tool: "radar",
      phase: resolvePlacementPhase("radar", draft),
      draft,
      gameArea: DUBLIN_CITY_GAME_AREA,
      overlays: [
        {
          kind: "marker",
          id: "radar-draft-center",
          point: staleCenter,
        },
      ],
      eliminationFeatures: [],
      panelPeekHeightPx: 320,
    });

    expect(target).not.toBeNull();
    const bounds = toMapBounds(target!.bounds);
    const midLat = (bounds.getSouthWest().lat + bounds.getNorthEast().lat) / 2;
    const midLng = (bounds.getSouthWest().lng + bounds.getNorthEast().lng) / 2;
    expect(midLat).toBeCloseTo(draftCenter[0], 3);
    expect(midLng).toBeCloseTo(draftCenter[1], 3);
    expect(midLat).not.toBeCloseTo(staleCenter[0], 3);
  });
});
