import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../map/annotations";
import type { LatLngTuple } from "../gameArea/geometryCore";

const sampleFeature = {
  type: "Feature" as const,
  properties: {},
  geometry: {
    type: "Polygon" as const,
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ],
  },
};

const unionDisksNearRegion = vi.fn(
  async (_input: unknown): Promise<typeof sampleFeature | null> => sampleFeature,
);
const { expose, exposedApi } = vi.hoisted(() => {
  const exposedApi: {
    current: {
      unionDisksNearRegion: (input: unknown) => Promise<{ geometry: { type: string } } | null>;
    } | null;
  } = { current: null };
  return {
    exposedApi,
    expose: vi.fn((api: NonNullable<(typeof exposedApi)["current"]>) => {
      exposedApi.current = api;
    }),
  };
});

vi.mock("comlink", () => ({
  expose,
  wrap: vi.fn(() => ({
    unionDisksNearRegion,
  })),
}));

import * as workerClient from "./measuringDiskUnionWorkerClient";

const places: LatLngTuple[] = [
  [53.35, -6.26],
  [53.34, -6.25],
];

const gameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-6.4, 53.3],
      [-6.2, 53.3],
      [-6.2, 53.4],
      [-6.4, 53.3],
    ],
  ],
};

describe("measuringDiskUnionWorkerClient", () => {
  let terminateSpy: ReturnType<typeof vi.fn>;
  let constructed: number;
  let lastUrl: string | URL | undefined;
  let lastOptions: WorkerOptions | undefined;
  let onErrorHandler: (() => void) | null = null;
  let onMessageErrorHandler: (() => void) | null = null;

  beforeEach(() => {
    terminateSpy = vi.fn();
    constructed = 0;
    lastUrl = undefined;
    lastOptions = undefined;
    onErrorHandler = null;
    onMessageErrorHandler = null;
    unionDisksNearRegion.mockReset();
    unionDisksNearRegion.mockResolvedValue(sampleFeature);

    class MockWorker {
      terminate = terminateSpy;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;

      constructor(url: string | URL, options?: WorkerOptions) {
        constructed += 1;
        lastUrl = url;
        lastOptions = options;
        queueMicrotask(() => {
          onErrorHandler = this.onerror;
          onMessageErrorHandler = this.onmessageerror;
        });
      }
    }

    vi.stubGlobal("Worker", MockWorker);
    workerClient.resetMeasuringDiskUnionWorkerForTests();
    vi.clearAllMocks();
    unionDisksNearRegion.mockResolvedValue(sampleFeature);
  });

  it("sends places, radius, and game area to the worker", async () => {
    const result = await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(result?.geometry.type).toBe("Polygon");
    expect(unionDisksNearRegion).toHaveBeenCalledWith({
      places,
      distanceMeters: 800,
      gameArea,
    });
    expect(constructed).toBe(1);
    expect(String(lastUrl)).toContain("measuringDiskUnion.worker.ts");
    expect(lastOptions).toEqual({ type: "module" });
  });

  it("reuses one module worker across successful unions", async () => {
    await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(constructed).toBe(1);
    expect(unionDisksNearRegion).toHaveBeenCalledTimes(2);
  });

  it("returns null and warns when the worker fails, then clears it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    unionDisksNearRegion.mockRejectedValueOnce(new Error("worker boom"));

    const result = await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("measuring disk union worker failed"),
      expect.objectContaining({ message: "worker boom" }),
    );
    expect(terminateSpy).toHaveBeenCalledTimes(1);

    const again = await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(again?.geometry.type).toBe("Polygon");
    expect(constructed).toBe(2);
    expect(unionDisksNearRegion).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("does not dispose a replacement worker when a sibling catch runs late", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let rejectA: ((error: Error) => void) | undefined;
    let calls = 0;
    unionDisksNearRegion.mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return new Promise<typeof sampleFeature | null>((_, reject) => {
          rejectA = reject;
        });
      }
      if (calls === 2) {
        return new Promise<typeof sampleFeature | null>(() => {});
      }
      return Promise.resolve(sampleFeature);
    });

    const pendingA = workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    const pendingB = workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    let pendingC: ReturnType<typeof workerClient.unionMeasuringDisksNearRegion> | undefined;
    // Warn runs in A's catch before dispose queues B, so C starts first.
    warn.mockImplementation(() => {
      if (pendingC) {
        return;
      }
      queueMicrotask(() => {
        pendingC = workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
      });
    });

    rejectA?.(new Error("A failed"));

    await expect(pendingA).resolves.toBeNull();
    await expect(pendingB).resolves.toBeNull();
    expect(pendingC).toEqual(expect.any(Promise));
    await expect(pendingC).resolves.toEqual(
      expect.objectContaining({
        geometry: expect.objectContaining({ type: "Polygon" }),
      }),
    );

    const again = await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(again?.geometry.type).toBe("Polygon");
    expect(constructed).toBe(2);
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("returns null and warns when the worker errors mid-request", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    unionDisksNearRegion.mockImplementation(() => new Promise(() => {}));

    const pending = workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    await vi.waitFor(() => {
      expect(onErrorHandler).toEqual(expect.any(Function));
    });

    onErrorHandler?.();

    await expect(pending).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("measuring disk union worker failed"),
      expect.any(Error),
    );
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("disposes the worker when onerror fires", async () => {
    await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    await vi.waitFor(() => {
      expect(onErrorHandler).toEqual(expect.any(Function));
    });

    onErrorHandler?.();

    expect(terminateSpy).toHaveBeenCalledTimes(1);
  });

  it("unions places inside the worker module", async () => {
    await import("./measuringDiskUnion.worker");
    const unionInWorker = exposedApi.current?.unionDisksNearRegion;
    expect(unionInWorker).toEqual(expect.any(Function));

    const feature = await unionInWorker?.({
      places,
      distanceMeters: 800,
      gameArea,
    });

    expect(feature?.geometry.type === "Polygon" || feature?.geometry.type === "MultiPolygon").toBe(
      true,
    );
  });

  it("returns null and warns when the worker cannot be constructed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("Worker is not defined");
        }
      },
    );
    workerClient.resetMeasuringDiskUnionWorkerForTests();

    const result = await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);

    expect(result).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("measuring disk union worker failed"),
      expect.objectContaining({ message: "Worker is not defined" }),
    );
    warn.mockRestore();
  });

  it("disposes the worker when onmessageerror fires", async () => {
    await workerClient.unionMeasuringDisksNearRegion(places, 800, gameArea);
    await vi.waitFor(() => {
      expect(onMessageErrorHandler).toEqual(expect.any(Function));
    });

    onMessageErrorHandler?.();

    expect(terminateSpy).toHaveBeenCalledTimes(1);
  });
});
