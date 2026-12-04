import { afterEach, describe, expect, it, vi } from "vitest";
import { createPosthogPlugins, POSTHOG_SOURCEMAP_HOST } from "./vite.posthog";

const ENV_KEYS = [
  "POSTHOG_PERSONAL_API_KEY",
  "POSTHOG_API_KEY",
  "POSTHOG_PROJECT_ID",
  "POSTHOG_HOST",
] as const;

describe("createPosthogPlugins", () => {
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (key in saved) {
        const value = saved[key];
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
        delete saved[key];
      }
    }
  });

  function clearPosthogEnv(): void {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  }

  it("returns an empty list when secrets are unset", () => {
    clearPosthogEnv();
    expect(createPosthogPlugins({ appVersion: "1.2.3" })).toEqual([]);
  });

  it("returns an empty list when only the API key is set", () => {
    clearPosthogEnv();
    process.env.POSTHOG_API_KEY = "phx_test";
    expect(createPosthogPlugins({ appVersion: "1.2.3" })).toEqual([]);
  });

  it("returns an empty list when only the project id is set", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PROJECT_ID = "12345";
    expect(createPosthogPlugins({ appVersion: "1.2.3" })).toEqual([]);
  });

  it("exports the EU ingest host default", () => {
    expect(POSTHOG_SOURCEMAP_HOST).toBe("https://eu.i.posthog.com");
  });

  it("throws when secrets are set but the rollup plugin cannot be loaded", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";

    expect(() =>
      createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => {
          throw new Error("Cannot find module '@posthog/rollup-plugin'");
        },
      }),
    ).toThrow(/@posthog\/rollup-plugin could not be loaded/);
  });

  it("enables upload with deleteAfterUpload when secrets and plugin are available", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";

    const factory = vi.fn(() => ({ name: "posthog-stub" }));
    const plugins = createPosthogPlugins({
      appVersion: "9.9.9",
      loadPlugin: () => factory,
    });

    expect(plugins).toHaveLength(1);
    expect(factory).toHaveBeenCalledWith({
      personalApiKey: "phx_test",
      projectId: "232295",
      host: POSTHOG_SOURCEMAP_HOST,
      sourcemaps: {
        enabled: true,
        releaseName: "jetlag@9.9.9",
        releaseVersion: "9.9.9",
        deleteAfterUpload: true,
      },
    });
  });

  it("loads the installed @posthog/rollup-plugin when secrets are set", () => {
    clearPosthogEnv();
    process.env.POSTHOG_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";

    const plugins = createPosthogPlugins({ appVersion: "1.2.3" });
    expect(plugins).toHaveLength(1);
    expect(plugins[0]).toMatchObject({ name: expect.any(String) });
  });
});
