import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Plugin as RolldownPlugin, rolldown } from "rolldown";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPosthogPlugins,
  type LoadPosthogRollupPlugin,
  POSTHOG_SOURCEMAP_HOST,
  POSTHOG_SOURCEMAPS_UPLOADED_LINE,
} from "./vite.posthog";

const ENV_KEYS = [
  "POSTHOG_PERSONAL_API_KEY",
  "POSTHOG_API_KEY",
  "POSTHOG_PROJECT_ID",
  "POSTHOG_HOST",
  "HOG_DRY_RUN",
  "POSTHOG_CLI_DRY_RUN",
  "HOG_NO_FAIL",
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

  it("throws when secrets are set and PostHog CLI dry-run is active", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";
    process.env.POSTHOG_CLI_DRY_RUN = "1";

    expect(() =>
      createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => () => ({ name: "posthog-stub" }),
      }),
    ).toThrow(/dry-run is not allowed/);
  });

  it("throws when secrets are set and dry-run is on", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";
    process.env.HOG_DRY_RUN = "on";

    expect(() =>
      createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => () => ({ name: "posthog-stub" }),
      }),
    ).toThrow(/dry-run is not allowed/);
  });

  it("throws when secrets are set and HOG_NO_FAIL is active", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";
    process.env.HOG_NO_FAIL = "1";

    expect(() =>
      createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => () => ({ name: "posthog-stub" }),
      }),
    ).toThrow(/HOG_NO_FAIL/);
  });

  it("forces HOG_NO_FAIL off so posthog.json cli.noFail cannot suppress upload failures", () => {
    clearPosthogEnv();
    process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
    process.env.POSTHOG_PROJECT_ID = "232295";
    delete process.env.HOG_NO_FAIL;

    createPosthogPlugins({
      appVersion: "1.2.3",
      loadPlugin: () => () => ({ name: "posthog-stub" }),
    });

    expect(process.env.HOG_NO_FAIL).toBe("0");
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

    expect(plugins).toHaveLength(2);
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
    expect(plugins).toHaveLength(2);
    expect(plugins[0]).toMatchObject({ name: expect.any(String) });
  });

  describe("upload confirmation", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    function buildLogConfirms(log: string): boolean {
      const result = spawnSync("grep", ["-qF", POSTHOG_SOURCEMAPS_UPLOADED_LINE], {
        input: log,
        encoding: "utf8",
      });
      return result.status === 0;
    }

    type Bundle = Record<string, { type: string; code?: string }>;

    function chunkBundle(code: string, withMap = true): Bundle {
      const bundle: Bundle = {
        "assets/app.js": { type: "chunk", code },
      };
      if (withMap) {
        bundle["assets/app.js.map"] = { type: "asset" };
      }
      return bundle;
    }

    function injectChunkId(bundle: Bundle): void {
      for (const item of Object.values(bundle)) {
        if (item.type !== "chunk" || typeof item.code !== "string") continue;
        item.code += "\n//# chunkId=abc";
      }
    }

    function uploadLogHook(plugins: ReturnType<typeof createPosthogPlugins>) {
      for (const entry of plugins) {
        if (
          !entry ||
          typeof entry !== "object" ||
          Array.isArray(entry) ||
          !("writeBundle" in entry)
        ) {
          continue;
        }
        const hook = entry.writeBundle;
        if (
          hook &&
          typeof hook === "object" &&
          "handler" in hook &&
          typeof hook.handler === "function" &&
          hook.order === "post" &&
          hook.sequential === true
        ) {
          return hook;
        }
      }
      return undefined;
    }

    async function runLogWriteBundle(
      plugins: ReturnType<typeof createPosthogPlugins>,
      bundle: Bundle,
    ): Promise<void> {
      const hook = uploadLogHook(plugins);
      expect(hook?.order).toBe("post");
      expect(hook?.sequential).toBe(true);
      const handler = hook?.handler as
        | ((options: unknown, nextBundle: Bundle) => unknown)
        | undefined;
      await handler?.({}, bundle);
    }

    function pluginsWithSecrets(
      factory: ReturnType<LoadPosthogRollupPlugin>,
    ): ReturnType<typeof createPosthogPlugins> {
      clearPosthogEnv();
      process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
      process.env.POSTHOG_PROJECT_ID = "232295";
      return createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => factory,
      });
    }

    it("exports the exact success line", () => {
      expect(POSTHOG_SOURCEMAPS_UPLOADED_LINE).toBe("[jetlag] PostHog sourcemaps uploaded");
    });

    it("logs when a JS chunk has a chunk id comment and an adjacent map", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await runLogWriteBundle(
        pluginsWithSecrets(() => ({ name: "posthog-stub" })),
        chunkBundle("var x=1\n//# chunkId=abc"),
      );
      expect(log).toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("logs when a JS chunk has _posthogChunkIds and an adjacent map", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await runLogWriteBundle(
        pluginsWithSecrets(() => ({ name: "posthog-stub" })),
        chunkBundle("e._posthogChunkIds=e._posthogChunkIds||{}"),
      );
      expect(log).toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("does not log when no chunk is uploadable", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await runLogWriteBundle(
        pluginsWithSecrets(() => ({ name: "posthog-stub" })),
        chunkBundle("var x=1"),
      );
      expect(log).not.toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("does not log when a chunk id has no adjacent map", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await runLogWriteBundle(
        pluginsWithSecrets(() => ({ name: "posthog-stub" })),
        chunkBundle("\n//# chunkId=abc", false),
      );
      expect(log).not.toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("does not log when sourcemaps.enabled is false", async () => {
      clearPosthogEnv();
      process.env.POSTHOG_PERSONAL_API_KEY = "phx_test";
      process.env.POSTHOG_PROJECT_ID = "232295";
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const factory = vi.fn(() => ({ name: "posthog-stub" }));
      const plugins = createPosthogPlugins({
        appVersion: "1.2.3",
        loadPlugin: () => factory,
        sourcemapsEnabled: false,
      });
      expect(factory).toHaveBeenCalledWith(
        expect.objectContaining({
          sourcemaps: expect.objectContaining({ enabled: false }),
        }),
      );
      await runLogWriteBundle(plugins, chunkBundle("\n//# chunkId=abc"));
      expect(log).not.toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("confirms the build log with a fixed-string grep", () => {
      expect(buildLogConfirms("source maps\n")).toBe(false);
      expect(buildLogConfirms("uploaded\n")).toBe(false);
      expect(buildLogConfirms(`${POSTHOG_SOURCEMAPS_UPLOADED_LINE}\n`)).toBe(true);
    });

    it("requires the deploy workflow to grep the fixed success line", () => {
      const workflow = readFileSync(
        path.join(process.cwd(), ".github/workflows/deploy.yml"),
        "utf8",
      );
      expect(workflow).toContain(`grep -qF '${POSTHOG_SOURCEMAPS_UPLOADED_LINE}' build.log`);
      expect(workflow).not.toContain("grep -qiE");
    });

    it("logs only after the PostHog writeBundle resolves", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      let sawLogDuringUpload = false;
      const plugins = pluginsWithSecrets(() => ({
        name: "posthog-stub",
        generateBundle(_options: unknown, bundle: Bundle) {
          injectChunkId(bundle);
        },
        writeBundle: {
          sequential: true,
          async handler() {
            sawLogDuringUpload = log.mock.calls.some(
              (call) => call[0] === POSTHOG_SOURCEMAPS_UPLOADED_LINE,
            );
          },
        },
      }));
      expect(uploadLogHook(plugins)?.order).toBe("post");
      const dir = await mkdtemp(path.join(tmpdir(), "jetlag-ph-"));
      const built = await rolldown({
        input: "virtual-entry",
        plugins: [
          {
            name: "virtual-entry",
            resolveId(source) {
              if (source === "virtual-entry") return source;
              return null;
            },
            load(id) {
              if (id === "virtual-entry") return "export default 1;";
              return null;
            },
          },
          ...(plugins.filter(
            (plugin) => Boolean(plugin) && typeof plugin === "object" && !Array.isArray(plugin),
          ) as RolldownPlugin[]),
        ],
      });
      try {
        await built.write({
          dir,
          format: "es",
          sourcemap: true,
          entryFileNames: "app.js",
        });
      } finally {
        await built.close();
        await rm(dir, { recursive: true, force: true });
      }
      expect(sawLogDuringUpload).toBe(false);
      expect(log).toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });

    it("does not log when the PostHog writeBundle rejects", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const plugins = pluginsWithSecrets(() => ({
        name: "posthog-stub",
        generateBundle(_options: unknown, bundle: Bundle) {
          injectChunkId(bundle);
        },
        writeBundle: {
          sequential: true,
          async handler() {
            throw new Error("upload failed");
          },
        },
      }));
      expect(uploadLogHook(plugins)?.order).toBe("post");
      const dir = await mkdtemp(path.join(tmpdir(), "jetlag-ph-"));
      const built = await rolldown({
        input: "virtual-entry",
        plugins: [
          {
            name: "virtual-entry",
            resolveId(source) {
              if (source === "virtual-entry") return source;
              return null;
            },
            load(id) {
              if (id === "virtual-entry") return "export default 1;";
              return null;
            },
          },
          ...(plugins.filter(
            (plugin) => Boolean(plugin) && typeof plugin === "object" && !Array.isArray(plugin),
          ) as RolldownPlugin[]),
        ],
      });
      try {
        await expect(
          built.write({
            dir,
            format: "es",
            sourcemap: true,
            entryFileNames: "app.js",
          }),
        ).rejects.toThrow(/upload failed/);
      } finally {
        await built.close();
        await rm(dir, { recursive: true, force: true });
      }
      expect(log).not.toHaveBeenCalledWith(POSTHOG_SOURCEMAPS_UPLOADED_LINE);
    });
  });
});
