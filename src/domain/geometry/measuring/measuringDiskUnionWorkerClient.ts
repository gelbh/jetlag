import type { Remote } from "comlink";
import { wrap } from "comlink";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";
import type { MeasuringDiskUnionInput } from "./measuringDiskUnionCore";

type MeasuringDiskUnionWorkerApi = {
  unionDisksNearRegion: (
    input: MeasuringDiskUnionInput,
  ) => Promise<Feature<Polygon | MultiPolygon> | null>;
};

const WORKER_FAILURE_MESSAGE = "[geometry] measuring disk union worker failed; returning null";

let worker: Worker | null = null;
let workerApi: Remote<MeasuringDiskUnionWorkerApi> | null = null;
const pendingRejects = new Set<(error: Error) => void>();

function rejectPendingRequests(error: Error): void {
  for (const reject of pendingRejects) {
    reject(error);
  }
  pendingRejects.clear();
}

function disposeWorker(error?: Error): void {
  rejectPendingRequests(error ?? new Error(WORKER_FAILURE_MESSAGE));
  worker?.terminate();
  worker = null;
  workerApi = null;
}

function getWorkerApi(): Remote<MeasuringDiskUnionWorkerApi> {
  if (!workerApi) {
    worker = new Worker(new URL("./measuringDiskUnion.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onerror = () => {
      disposeWorker();
    };
    worker.onmessageerror = () => {
      disposeWorker();
    };
    workerApi = wrap<MeasuringDiskUnionWorkerApi>(worker);
  }

  return workerApi;
}

export async function unionMeasuringDisksNearRegion(
  places: readonly LatLngTuple[],
  distanceMeters: number,
  gameArea: GameArea,
): Promise<Feature<Polygon | MultiPolygon> | null> {
  let releasePending: (() => void) | undefined;

  try {
    const api = getWorkerApi();
    const pendingFailure = new Promise<never>((_, reject) => {
      const rejectPending = (error: Error) => {
        reject(error);
      };
      pendingRejects.add(rejectPending);
      releasePending = () => {
        pendingRejects.delete(rejectPending);
      };
    });

    return await Promise.race([
      api.unionDisksNearRegion({
        places: [...places],
        distanceMeters,
        gameArea,
      }),
      pendingFailure,
    ]);
  } catch (error) {
    console.warn(WORKER_FAILURE_MESSAGE, error);
    disposeWorker(error instanceof Error ? error : new Error(WORKER_FAILURE_MESSAGE));
    return null;
  } finally {
    releasePending?.();
  }
}

export function resetMeasuringDiskUnionWorkerForTests(): void {
  disposeWorker();
}
