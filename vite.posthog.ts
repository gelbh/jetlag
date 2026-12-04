import { createRequire } from "node:module";
import type { PluginOption } from "vite";

/** EU ingest host (matches worker `posthogProxy` / `functions/lib/posthog.mjs`). */
export const POSTHOG_SOURCEMAP_HOST = "https://eu.i.posthog.com";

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
export function createPosthogPlugins(opts: {
  appVersion: string;
  loadPlugin?: LoadPosthogRollupPlugin;
}): PluginOption[] {
  const personalApiKey =
    process.env.POSTHOG_PERSONAL_API_KEY?.trim() || process.env.POSTHOG_API_KEY?.trim();
  const projectId = process.env.POSTHOG_PROJECT_ID?.trim();
  if (!(personalApiKey && projectId)) {
    return [];
  }

  const host = process.env.POSTHOG_HOST?.trim() || POSTHOG_SOURCEMAP_HOST;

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
        enabled: true,
        releaseName: `jetlag@${opts.appVersion}`,
        releaseVersion: opts.appVersion,
        deleteAfterUpload: true,
      },
    }),
  ];
}
