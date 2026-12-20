import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import type { GameArea } from "../../map/annotations";

const runGeometryPerf = process.env.GEOMETRY_PERF === "1";

const wasmJsPath = resolve(
  import.meta.dirname,
  "../../../../crates/jetlag-geometry-kernel/pkg/jetlag_geometry_kernel.js",
);
const wasmPkgReady = existsSync(wasmJsPath);

const cityScaleGameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-0.3, 51.3],
      [0.1, 51.3],
      [0.1, 51.6],
      [-0.3, 51.6],
      [-0.3, 51.3],
    ],
  ],
};

const workerSource = `
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const parent = parentPort;
if (!parent) {
  throw new Error("missing parentPort");
}

const wasmUrl = pathToFileURL(workerData.wasmJsPath).href;
let wasmPromise;

function loadWasm() {
  if (!wasmPromise) {
    wasmPromise = import(wasmUrl);
  }
  return wasmPromise;
}

parent.on("message", async (message) => {
  try {
    const wasm = await loadWasm();
    if (typeof wasm.union_disks_arc_json !== "function") {
      throw new Error("union_disks_arc_json export missing");
    }
    if (message.type === "init") {
      parent.postMessage({ id: message.id, ok: true });
      return;
    }
    const result = wasm.union_disks_arc_json(message.disksJson);
    if (typeof result !== "string" || result.length === 0) {
      throw new Error("union_disks_arc_json returned no feature");
    }
    const geometryType = JSON.parse(result)?.geometry?.type;
    if (geometryType !== "Polygon" && geometryType !== "MultiPolygon") {
      throw new Error("union_disks_arc_json returned " + String(geometryType));
    }
    parent.postMessage({
      id: message.id,
      ok: true,
      geometryType,
      bytes: result.length,
    });
  } catch (error) {
    parent.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.stack ?? error.message : String(error),
    });
  }
});
`;

type LatLngTuple = [number, number];

type WorkerRequest = { type: "init" } | { type: "union"; disksJson: string };

type WorkerReply = {
  id: number;
  ok: boolean;
  error?: string;
  geometryType?: string;
  bytes?: number;
};

let nextRequestId = 0;

function placesGrid(count: number): LatLngTuple[] {
  const cols = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    return [51.4 + row * 0.0004, -0.2 + col * 0.0004];
  });
}

function packPlaces(places: readonly LatLngTuple[]): Float64Array {
  const packed = new Float64Array(places.length * 2);
  for (let index = 0; index < places.length; index += 1) {
    const place = places[index]!;
    packed[index * 2] = place[0];
    packed[index * 2 + 1] = place[1];
  }
  return packed;
}

function disksJson(places: readonly LatLngTuple[]): string {
  return JSON.stringify(places.map((center) => ({ center, radiusMeters: 150 })));
}

function measureMedianMs(run: () => void, iterations = 9): number {
  run();
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  samples.sort((left, right) => left - right);
  return samples[Math.floor(samples.length / 2)]!;
}

async function measureMedianMsAsync(run: () => Promise<void>, iterations = 5): Promise<number> {
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now();
    await run();
    samples.push(performance.now() - start);
  }
  samples.sort((left, right) => left - right);
  return samples[Math.floor(samples.length / 2)]!;
}

function expectFiniteDuration(milliseconds: number): void {
  expect(Number.isFinite(milliseconds)).toBe(true);
  expect(milliseconds).toBeGreaterThanOrEqual(0);
}

function createWorker(): Worker {
  return new Worker(workerSource, {
    eval: true,
    execArgv: [],
    workerData: { wasmJsPath },
  });
}

