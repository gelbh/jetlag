#!/usr/bin/env node
/**
 * Production build orchestrator (wasm → tsc → vite → SEO/post checks).
 * Invoked by `npm run build`.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { root, run } from "../lib/run-command.mjs";

const kernelJsRel = "crates/jetlag-geometry-kernel/pkg/jetlag_geometry_kernel.js";
const kernelJs = join(root, kernelJsRel);

if (process.env.JETLAG_SKIP_WASM_BUILD === "1") {
  if (!existsSync(kernelJs)) {
    console.error(
      `JETLAG_SKIP_WASM_BUILD=1 but ${kernelJsRel} is missing. Refusing to build without the wasm pkg.`,
    );
    process.exit(1);
  }
} else {
  run("npm", ["run", "wasm:build"]);
}
run("tsc", ["-b"]);
run("vite", ["build"]);
run("node", ["scripts/build/delete-dist-sourcemaps.mjs"]);
run("node", ["scripts/build/check-elimination-mask-worker.mjs"]);
run("node", ["scripts/build/write-crawl-artifacts.mjs"]);
run("node", ["scripts/build/prerender-marketing.mjs"]);
run("node", ["scripts/build/check-prerender-seo.mjs"]);
run("node", ["scripts/build/check-entry-budget.mjs"]);
