import type { Remote } from "comlink";
import { wrap } from "comlink";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";
import {
  buildMultiPlaceNearRegionFromDisks,
  type MeasuringDiskUnionInput,
} from "./measuringDiskUnionCore";

type MeasuringDiskUnionWorkerApi = {
  unionDisksNearRegion: (
    input: MeasuringDiskUnionInput,
  ) => Promise<Feature<Polygon | MultiPolygon> | null>;
};

const WORKER_FAILURE_MESSAGE = "[geometry] measuring disk union worker failed; returning null";

type PendingReject = {
  generation: number;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let workerApi: Remote<MeasuringDiskUnionWorkerApi> | null = null;
let workerGeneration = 0;
const pendingRejects = new Set<PendingReject>();

function rejectPendingRequests(generation: number, error: Error): void {
  for (const pending of pendingRejects) {
    if (pending.generation !== generation) {
      continue;
    }
    pending.reject(error);
    pendingRejects.delete(pending);
  }
}

function disposeWorker(generation: number, error?: Error): void {
  rejectPendingRequests(generation, error ?? new Error(WORKER_FAILURE_MESSAGE));
  if (generation !== workerGeneration) {
    return;
  }
  worker?.terminate();
  worker = null;
  workerApi = null;
}

function getWorkerApi(): { api: Remote<MeasuringDiskUnionWorkerApi>; generation: number } {
  if (!workerApi) {
    const generation = workerGeneration + 1;
    const nextWorker = new Worker(new URL("./measuringDiskUnion.worker.ts", import.meta.url), {
      type: "module",
    });
    workerGeneration = generation;
    nextWorker.onerror = () => {
      disposeWorker(generation);
    };
    nextWorker.onmessageerror = () => {
      disposeWorker(generation);
    };
    worker = nextWorker;
    workerApi = wrap<MeasuringDiskUnionWorkerApi>(nextWorker);
  }

  return { api: workerApi, generation: workerGeneration };
}

export async function unionMeasuringDisksNearRegion(
  places: readonly LatLngTuple[],
  distanceMeters: number,
  gameArea: GameArea,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  if (typeof Worker === "undefined") {
    return buildMultiPlaceNearRegionFromDisks(places, distanceMeters, gameArea, true);
  }

  let generation: number | undefined;
  let releasePending: (() => void) | undefined;

  try {
    const obtained = getWorkerApi();
    generation = obtained.generation;
    const pendingFailure = new Promise<never>((_, reject) => {
      const pending = { generation: obtained.generation, reject };
      pendingRejects.add(pending);
      releasePending = () => {
        pendingRejects.delete(pending);
      };
    });

    return await Promise.race([
      obtained.api.unionDisksNearRegion({
        places: [...places],
        distanceMeters,
        gameArea,
      }),
      pendingFailure,
    ]);
  } catch (error) {
    console.warn(WORKER_FAILURE_MESSAGE, error);
    if (generation !== undefined) {
      disposeWorker(generation, error instanceof Error ? error : new Error(WORKER_FAILURE_MESSAGE));
    }
    return null;
  } finally {
    releasePending?.();
  }
}

export function resetMeasuringDiskUnionWorkerForTests(): void {
  disposeWorker(workerGeneration);
}
