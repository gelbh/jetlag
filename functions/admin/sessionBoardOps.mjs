import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { haversineMeters } from "../session/castleSiege/haversine.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import {
  boardState,
  buildBoardReceipt,
  undoEligibility,
  undoTargetIds,
  undoTargetsFromSnapshots,
} from "./adminOpsLog.mjs";

const VALID_ACTIONS = new Set([
  "listAnnotations",
  "softDeleteAnnotation",
  "softDeleteAnnotations",
  "restoreAnnotation",
  "restoreAnnotations",
  "recomputeThermometerFromHide",
  "undoSessionOp",
]);

const MAX_ANNOTATION_IDS = 20;
const BULK_IDS_MESSAGE = "annotationIds must contain 1 to 20 ids.";

/** Same hotter/colder rule as client `truthThermometer`, without near-edge bailout. */
export function computeThermometerAnswerFromHide(pointA, pointB, hide) {
  const distanceToA = haversineMeters(hide.lat, hide.lng, pointA.lat, pointA.lng);
  const distanceToB = haversineMeters(hide.lat, hide.lng, pointB.lat, pointB.lng);
  const answer = distanceToB + 1e-6 < distanceToA ? "hotter" : "colder";
  const hotterTowards = answer === "hotter" ? "b" : "a";
  return { answer, hotterTowards, distanceToA, distanceToB };
}

export function parseThermometerEndpoints(geometryJson) {
  let parsed;
  try {
    parsed = JSON.parse(geometryJson);
  } catch {
    return null;
  }
  const geometry = parsed?.geometry ?? parsed;
  if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  const coordinates = geometry.coordinates;
  if (coordinates.length < 2) {
    return null;
  }
  const start = coordinates[0];
  const end = coordinates[coordinates.length - 1];
  if (
    !Array.isArray(start) ||
    !Array.isArray(end) ||
    start.length < 2 ||
    end.length < 2 ||
    !Number.isFinite(start[0]) ||
    !Number.isFinite(start[1]) ||
    !Number.isFinite(end[0]) ||
    !Number.isFinite(end[1])
  ) {
    return null;
  }
  return {
    pointA: { lng: start[0], lat: start[1] },
    pointB: { lng: end[0], lat: end[1] },
  };
}

export function summarizeAnnotation(docId, data) {
  const metadata = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  let answerSummary = null;
  if (data.type === "thermometer") {
    answerSummary =
      typeof metadata.thermometerAnswer === "string" ? metadata.thermometerAnswer : null;
  } else if (data.type === "radar") {
    if (metadata.inside === true) answerSummary = "inside";
    else if (metadata.inside === false) answerSummary = "outside";
  } else if (typeof data.answer === "string") {
    answerSummary = data.answer;
  }
  return {
    id: docId,
    type: typeof data.type === "string" ? data.type : "unknown",
    status: typeof data.status === "string" ? data.status : "unknown",
    createdAt: typeof metadata.createdAt === "string" ? metadata.createdAt : null,
    answerSummary,
    hotterTowards: typeof metadata.hotterTowards === "string" ? metadata.hotterTowards : null,
    radiusMeters: typeof metadata.radiusMeters === "number" ? metadata.radiusMeters : null,
  };
}

async function requireSession(db, sessionId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError("not-found", "Session not found.");
  }
  return sessionRef;
}

async function listAnnotations(db, sessionId) {
  const snapshot = await db.collection("sessions").doc(sessionId).collection("annotations").get();
  const annotations = snapshot.docs.map((doc) => summarizeAnnotation(doc.id, doc.data() ?? {}));
  annotations.sort((left, right) => {
    const leftAt = left.createdAt ?? "";
    const rightAt = right.createdAt ?? "";
    return leftAt.localeCompare(rightAt);
  });
  return { annotations };
}

function assertAnnotationIds(annotationIds) {
  if (
    !Array.isArray(annotationIds) ||
    annotationIds.length === 0 ||
    annotationIds.length > MAX_ANNOTATION_IDS
  ) {
    throw new HttpsError("invalid-argument", BULK_IDS_MESSAGE);
  }
  const seen = new Set();
  for (const id of annotationIds) {
    if (typeof id !== "string" || id.length === 0) {
      throw new HttpsError("invalid-argument", BULK_IDS_MESSAGE);
    }
    if (seen.has(id)) {
      throw new HttpsError("invalid-argument", "Duplicate annotation id.");
    }
    seen.add(id);
  }
}

function metadataOf(data) {
  return data.metadata && typeof data.metadata === "object" ? { ...data.metadata } : {};
}

function nextAdminOpsSeq(sessionSnap) {
  const current = sessionSnap.data()?.adminOpsSeq;
  if (current === undefined) return 1;
  if (!Number.isSafeInteger(current) || current < 0) {
    throw new HttpsError("failed-precondition", "Session adminOpsSeq is invalid.");
  }
  return current + 1;
}