function callWorker(worker: Worker, request: WorkerRequest): Promise<WorkerReply> {
  const id = nextRequestId;
  nextRequestId += 1;
  return new Promise((resolve, reject) => {
    const onMessage = (message: WorkerReply) => {
      if (message.id !== id) {
        return;
      }
      cleanup();
      if (!message.ok) {
        reject(new Error(message.error ?? "measuring perf worker failed"));
        return;
      }
      resolve(message);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onExit = (code: number) => {
      cleanup();
      reject(new Error(`measuring perf worker exited ${code}`));
    };
    const cleanup = () => {
      worker.off("message", onMessage);
      worker.off("error", onError);
      worker.off("exit", onExit);
    };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.on("exit", onExit);
    worker.postMessage({ ...request, id });
  });
}

async function terminateWorkers(workers: readonly Worker[]): Promise<void> {
  await Promise.all(workers.map((worker) => worker.terminate()));
}

async function runDiskUnion(worker: Worker, payload: string): Promise<void> {
  const reply = await callWorker(worker, { type: "union", disksJson: payload });
  expect(reply.geometryType === "Polygon" || reply.geometryType === "MultiPolygon").toBe(true);
  expect(reply.bytes ?? 0).toBeGreaterThan(0);
}

function requireWasmPkg(): void {
  if (!wasmPkgReady) {
    throw new Error(
      "GEOMETRY_PERF=1 requires crates/jetlag-geometry-kernel/pkg (run npm run wasm:build)",
    );
  }
}

function benchCloneVsPack(count: number): void {
  const places = placesGrid(count);
  expect(places).toHaveLength(count);
  let packed = packPlaces(places);
  let clonedCount = 0;
  const cloneMedianMs = measureMedianMs(() => {
    const cloned = structuredClone({
      places,
      distanceMeters: 150,
      gameArea: cityScaleGameArea,
    });
    clonedCount = cloned.places.length;
  });
  expect(clonedCount).toBe(count);
  const packMedianMs = measureMedianMs(() => {
    packed = packPlaces(places);
  });
  expect(packed.length).toBe(count * 2);
  expect(packed[0]).toBe(places[0]![0]);
  expect(packed[1]).toBe(places[0]![1]);
  expect(packed[packed.length - 2]).toBe(places[count - 1]![0]);
  expect(packed[packed.length - 1]).toBe(places[count - 1]![1]);
  expectFiniteDuration(cloneMedianMs);
  expectFiniteDuration(packMedianMs);
  const ratio = packMedianMs === 0 ? Number.POSITIVE_INFINITY : cloneMedianMs / packMedianMs;
  console.info(
    `GEOMETRY_PERF clone-vs-pack N=${count} clone median ${cloneMedianMs.toFixed(1)}ms pack median ${packMedianMs.toFixed(1)}ms ratio ${ratio.toFixed(2)}`,
  );
}

describe("measuring worker protocol perf", () => {
  it("skips unless GEOMETRY_PERF=1", () => {
    expect(runGeometryPerf || true).toBe(true);
  });

  it("structuredClone vs Float64Array pack at N=5000 and N=10000", () => {
    if (!runGeometryPerf) {
      return;
    }
    benchCloneVsPack(5000);
    benchCloneVsPack(10000);
  });

  it("1-worker vs 2-worker cold boot and WASM init", async () => {
    if (!runGeometryPerf) {
      return;
    }
    requireWasmPkg();
    const oneMedianMs = medianOf(await collectColdBootSamples(1));
    const twoMedianMs = medianOf(await collectColdBootSamples(2));
    expectFiniteDuration(oneMedianMs);
    expectFiniteDuration(twoMedianMs);
    console.info(
      `GEOMETRY_PERF worker-cold-boot 1-worker median ${oneMedianMs.toFixed(1)}ms 2-worker median ${twoMedianMs.toFixed(1)}ms delta ${(twoMedianMs - oneMedianMs).toFixed(1)}ms`,
    );
  }, 180_000);

  it("1-worker sequential vs 2-worker concurrent disk union", async () => {
    if (!runGeometryPerf) {
      return;
    }
    requireWasmPkg();
    const payload = disksJson(placesGrid(5000));
    const workers = [createWorker(), createWorker()];
    try {
      await Promise.all(workers.map((worker) => callWorker(worker, { type: "init" })));
      await runDiskUnion(workers[0]!, payload);
      await runDiskUnion(workers[1]!, payload);
      const sequentialMedianMs = await measureMedianMsAsync(async () => {
        await runDiskUnion(workers[0]!, payload);
        await runDiskUnion(workers[0]!, payload);
      });
      const concurrentMedianMs = await measureMedianMsAsync(async () => {
        await Promise.all([runDiskUnion(workers[0]!, payload), runDiskUnion(workers[1]!, payload)]);
      });
      expectFiniteDuration(sequentialMedianMs);
      expectFiniteDuration(concurrentMedianMs);
      console.info(
        `GEOMETRY_PERF worker-overlap 1-worker sequential median ${sequentialMedianMs.toFixed(1)}ms 2-worker concurrent median ${concurrentMedianMs.toFixed(1)}ms delta ${(concurrentMedianMs - sequentialMedianMs).toFixed(1)}ms`,
      );
    } finally {
      await terminateWorkers(workers);
    }
  }, 180_000);
});

function medianOf(samples: number[]): number {
  const ordered = [...samples].sort((left, right) => left - right);
  return ordered[Math.floor(ordered.length / 2)]!;
}

async function collectColdBootSamples(count: number, iterations = 5): Promise<number[]> {
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const workers: Worker[] = [];
    try {
      const start = performance.now();
      await Promise.all(
        Array.from({ length: count }, async () => {
          const worker = createWorker();
          workers.push(worker);
          await callWorker(worker, { type: "init" });
        }),
      );
      samples.push(performance.now() - start);
    } finally {
      await terminateWorkers(workers);
    }
  }
  return samples;
}
