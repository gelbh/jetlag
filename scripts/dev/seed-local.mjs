import { pathToFileURL } from "node:url";

const KNOWN_TARGETS = new Set(["base", "session"]);
const PROJECT_ID = "demo-jetlag";
const TEST_EMAIL = "e2e-premium@jetlag.test";
const TEST_PASSWORD = "e2e-premium-pass";
const TEST_USERNAME = "e2e_layout_user";

export function parseSeedTargets(argv) {
  const flag = argv.find((arg) => arg.startsWith("--targets="));
  if (!flag) {
    throw new Error("missing --targets=");
  }
  const raw = flag.slice("--targets=".length);
  if (!raw) {
    throw new Error("missing --targets=");
  }
  const targets = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (targets.includes("all")) {
    throw new Error("refusing --targets=all");
  }
  const unknown = targets.filter((target) => !KNOWN_TARGETS.has(target));
  if (unknown.length > 0) {
    throw new Error(`unknown seed target: ${unknown.join(",")}`);
  }
  return targets;
}

function authPort() {
  return (
    process.env.VITE_FIREBASE_AUTH_EMULATOR_PORT ??
    process.env.FIREBASE_AUTH_EMULATOR_PORT ??
    "9199"
  );
}

function firestorePort() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (host?.includes(":")) {
    return host.split(":")[1];
  }
  return process.env.VITE_FIRESTORE_EMULATOR_PORT ?? "8180";
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { ok: response.ok, status: response.status, json };
}

async function ensureAuthUser() {
  const origin = `http://127.0.0.1:${authPort()}`;
  const signUp = await postJson(
    `${origin}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-jetlag`,
    { email: TEST_EMAIL, password: TEST_PASSWORD, returnSecureToken: true },
  );
  if (signUp.ok && signUp.json?.localId) {
    return signUp.json.localId;
  }
  const message = String(signUp.json?.error?.message ?? "");
  if (!message.includes("EMAIL_EXISTS")) {
    throw new Error(`auth emulator seed failed: ${signUp.status} ${message || "unreachable"}`);
  }
  const signIn = await postJson(
    `${origin}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-jetlag`,
    { email: TEST_EMAIL, password: TEST_PASSWORD, returnSecureToken: true },
  );
  if (!signIn.ok || !signIn.json?.localId) {
    throw new Error(`auth emulator sign-in failed: ${signIn.status}`);
  }
  return signIn.json.localId;
}

async function putDoc(path, fields) {
  const url = `http://127.0.0.1:${firestorePort()}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
  const response = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) {
    throw new Error(`firestore seed failed for ${path}: ${response.status}`);
  }
}

async function seedSessionProfile(uid) {
  const claimedAt = new Date().toISOString();
  await putDoc(`usernames/${TEST_USERNAME}`, {
    uid: { stringValue: uid },
    username: { stringValue: TEST_USERNAME },
    claimedAt: { stringValue: claimedAt },
  });
  await putDoc(`users/${uid}/profile/main`, {
    username: { stringValue: TEST_USERNAME },
    usernameNormalized: { stringValue: TEST_USERNAME },
    displayName: { stringValue: TEST_USERNAME },
    leaderboardOptIn: { booleanValue: false },
  });
}

export async function seedLocal(targets) {
  const uid = await ensureAuthUser();
  if (targets.includes("session")) {
    await seedSessionProfile(uid);
  }
  return { uid, email: TEST_EMAIL, username: TEST_USERNAME, targets };
}

async function main() {
  const targets = parseSeedTargets(process.argv.slice(2));
  const result = await seedLocal(targets);
  process.stdout.write(
    `${JSON.stringify({ email: result.email, username: result.username, uid: result.uid, targets: result.targets })}\n`,
  );
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
