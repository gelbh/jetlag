import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const LEIPZIG_BUNDLE = resolve(ROOT, "public/geo/gtfs/leipzig.json");
const E2E_BRIDGE = resolve(ROOT, "src/test/e2eBridge.ts");
const KNOWN_TARGETS = new Set(["base", "session", "leipzig-transit"]);
const SEED_EMAIL = "e2e-premium@jetlag.test";
const SEED_USERNAME = "e2e_premium";
const SESSION_USERNAME = "e2e_layout_user";
const E2E_PASSWORD_PATTERN =
  /(?:export\s+)?const\s+E2E_PREMIUM_CAPTURE_PASSWORD\s*=\s*(["'`])([^"'`]+)\1/;
const PROJECT_ID = "demo-jetlag";
const AUTH_KEY = "fake-api-key";

export function parseSeedTargets(argv) {
  const flag = argv.find((arg) => arg.startsWith("--targets="));
  if (!flag) {
    throw new Error("missing --targets");
  }
  const targets = flag
    .slice("--targets=".length)
    .split(",")
    .map((target) => target.trim())
    .filter(Boolean);
  if (targets.length === 0) {
    throw new Error("missing --targets");
  }
  if (targets.some((target) => target.toLowerCase() === "all")) {
    throw new Error("refusing --targets=all");
  }
  for (const target of targets) {
    if (!KNOWN_TARGETS.has(target)) {
      throw new Error(`unknown target: ${target}`);
    }
  }
  return targets;
}

function splitHostPort(value, fallbackPort) {
  const separator = value.lastIndexOf(":");
  if (separator === -1) {
    return { host: value, port: fallbackPort };
  }
  return {
    host: value.slice(0, separator),
    port: Number(value.slice(separator + 1)),
  };
}

function readPort(value, fallback) {
  if (value == null || value === "") {
    return fallback;
  }
  return Number(value);
}

export function resolveSeedEndpoints(env) {
  let host = "127.0.0.1";
  let authPort = readPort(
    env.VITE_FIREBASE_AUTH_EMULATOR_PORT ?? env.FIREBASE_AUTH_EMULATOR_PORT,
    9199,
  );
  let firestorePort = readPort(env.VITE_FIRESTORE_EMULATOR_PORT, 8180);

  if (env.FIREBASE_AUTH_EMULATOR_HOST) {
    const parsed = splitHostPort(env.FIREBASE_AUTH_EMULATOR_HOST, 9199);
    host = parsed.host;
    authPort = parsed.port;
  }
  if (env.FIRESTORE_EMULATOR_HOST) {
    const parsed = splitHostPort(env.FIRESTORE_EMULATOR_HOST, 8180);
    if (parsed.host) {
      host = parsed.host;
    }
    firestorePort = parsed.port;
  }

  return {
    host,
    authPort,
    firestorePort,
    projectId: PROJECT_ID,
  };
}

export function assertLocalHost(host) {
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`seed host must be localhost or 127.0.0.1, got ${host}`);
  }
  return host;
}

function parseE2ePremiumCapturePassword(source) {
  const match = source.match(E2E_PASSWORD_PATTERN);
  if (!match?.[2]) {
    throw new Error("missing E2E_PREMIUM_CAPTURE_PASSWORD in src/test/e2eBridge.ts");
  }
  return match[2];
}

function loadSeedPassword(readE2eBridgeImpl) {
  return parseE2ePremiumCapturePassword(readE2eBridgeImpl(E2E_BRIDGE));
}

function stringField(value) {
  return { stringValue: value };
}

function booleanField(value) {
  return { booleanValue: value };
}

async function emulatorFetch(fetchImpl, url, init, label) {
  try {
    return await fetchImpl(url, init);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} emulator unreachable: ${message}`);
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function authErrorMessage(body) {
  if (body && typeof body === "object" && body.error && typeof body.error.message === "string") {
    return body.error.message;
  }
  return "";
}

async function postAuth(fetchImpl, host, authPort, path, payload) {
  const url = `http://${host}:${authPort}/identitytoolkit.googleapis.com/v1/${path}?key=${AUTH_KEY}`;
  const response = await emulatorFetch(
    fetchImpl,
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "auth",
  );
  const body = await readJson(response);
  return { response, body };
}

