import { createRequire } from "node:module";
import type { Plugin, PluginOption } from "vite";

/** EU ingest host (matches worker `posthogProxy` / `functions/lib/posthog.mjs`). */
export const POSTHOG_SOURCEMAP_HOST = "https://eu.i.posthog.com";

export const POSTHOG_SOURCEMAPS_UPLOADED_LINE = "[jetlag] PostHog sourcemaps uploaded";

const JS_CHUNK_RE = /\.(js|mjs|cjs)$/;
const CHUNK_ID_COMMENT = "//# chunkId=";

function hasPosthogChunkId(code: string): boolean {
  if (code.includes("_posthogChunkIds")) return true;
  let at = code.indexOf(CHUNK_ID_COMMENT);
  while (at !== -1) {
    if (at === 0 || code.charCodeAt(at - 1) === 10) return true;
    at = code.indexOf(CHUNK_ID_COMMENT, at + CHUNK_ID_COMMENT.length);
  }
  return false;
}

function bundleHasUploadableChunk(
  bundle: Record<string, { type: string; code?: string }>,
): boolean {
  for (const [fileName, item] of Object.entries(bundle)) {
    if (item.type !== "chunk" || !JS_CHUNK_RE.test(fileName)) continue;
    if (!hasPosthogChunkId(item.code ?? "")) continue;
    if (Object.hasOwn(bundle, `${fileName}.map`)) return true;
  }
  return false;
}

function posthogSourcemapUploadLogPlugin(enabled: boolean): Plugin {
  return {
    name: "jetlag-posthog-sourcemap-upload-log",
    writeBundle: {
      order: "post",
      sequential: true,
      handler(_options, bundle) {
        if (!enabled || !bundleHasUploadableChunk(bundle)) return;
        console.log(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
      },
    },
  };
}

type PosthogRollupPluginFactory = (options: {
  personalApiKey: string;
  projectId: string;
  host?: string;
  sourcemaps?: {
    enabled?: boolean;
    releaseName?: string;
    releaseVersion?: string;
    deleteAfterUpload?: boolean;
  };
}) => PluginOption;

export type LoadPosthogRollupPlugin = () => PosthogRollupPluginFactory;

function loadPosthogRollupPlugin(): PosthogRollupPluginFactory {
  const require = createRequire(import.meta.url);
  const mod: unknown = require("@posthog/rollup-plugin");
  if (typeof mod === "function") {
    return mod as PosthogRollupPluginFactory;
  }
  if (
    mod &&
    typeof mod === "object" &&
    "default" in mod &&
    typeof (mod as { default: unknown }).default === "function"
  ) {
    return (mod as { default: PosthogRollupPluginFactory }).default;
  }
  throw new Error("@posthog/rollup-plugin export is not a plugin factory");
}

/**
 * Env-gated PostHog source-map upload.
 * No secrets → []. Secrets present but plugin unloadable → throw (fail the build).
 *
 * Env: `POSTHOG_PERSONAL_API_KEY` or `POSTHOG_API_KEY`, `POSTHOG_PROJECT_ID`,
 * optional `POSTHOG_HOST` (defaults to EU ingest).
 */
function isTruthyHogFlag(value: string | undefined): boolean {
  const trimmed = value?.trim().toLowerCase();
  return trimmed === "1" || trimmed === "true" || trimmed === "yes" || trimmed === "on";
}

export function createPosthogPlugins(opts: {
  appVersion: string;
  loadPlugin?: LoadPosthogRollupPlugin;
  sourcemapsEnabled?: boolean;
}): PluginOption[] {
  const personalApiKey =
    process.env.POSTHOG_PERSONAL_API_KEY?.trim() || process.env.POSTHOG_API_KEY?.trim();
  const projectId = process.env.POSTHOG_PROJECT_ID?.trim();
  if (!(personalApiKey && projectId)) {
    return [];
  }

  if (
    isTruthyHogFlag(process.env.HOG_DRY_RUN) ||
    isTruthyHogFlag(process.env.POSTHOG_CLI_DRY_RUN)
  ) {
    throw new Error(
      "PostHog source-map upload dry-run is not allowed when upload secrets are set (unset HOG_DRY_RUN and POSTHOG_CLI_DRY_RUN).",
    );
  }

  if (isTruthyHogFlag(process.env.HOG_NO_FAIL)) {
    throw new Error(
      "PostHog source-map upload cannot run with HOG_NO_FAIL set when upload secrets are set (unset HOG_NO_FAIL; upload failures must fail the build).",
    );
  }
  process.env.HOG_NO_FAIL = "0";

  const host = process.env.POSTHOG_HOST?.trim() || POSTHOG_SOURCEMAP_HOST;
  const sourcemapsEnabled = opts.sourcemapsEnabled ?? true;

  let posthogPlugin: PosthogRollupPluginFactory;
  try {
    posthogPlugin = (opts.loadPlugin ?? loadPosthogRollupPlugin)();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `PostHog source-map upload is configured (API key + project id) but @posthog/rollup-plugin could not be loaded: ${detail}`,
      { cause: error instanceof Error ? error : undefined },
    );
  }

  return [
    posthogPlugin({
      personalApiKey,
      projectId,
      host,
      sourcemaps: {
        enabled: sourcemapsEnabled,
        releaseName: `jetlag@${opts.appVersion}`,
        releaseVersion: opts.appVersion,
        deleteAfterUpload: true,
      },
    }),
    posthogSourcemapUploadLogPlugin(sourcemapsEnabled),
  ];
}
