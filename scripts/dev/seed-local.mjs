import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PROJECT_ID = "demo-jetlag";
const TEST_EMAIL = "e2e-premium@jetlag.test";
const TEST_PASSWORD = "e2e-premium-pass";
const SESSION_CODE = "UNDO";
const SESSION_ID = "mod-undo-seed";
const CREATED_AT = "2026-01-01T00:00:00.000Z";
const SOFT_DELETE_AT = "2026-01-01T01:00:00.000Z";
const HIDING_ZONE_RADIUS_METERS = 0.25 * 1609.344;
const ALLOWED_TARGETS = new Set(["base", "mod-admin"]);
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

function fail(message) {
  throw new Error(message);
}

export function parseSeedArgs(argv) {
  let targets = null;
  let local = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--local") {
      local = true;
    } else if (arg === "--targets") {
      targets = argv[i + 1] ?? "";
      i += 1;
    } else if (arg.startsWith("--targets=")) {
      targets = arg.slice("--targets=".length);
    } else {
      fail(`unknown argument: ${arg}`);
    }
  }
  return { targets, local };
}

export function resolveSeedTargets(raw) {
  if (raw == null) {
    fail("missing --targets");
  }
  if (raw === "all") {
    fail("--targets=all is not allowed");
  }
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (ids.length === 0) {
    fail("empty --targets list");
  }
  for (const id of ids) {
    if (!ALLOWED_TARGETS.has(id)) {
      fail(`unknown target: ${id}`);
    }
  }
  const selected = new Set(ids);
  if (selected.has("mod-admin")) {
    selected.add("base");
  }
  return ["base", "mod-admin"].filter((id) => selected.has(id));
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

function ensureLocalEmulators(local) {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (firestoreHost && authHost) {
    return;
  }
  if (!local) {
    fail(
      "Refusing to seed: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST, or pass --local.",
    );
  }
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8180";
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9199";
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

async function seedBaseUser(auth) {
  let user;
  try {
    user = await auth.getUserByEmail(TEST_EMAIL);
    user = await auth.updateUser(user.uid, {
      emailVerified: true,
      password: TEST_PASSWORD,
    });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code !== "auth/user-not-found") {
      throw error;
    }
    user = await auth.createUser({
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
      emailVerified: true,
    });
  }
  await auth.setCustomUserClaims(user.uid, { admin: true });
  return user.uid;
}

export async function clearPriorAdminOps(adminOps) {
  const snapshot = await adminOps.get();
  for (const doc of snapshot.docs) {
    await doc.ref.delete();
  }
}

async function seedModAdmin(db, hostUid) {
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

async function main() {
  const { targets: rawTargets, local } = parseSeedArgs(process.argv.slice(2));
  const targets = resolveSeedTargets(rawTargets);
  ensureLocalEmulators(local);
  const admin = loadAdmin();
  if (admin.getApps().length === 0) {
    admin.initializeApp({ projectId: PROJECT_ID });
  }
  const auth = admin.getAuth();
  const db = admin.getFirestore();
  let hostUid = null;
  if (targets.includes("base")) {
    hostUid = await seedBaseUser(auth);
  }
  if (targets.includes("mod-admin")) {
    if (!hostUid) {
      hostUid = await seedBaseUser(auth);
    }
    await seedModAdmin(db, hostUid);
    process.stdout.write(`session code: ${SESSION_CODE}\n`);
  }
  process.stdout.write(`seeded targets: ${targets.join(",")}\n`);
}

const invoked = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (invoked === import.meta.url) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