async function ensureSeedUser(fetchImpl, host, authPort, password) {
  const payload = {
    email: SEED_EMAIL,
    password,
    returnSecureToken: true,
  };
  const signUp = await postAuth(fetchImpl, host, authPort, "accounts:signUp", payload);
  if (signUp.response.ok) {
    if (typeof signUp.body.localId !== "string" || signUp.body.localId.length === 0) {
      throw new Error("auth emulator signUp returned no localId");
    }
    return signUp.body.localId;
  }
  if (authErrorMessage(signUp.body).includes("EMAIL_EXISTS")) {
    const signIn = await postAuth(
      fetchImpl,
      host,
      authPort,
      "accounts:signInWithPassword",
      payload,
    );
    if (!signIn.response.ok) {
      throw new Error(
        `auth emulator signIn failed: ${authErrorMessage(signIn.body) || signIn.response.status}`,
      );
    }
    if (typeof signIn.body.localId !== "string" || signIn.body.localId.length === 0) {
      throw new Error("auth emulator signIn returned no localId");
    }
    return signIn.body.localId;
  }
  throw new Error(
    `auth emulator signUp failed: ${authErrorMessage(signUp.body) || signUp.response.status}`,
  );
}

async function patchDocument(fetchImpl, host, firestorePort, documentPath, fields) {
  const url = `http://${host}:${firestorePort}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${documentPath}`;
  const response = await emulatorFetch(
    fetchImpl,
    url,
    {
      method: "PATCH",
      headers: {
        Authorization: "Bearer owner",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fields }),
    },
    "firestore",
  );
  if (!response.ok) {
    throw new Error(`firestore emulator write failed for ${documentPath}: ${response.status}`);
  }
}

async function seedUsernameProfile(fetchImpl, host, firestorePort, uid, username) {
  await patchDocument(fetchImpl, host, firestorePort, `usernames/${username}`, {
    uid: stringField(uid),
    username: stringField(username),
    claimedAt: stringField(new Date().toISOString()),
  });
  await patchDocument(fetchImpl, host, firestorePort, `users/${uid}/profile/main`, {
    username: stringField(username),
    usernameNormalized: stringField(username),
    displayName: stringField(username),
    leaderboardOptIn: booleanField(false),
  });
}

function readLeipzigStopCount(readFileImpl) {
  const raw = readFileImpl(LEIPZIG_BUNDLE);
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("leipzig transit bundle is not valid JSON");
  }
  if (!Array.isArray(parsed.stops) || parsed.stops.length === 0) {
    throw new Error("leipzig transit bundle is missing stops");
  }
  return parsed.stops.length;
}

export async function seedLocal({
  targets,
  env = {},
  fetchImpl = globalThis.fetch,
  readFileImpl = (path) => readFileSync(path, "utf8"),
  readE2eBridgeImpl = (path) => readFileSync(path, "utf8"),
} = {}) {
  const endpoints = resolveSeedEndpoints(env);
  const host = assertLocalHost(endpoints.host);
  const wantsUser =
    targets.includes("base") || targets.includes("session") || targets.includes("leipzig-transit");
  let uid;
  if (wantsUser) {
    const password = loadSeedPassword(readE2eBridgeImpl);
    uid = await ensureSeedUser(fetchImpl, host, endpoints.authPort, password);
    if (targets.includes("base") || targets.includes("leipzig-transit")) {
      await seedUsernameProfile(fetchImpl, host, endpoints.firestorePort, uid, SEED_USERNAME);
    }
    if (targets.includes("session")) {
      await seedUsernameProfile(fetchImpl, host, endpoints.firestorePort, uid, SESSION_USERNAME);
    }
  }

  let leipzigStopCount;
  if (targets.includes("leipzig-transit")) {
    leipzigStopCount = readLeipzigStopCount(readFileImpl);
  }

  return {
    uid,
    email: SEED_EMAIL,
    username: targets.includes("session") ? SESSION_USERNAME : SEED_USERNAME,
    leipzigStopCount,
    targets,
  };
}

async function main() {
  const targets = parseSeedTargets(process.argv.slice(2));
  const result = await seedLocal({ targets, env: process.env });
  console.log(`seeded local user ${SEED_EMAIL} uid=${result.uid}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
