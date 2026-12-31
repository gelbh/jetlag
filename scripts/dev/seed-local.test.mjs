import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertLocalHost,
  parseSeedTargets,
  resolveSeedEndpoints,
  seedLocal,
} from "./seed-local.mjs";

const catalogPath = fileURLToPath(new URL("../../seed-catalog.json", import.meta.url));
const seedLocalPath = fileURLToPath(new URL("./seed-local.mjs", import.meta.url));
const e2eBridgePath = fileURLToPath(new URL("../../src/test/e2eBridge.ts", import.meta.url));

function parseE2ePremiumCapturePassword(source) {
  const match = source.match(
    /(?:export\s+)?const\s+E2E_PREMIUM_CAPTURE_PASSWORD\s*=\s*(["'`])([^"'`]+)\1/,
  );
  return match?.[2] ?? "";
}

describe("parseSeedTargets", () => {
  it("reads a comma-separated --targets list", () => {
    assert.deepEqual(parseSeedTargets(["--targets=base,leipzig-transit"]), [
      "base",
      "leipzig-transit",
    ]);
    assert.deepEqual(parseSeedTargets(["--targets=base,session"]), ["base", "session"]);
  });

  it("rejects --targets=all", () => {
    assert.throws(() => parseSeedTargets(["--targets=all"]), /all/);
  });

  it("rejects a missing --targets flag", () => {
    assert.throws(() => parseSeedTargets([]), /--targets/);
  });

  it("rejects an unknown target", () => {
    assert.throws(() => parseSeedTargets(["--targets=base,nope"]), /unknown target/);
  });

  it("rejects berlin-transit on this worktree", () => {
    assert.throws(() => parseSeedTargets(["--targets=base,berlin-transit"]), /unknown target/);
  });
});

describe("resolveSeedEndpoints", () => {
  it("defaults to loopback auth 9199 and firestore 8180", () => {
    assert.deepEqual(resolveSeedEndpoints({}), {
      host: "127.0.0.1",
      authPort: 9199,
      firestorePort: 8180,
      projectId: "demo-jetlag",
    });
  });

  it("honors FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST", () => {
    assert.deepEqual(
      resolveSeedEndpoints({
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9201",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8181",
      }),
      {
        host: "127.0.0.1",
        authPort: 9201,
        firestorePort: 8181,
        projectId: "demo-jetlag",
      },
    );
  });

  it("honors VITE emulator ports when host env vars are unset", () => {
    assert.deepEqual(
      resolveSeedEndpoints({
        VITE_FIREBASE_AUTH_EMULATOR_PORT: "9201",
        VITE_FIRESTORE_EMULATOR_PORT: "8181",
      }),
      {
        host: "127.0.0.1",
        authPort: 9201,
        firestorePort: 8181,
        projectId: "demo-jetlag",
      },
    );
  });
});

describe("assertLocalHost", () => {
  it("accepts loopback hosts", () => {
    assert.equal(assertLocalHost("127.0.0.1"), "127.0.0.1");
    assert.equal(assertLocalHost("localhost"), "localhost");
  });

  it("rejects a non-local host", () => {
    assert.throws(() => assertLocalHost("example.com"), /localhost/);
  });
});

describe("seed-catalog.json", () => {
  it("matches the ship-slice v1 shape and names leipzig-transit", () => {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    assert.equal(catalog.entry, "npm run seed:local -- --targets=<targets>");
    assert.equal(catalog.baseline, "base");
    const leipzig = catalog.surfaces.find((surface) => surface.id === "leipzig-transit");
    assert.ok(leipzig);
    assert.deepEqual(leipzig.targets, ["base", "leipzig-transit"]);
    assert.ok(leipzig.match.keywords.includes("leipzig"));
    assert.ok(leipzig.match.keywords.includes("transit"));
    assert.ok(leipzig.match.keywords.includes("gtfs"));
    assert.ok(leipzig.match.paths.includes("public/geo/gtfs/**"));
    assert.equal(
      catalog.surfaces.some((surface) => surface.id === "berlin-transit"),
      false,
    );
    const hiderMap = catalog.surfaces.find((surface) => surface.id === "hider-map");
    assert.ok(hiderMap);
    assert.deepEqual(hiderMap.targets, ["base", "session"]);
  });
});

describe("seedLocal", () => {
  it("does not assign a password string literal in seed-local.mjs", () => {
    const source = readFileSync(seedLocalPath, "utf8");
    const assignsPasswordLiteral =
      /(?:const|let|var)\s+[A-Za-z0-9_]*password[A-Za-z0-9_]*\s*=\s*["'`]/i.test(source) ||
      /\bpassword\s*:\s*["'`]/i.test(source);
    assert.equal(assignsPasswordLiteral, false);
  });

  it("sends the e2e bridge capture password on base signUp", async () => {
    const expectedPassword = parseE2ePremiumCapturePassword(readFileSync(e2eBridgePath, "utf8"));
    assert.equal(expectedPassword.length > 0, true, "e2e bridge capture password must be present");

    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? "GET", body: init.body ?? null });
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(200, { localId: "uid-seed" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    await seedLocal({
      targets: ["base"],
      env: {},
      fetchImpl,
      readFileImpl: () => {
        throw new Error("base must not read the leipzig bundle");
      },
    });

    const signUp = calls.find((call) => call.url.includes("accounts:signUp"));
    assert.ok(signUp);
    const payload = JSON.parse(signUp.body);
    assert.equal(payload.email, "e2e-premium@jetlag.test");
    assert.equal(
      payload.password === expectedPassword,
      true,
      "signUp password must match the e2e bridge capture password",
    );
  });

  it("fails closed when the e2e bridge capture password is missing", async () => {
    await assert.rejects(
      () =>
        seedLocal({
          targets: ["base"],
          env: {},
          fetchImpl: async () => jsonResponse(200, { localId: "uid-seed" }),
          readFileImpl: () => {
            throw new Error("base must not read the leipzig bundle");
          },
          readE2eBridgeImpl: () => 'const E2E_PREMIUM_CAPTURE_EMAIL = "e2e-premium@jetlag.test";\n',
        }),
      /E2E_PREMIUM_CAPTURE_PASSWORD/,
    );
  });

  it("creates the permanent emulator user and username docs for base", async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? "GET", body: init.body ?? null });
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(200, { localId: "uid-seed" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    const result = await seedLocal({
      targets: ["base"],
      env: {},
      fetchImpl,
      readFileImpl: () => {
        throw new Error("base must not read the leipzig bundle");
      },
    });

    assert.equal(result.uid, "uid-seed");
    assert.equal(result.email, "e2e-premium@jetlag.test");
    assert.ok(
      calls.some(
        (call) => call.url.includes("127.0.0.1:9199") && call.url.includes("accounts:signUp"),
      ),
    );
    assert.ok(calls.some((call) => call.url.includes("/documents/usernames/e2e_premium")));
    assert.ok(calls.some((call) => call.url.includes("/documents/users/uid-seed/profile/main")));
  });

  it("writes the layout username docs for session", async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? "GET", body: init.body ?? null });
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(200, { localId: "uid-seed" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    const result = await seedLocal({
      targets: ["base", "session"],
      env: {},
      fetchImpl,
      readFileImpl: () => {
        throw new Error("session must not read the leipzig bundle");
      },
    });

    assert.equal(result.username, "e2e_layout_user");
    assert.ok(calls.some((call) => call.url.includes("/documents/usernames/e2e_layout_user")));
  });

  it("signs in when the emulator user already exists", async () => {
    const fetchImpl = async (url) => {
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(400, { error: { message: "EMAIL_EXISTS" } });
      }
      if (String(url).includes("accounts:signInWithPassword")) {
        return jsonResponse(200, { localId: "uid-existing" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    const result = await seedLocal({
      targets: ["base"],
      env: {},
      fetchImpl,
      readFileImpl: () => {
        throw new Error("base must not read the leipzig bundle");
      },
    });

    assert.equal(result.uid, "uid-existing");
  });

  it("fails closed when the auth emulator is unreachable", async () => {
    await assert.rejects(
      () =>
        seedLocal({
          targets: ["base"],
          env: {},
          fetchImpl: async () => {
            throw new Error("connect ECONNREFUSED");
          },
          readFileImpl: () => "",
        }),
      /emulator/,
    );
  });

  it("checks the leipzig bundle for leipzig-transit", async () => {
    const fetchImpl = async (url) => {
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(200, { localId: "uid-seed" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    const result = await seedLocal({
      targets: ["base", "leipzig-transit"],
      env: {},
      fetchImpl,
      readFileImpl: (path) => {
        assert.match(String(path), /public\/geo\/gtfs\/leipzig\.json$/);
        return JSON.stringify({ stops: [{ id: "s1" }], routes: [] });
      },
    });

    assert.equal(result.leipzigStopCount, 1);
  });

  it("fails when the leipzig bundle is missing stops", async () => {
    const fetchImpl = async (url) => {
      if (String(url).includes("accounts:signUp")) {
        return jsonResponse(200, { localId: "uid-seed" });
      }
      if (String(url).includes("/documents/")) {
        return jsonResponse(200, { name: "ok" });
      }
      return jsonResponse(404, { error: "unexpected" });
    };

    await assert.rejects(
      () =>
        seedLocal({
          targets: ["base", "leipzig-transit"],
          env: {},
          fetchImpl,
          readFileImpl: () => JSON.stringify({ stops: [], routes: [] }),
        }),
      /leipzig/,
    );
  });
});

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}