export async function loadLaterOps(reader, ops, op) {
  const laterDocs = [...(await reader.get(ops.where("at", ">=", op.at))).docs];
  if (typeof op.seq === "number") {
    laterDocs.push(...(await reader.get(ops.where("seq", ">", op.seq))).docs);
  }
  const seen = new Set();
  const laterOps = [];
  for (const doc of laterDocs) {
    if (seen.has(doc.id)) continue;
    seen.add(doc.id);
    laterOps.push({ ...doc.data(), id: doc.id });
  }
  return laterOps;
}

async function loadConfirmedHideCenter(tx, sessionRef) {
  const snapshot = await tx.get(sessionRef.collection("hidingZones"));
  for (const doc of snapshot.docs) {
    const data = doc.data() ?? {};
    if (data.status !== "confirmed") continue;
    const center = data.center;
    if (
      center &&
      typeof center.lat === "number" &&
      typeof center.lng === "number" &&
      Number.isFinite(center.lat) &&
      Number.isFinite(center.lng)
    ) {
      return { lat: center.lat, lng: center.lng };
    }
  }
  return null;
}

async function loadAnnotations(tx, sessionRef, annotationIds) {
  const annotations = sessionRef.collection("annotations");
  const loaded = [];
  for (const id of annotationIds) {
    const ref = annotations.doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError("not-found", "Annotation not found.");
    }
    loaded.push({ id, ref, data: snap.data() ?? {} });
  }
  return loaded;
}

async function commitBoardOp(db, sessionId, { action, adminUid }, plan) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  return db.runTransaction(async (tx) => {
    const now = new Date().toISOString();
    const sessionSnap = await tx.get(sessionRef);
    const applied = await plan(tx, sessionRef, now);
    const seq = nextAdminOpsSeq(sessionSnap);
    for (const { ref, next } of applied) {
      tx.update(ref, { status: next.status, updatedAt: now, metadata: next.metadata });
    }
    tx.update(sessionRef, { adminOpsSeq: seq });
    tx.set(
      sessionRef.collection("adminOps").doc(),
      buildBoardReceipt({
        action,
        byUid: adminUid,
        at: now,
        seq,
        before: applied.map(({ id, data }) => boardState(id, data)),
        after: applied.map(({ id, data, next }) => boardState(id, { ...data, ...next })),
      }),
    );
    return applied;
  });
}

async function setAnnotationStatus(db, sessionId, action, annotationIds, adminUid) {
  assertAnnotationIds(annotationIds);
  const deleting = action.startsWith("softDelete");
  const status = deleting ? "deleted" : "active";
  await commitBoardOp(db, sessionId, { action, adminUid }, async (tx, sessionRef, now) => {
    const loaded = await loadAnnotations(tx, sessionRef, annotationIds);
    return loaded.map((item) => {
      if (deleting && item.data.status === "deleted") {
        throw new HttpsError("failed-precondition", "Annotation is already deleted.");
      }
      if (!deleting && item.data.status === "active") {
        throw new HttpsError("failed-precondition", "Annotation is already active.");
      }
      const metadata = metadataOf(item.data);
      if (deleting) {
        metadata.opsDeletedAt = now;
        metadata.opsDeletedByUid = adminUid;
      } else {
        metadata.opsRestoredAt = now;
        metadata.opsRestoredByUid = adminUid;
      }
      return { ...item, next: { status, metadata } };
    });
  });
  return status;
}

function thermometerEndpointsOrReason(data) {
  if (data.type !== "thermometer") {
    return { reason: "Annotation is not a thermometer." };
  }
  const endpoints = parseThermometerEndpoints(
    typeof data.geometryJson === "string" ? data.geometryJson : "",
  );
  return endpoints ? { endpoints } : { reason: "Thermometer geometry is invalid." };
}

function recomputedThermometer(data, endpoints, { now, hide }, adminUid) {
  const { answer, hotterTowards } = computeThermometerAnswerFromHide(
    endpoints.pointA,
    endpoints.pointB,
    hide,
  );
  return {
    status: "active",
    metadata: {
      ...metadataOf(data),
      thermometerAnswer: answer,
      hotterTowards,
      opsRecomputedAt: now,
      opsRecomputedByUid: adminUid,
    },
  };
}

async function recomputeThermometerFromHide(db, sessionId, annotationId, adminUid) {
  const [item] = await commitBoardOp(
    db,
    sessionId,
    { action: "recomputeThermometerFromHide", adminUid },
    async (tx, sessionRef, now) => {
      const [loaded] = await loadAnnotations(tx, sessionRef, [annotationId]);
      const { endpoints, reason } = thermometerEndpointsOrReason(loaded.data);
      if (reason) throw new HttpsError("failed-precondition", reason);
      const hide = await loadConfirmedHideCenter(tx, sessionRef);
      if (!hide) {
        throw new HttpsError("failed-precondition", "No confirmed hiding zone center.");
      }
      return [
        { ...loaded, next: recomputedThermometer(loaded.data, endpoints, { now, hide }, adminUid) },
      ];
    },
  );
  return {
    ok: true,
    annotationId,
    status: "active",
    thermometerAnswer: item.next.metadata.thermometerAnswer,
    hotterTowards: item.next.metadata.hotterTowards,
  };
}

