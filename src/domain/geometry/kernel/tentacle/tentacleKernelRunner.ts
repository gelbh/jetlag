import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { dispatchKernel } from "../dispatchKernel";
import { createLazyWasmImport } from "../lazyWasmImport";
import type { GameAreaGeometry, LatLngTuple } from "../types";
import type { TentacleSite } from "./tentacleTypes";

export type { TentacleSite };

export type TentacleEliminationParams = {
  anchor: LatLngTuple;
  radiusMeters: number;
  sites: readonly TentacleSite[];
  answeredSiteId: string;
  gameArea: GameAreaGeometry;
  voronoiCells: FeatureCollection;
};

const tentacleWasm = createLazyWasmImport(() => import("./tentacleWasm"));

export async function dispatchTentacleEliminationRegion(
  params: TentacleEliminationParams,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  const { anchor, radiusMeters, sites, answeredSiteId, gameArea, voronoiCells } = params;
  return dispatchKernel({
    entrypoint: "tentacleEliminationRegion",
    label: "buildTentacleEliminationRegion",
    runWasm: async () => {
      const wasm = await tentacleWasm.load();
      return wasm.wasmBuildTentacleEliminationRegion(
        anchor,
        radiusMeters,
        sites,
        answeredSiteId,
        gameArea,
        voronoiCells,
      );
    },
  });
}

export async function dispatchTentaclePoiAnswerEliminationRegion(
  params: TentacleEliminationParams,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  const { anchor, radiusMeters, sites, answeredSiteId, gameArea, voronoiCells } = params;
  return dispatchKernel({
    entrypoint: "tentacleEliminationRegion",
    label: "buildTentaclePoiAnswerEliminationRegion",
    runWasm: async () => {
      const wasm = await tentacleWasm.load();
      return wasm.wasmBuildTentaclePoiAnswerEliminationRegion(
        anchor,
        radiusMeters,
        sites,
        answeredSiteId,
        gameArea,
        voronoiCells,
      );
    },
  });
}

export const runTentacleEliminationRegion = dispatchTentacleEliminationRegion;

export const runTentaclePoiAnswerEliminationRegion = dispatchTentaclePoiAnswerEliminationRegion;
