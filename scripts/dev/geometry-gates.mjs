#!/usr/bin/env node
/**
 * Geometry WASM parity + perf gates.
 * Invoked by `just geometry-gates` (or `node scripts/dev/geometry-gates.mjs`).
 */
import { run } from "../lib/run-command.mjs";

const parityTests = [
  "src/domain/geometry/kernel/geodesic/geodesicWasmParity.test.ts",
  "src/domain/geometry/kernel/dispatchKernel.test.ts",
  "src/domain/geometry/kernel/extrasWasmDispatch.test.ts",
  "src/domain/geometry/kernel/mask/maskWasmParity.test.ts",
  "src/domain/geometry/kernel/halfPlane/halfPlaneWasmParity.test.ts",
  "src/domain/geometry/kernel/nearRegion/nearRegionWasmParity.test.ts",
  "src/domain/geometry/kernel/tentacle/tentacleWasmParity.test.ts",
  "src/domain/geometry/kernel/voronoi/voronoiWasmParity.test.ts",
  "src/domain/geometry/kernel/voronoi/spatialVoronoiOutcomeParity.test.ts",
  "src/domain/geometry/kernel/union/unionWasmParity.test.ts",
];

run("npm", ["run", "wasm:build"]);
run("vitest", ["run", ...parityTests]);
run("npm", ["run", "test:perf"]);