async function undoSessionOp(db, sessionId, opId, adminUid) {
  if (typeof opId !== "string" || opId.length === 0 || opId.includes("/")) {
    throw new HttpsError("invalid-argument", "opId is required.");
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const ops = sessionRef.collection("adminOps");
  const annotations = sessionRef.collection("annotations");

  return db.runTransaction(async (tx) => {
    const sessionSnap = await tx.get(sessionRef);
    const opRef = ops.doc(opId);
    const opSnap = await tx.get(opRef);
    if (!opSnap.exists) throw new HttpsError("not-found", "Intervention not found.");
    const op = { ...opSnap.data(), id: opId };
    const ids = undoTargetIds([op]);
    const snaps = [];
    for (const id of ids) {
      snaps.push(await tx.get(annotations.doc(id)));
    }
    const laterOps = ids.length === 0 ? [] : await loadLaterOps(tx, ops, op);
    const targets = undoTargetsFromSnapshots(ids, snaps);
    const { undoState, undoBlockedReason } = undoEligibility(op, {
      sessionResetAt: sessionSnap.data()?.sessionResetAt,
      targets,
      laterOps,
    });
    if (undoState !== "available") {
      const message =
        undoState === "none"
          ? "This intervention cannot be undone."
          : undoState === "undone"
            ? "This intervention was already undone."
            : undoBlockedReason;
      throw new HttpsError("failed-precondition", message);
    }

    const now = new Date().toISOString();
    const seq = nextAdminOpsSeq(sessionSnap);
    for (const entry of op.before) {
      const metadata = metadataOf(targets.get(entry.id));
      for (const field of ["thermometerAnswer", "hotterTowards"]) {
        if (entry[field] == null) delete metadata[field];
        else metadata[field] = entry[field];
      }
      metadata.opsUndoneAt = now;
      metadata.opsUndoneByUid = adminUid;
      tx.update(annotations.doc(entry.id), { status: entry.status, updatedAt: now, metadata });
    }
    tx.update(opRef, { undoneAt: now, undoneByUid: adminUid });
    tx.update(sessionRef, { adminOpsSeq: seq });
    tx.set(
      ops.doc(),
      buildBoardReceipt({
        action: "undo",
        byUid: adminUid,
        at: now,
        seq,
        before: op.after,
        after: op.before,
        summary: `${op.action} · ${op.before.length}`,
        undoOfOpId: opId,
      }),
    );
    return { ok: true, opId, annotationIds: op.before.map((entry) => entry.id) };
  });
}

export async function runSessionBoardOps(
  db,
  sessionId,
  action,
  annotationId,
  adminUid,
  annotationIds,
  opId,
) {
  await requireSession(db, sessionId);

  if (action === "listAnnotations") {
    return listAnnotations(db, sessionId);
  }
  if (action === "undoSessionOp") {
    return undoSessionOp(db, sessionId, opId, adminUid);
  }
  if (action === "softDeleteAnnotations" || action === "restoreAnnotations") {
    const status = await setAnnotationStatus(db, sessionId, action, annotationIds, adminUid);
    return { ok: true, annotationIds, status };
  }
  if (!annotationId) {
    throw new HttpsError("invalid-argument", "annotationId is required.");
  }
  if (action === "softDeleteAnnotation" || action === "restoreAnnotation") {
    const status = await setAnnotationStatus(db, sessionId, action, [annotationId], adminUid);
    return { ok: true, annotationId, status };
  }
  if (action === "recomputeThermometerFromHide") {
    return recomputeThermometerFromHide(db, sessionId, annotationId, adminUid);
  }
  throw new HttpsError("invalid-argument", "Invalid board ops action.");
}

export const adminSessionBoardOps = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const sessionId = typeof request.data?.sessionId === "string" ? request.data.sessionId : "";
    const action = typeof request.data?.action === "string" ? request.data.action : "";
    const annotationId =
      typeof request.data?.annotationId === "string" ? request.data.annotationId : "";

    if (!sessionId) {
      throw new HttpsError("invalid-argument", "sessionId is required.");
    }
    if (!VALID_ACTIONS.has(action)) {
      throw new HttpsError("invalid-argument", "Invalid board ops action.");
    }

    const db = getFirestore();
    return runSessionBoardOps(
      db,
      sessionId,
      action,
      annotationId,
      request.auth.uid,
      request.data?.annotationIds,
      request.data?.opId,
    );
  }),
);
