import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const KNOWN_TARGETS = new Set(["base", "session", "mod-admin"]);
const PROJECT_ID = "demo-jetlag";
const TEST_EMAIL = "e2e-premium@jetlag.test";
const TEST_PASSWORD = "e2e-premium-pass";
const TEST_USERNAME = "e2e_layout_user";
const SESSION_CODE = "UNDO";
const SESSION_ID = "mod-undo-seed";
const CREATED_AT = "2026-01-01T00:00:00.000Z";
const SOFT_DELETE_AT = "2026-01-01T01:00:00.000Z";
const HIDING_ZONE_RADIUS_METERS = 0.25 * 1609.344;
const DUBLIN_GAME_AREA = {
  type: "Polygon",
  coordinates: [
    [
      [-6.45, 53.27],
      [-6.08, 53.27],
      [-6.08, 53.42],
      [-6.45, 53.42],
      [-6.45, 53.27],
    ],
  ],
};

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

function boardState(id, data) {
  const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  return {
    id,
    status: typeof data.status === "string" ? data.status : "active",
    thermometerAnswer: metadata.thermometerAnswer ?? null,
    hotterTowards: metadata.hotterTowards ?? null,
    geometryDigest: createHash("sha256")
      .update(typeof data.geometryJson === "string" ? data.geometryJson : "")
      .digest("hex"),
  };
}

function pointFeature(lng, lat) {
  return JSON.stringify({
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates: [lng, lat] },
  });
}

function lineFeature(coordinates) {
  return JSON.stringify({
    type: "Feature",
    properties: {},
    geometry: { type: "LineString", coordinates },
  });
}

export function buildModAdminSeed({ hostUid, byUid }) {
  const activePinId = "mod-undo-active-pin";
  const deletedPinId = "mod-undo-deleted-pin";
  const thermometerId = "mod-undo-thermometer";
  const hidingZoneId = "mod-undo-hide";
  const deletedPinBefore = {
    type: "pin",
    status: "active",
    geometryJson: pointFeature(-6.27, 53.34),
    metadata: { createdAt: CREATED_AT },
  };
  const deletedPin = {
    type: "pin",
    status: "deleted",
    geometryJson: deletedPinBefore.geometryJson,
    metadata: {
      createdAt: CREATED_AT,
      opsDeletedAt: SOFT_DELETE_AT,
      opsDeletedByUid: byUid,
    },
  };
  const annotations = [
    {
      id: activePinId,
      data: {
        type: "pin",
        status: "active",
        geometryJson: pointFeature(-6.26, 53.35),
        metadata: { createdAt: CREATED_AT },
      },
    },
    { id: deletedPinId, data: deletedPin },
    {
      id: thermometerId,
      data: {
        type: "thermometer",
        status: "active",
        geometryJson: lineFeature([
          [-6.3, 53.33],
          [-6.22, 53.36],
        ]),
        metadata: {
          createdAt: CREATED_AT,
          thermometerAnswer: "hotter",
          hotterTowards: "b",
        },
      },
    },
  ];
  const hidingZone = {
    id: hidingZoneId,
    data: {
      stationId: "dublin-seed",
      stationName: "Dublin Seed",
      center: { lat: 53.35, lng: -6.26 },
      radiusMeters: HIDING_ZONE_RADIUS_METERS,
      geometryJson: JSON.stringify({
        type: "Polygon",
        coordinates: [
          [
            [-6.26, 53.35],
            [-6.25, 53.35],
            [-6.25, 53.36],
            [-6.26, 53.35],
          ],
        ],
      }),
      status: "confirmed",
      confirmedAt: CREATED_AT,
    },
  };
  const receipt = {
    kind: "board",
    action: "softDeleteAnnotation",
    at: SOFT_DELETE_AT,
    seq: 1,
    byUid,
    annotationIds: [deletedPinId],
    before: [boardState(deletedPinId, deletedPinBefore)],
    after: [boardState(deletedPinId, deletedPin)],
  };
  const receiptId = "mod-undo-soft-delete";
  return {
    sessionCode: {
      id: SESSION_CODE,
      data: {
        status: "active",
        sessionId: SESSION_ID,
        hostUid,
        tier: "free",
        createdAt: CREATED_AT,
      },
    },
    session: {
      id: SESSION_ID,
      data: {
        code: SESSION_CODE,
        gameArea: {
          south: 53.27,
          west: -6.45,
          north: 53.42,
          east: -6.08,
          geometryJson: JSON.stringify(DUBLIN_GAME_AREA),
        },
        hostUid,
        createdAt: CREATED_AT,
        memberUids: [hostUid],
        memberRoles: { [hostUid]: "seeker" },
        gameSize: "medium",
        hidingZoneRadiusMeters: HIDING_ZONE_RADIUS_METERS,
        tier: "free",
        status: "active",
        timerAccumulatedMs: 0,
        timerRunningSince: null,
        adminOpsSeq: 1,
      },
    },
    annotations,
    deletedPinBefore,
    hidingZone,
    receiptId,
    receipt,
  };
}

function ensureAdminEmulators() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${firestorePort()}`;
  }
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${authPort()}`;
  }
}

function loadAdmin() {
  const requireFromFunctions = createRequire(
    pathToFileURL(resolve(root, "functions/package.json")),
  );
  return {
    initializeApp: requireFromFunctions("firebase-admin/app").initializeApp,
    getApps: requireFromFunctions("firebase-admin/app").getApps,
    getAuth: requireFromFunctions("firebase-admin/auth").getAuth,
    getFirestore: requireFromFunctions("firebase-admin/firestore").getFirestore,
  };
}

export async function clearPriorAdminOps(adminOps) {
  const snapshot = await adminOps.get();
  for (const doc of snapshot.docs) {
    await doc.ref.delete();
  }
}

async function seedModAdmin(hostUid) {
  ensureAdminEmulators();
  const admin = loadAdmin();
  if (admin.getApps().length === 0) {
    admin.initializeApp({ projectId: PROJECT_ID });
  }
  await admin.getAuth().setCustomUserClaims(hostUid, { admin: true });
  const db = admin.getFirestore();
  const seed = buildModAdminSeed({ hostUid, byUid: hostUid });
  const sessionRef = db.collection("sessions").doc(seed.session.id);
  await db.collection("sessionCodes").doc(seed.sessionCode.id).set(seed.sessionCode.data);
  await sessionRef.set(seed.session.data);
  for (const annotation of seed.annotations) {
    await sessionRef.collection("annotations").doc(annotation.id).set(annotation.data);
  }
  await sessionRef.collection("hidingZones").doc(seed.hidingZone.id).set(seed.hidingZone.data);
  await clearPriorAdminOps(sessionRef.collection("adminOps"));
  await sessionRef.collection("adminOps").doc(seed.receiptId).set(seed.receipt);
}

export async function seedLocal(targets) {
  const uid = await ensureAuthUser();
  if (targets.includes("session")) {
    await seedSessionProfile(uid);
  }
  if (targets.includes("mod-admin")) {
    await seedModAdmin(uid);
  }
  return { uid, email: TEST_EMAIL, username: TEST_USERNAME, targets };
}

async function main() {
  const targets = parseSeedTargets(process.argv.slice(2));
  const result = await seedLocal(targets);
  if (targets.includes("mod-admin")) {
    process.stdout.write(`session code: ${SESSION_CODE}\n`);
  }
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
