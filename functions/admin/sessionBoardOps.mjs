import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { haversineMeters } from "../session/castleSiege/haversine.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { appendAdminOp } from "./adminOpsLog.mjs";

const VALID_ACTIONS = new Set([
  "listAnnotations",
  "softDeleteAnnotation",
  "softDeleteAnnotations",
  "restoreAnnotation",
  "restoreAnnotations",
  "recomputeThermometerFromHide",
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

async function softDeleteAnnotation(db, sessionId, annotationId, adminUid) {
  const ref = db.collection("sessions").doc(sessionId).collection("annotations").doc(annotationId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Annotation not found.");
  }
  const data = snap.data() ?? {};
  if (data.status === "deleted") {
    throw new HttpsError("failed-precondition", "Annotation is already deleted.");
  }
  const now = new Date().toISOString();
  const metadata = {
    ...(data.metadata && typeof data.metadata === "object" ? data.metadata : {}),
    opsDeletedAt: now,
    opsDeletedByUid: adminUid,
  };
  await ref.update({ status: "deleted", updatedAt: now, metadata });
  return { ok: true, annotationId, status: "deleted" };
}

async function restoreAnnotation(db, sessionId, annotationId, adminUid) {
  const ref = db.collection("sessions").doc(sessionId).collection("annotations").doc(annotationId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Annotation not found.");
  }
  const data = snap.data() ?? {};
  if (data.status === "active") {
    throw new HttpsError("failed-precondition", "Annotation is already active.");
  }
  const now = new Date().toISOString();
  const metadata = {
    ...(data.metadata && typeof data.metadata === "object" ? data.metadata : {}),
    opsRestoredAt: now,
    opsRestoredByUid: adminUid,
  };
  await ref.update({ status: "active", updatedAt: now, metadata });
  return { ok: true, annotationId, status: "active" };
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

async function bulkSetAnnotationStatus(db, sessionId, action, annotationIds, adminUid) {
  assertAnnotationIds(annotationIds);
  const deleting = action === "softDeleteAnnotations";
  const loaded = [];
  for (const annotationId of annotationIds) {
    const ref = db
      .collection("sessions")
      .doc(sessionId)
      .collection("annotations")
      .doc(annotationId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw new HttpsError("not-found", "Annotation not found.");
    }
    const data = snap.data() ?? {};
    if (deleting && data.status === "deleted") {
      throw new HttpsError("failed-precondition", "Annotation is already deleted.");
    }
    if (!deleting && data.status === "active") {
      throw new HttpsError("failed-precondition", "Annotation is already active.");
    }
    loaded.push({ ref, data });
  }

  const now = new Date().toISOString();
  const nextStatus = deleting ? "deleted" : "active";
  const batch = db.batch();
  for (const item of loaded) {
    const metadata = {
      ...(item.data.metadata && typeof item.data.metadata === "object" ? item.data.metadata : {}),
    };
    if (deleting) {
      metadata.opsDeletedAt = now;
      metadata.opsDeletedByUid = adminUid;
    } else {
      metadata.opsRestoredAt = now;
      metadata.opsRestoredByUid = adminUid;
    }
    batch.update(item.ref, { status: nextStatus, updatedAt: now, metadata });
  }
  await batch.commit();
  return { ok: true, annotationIds, status: nextStatus };
}

async function loadConfirmedHideCenter(db, sessionId) {
  const snapshot = await db.collection("sessions").doc(sessionId).collection("hidingZones").get();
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

async function recomputeThermometerFromHide(db, sessionId, annotationId, adminUid) {
  const ref = db.collection("sessions").doc(sessionId).collection("annotations").doc(annotationId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Annotation not found.");
  }
  const data = snap.data() ?? {};
  if (data.type !== "thermometer") {
    throw new HttpsError("failed-precondition", "Annotation is not a thermometer.");
  }
  const endpoints = parseThermometerEndpoints(
    typeof data.geometryJson === "string" ? data.geometryJson : "",
  );
  if (!endpoints) {
    throw new HttpsError("failed-precondition", "Thermometer geometry is invalid.");
  }
  const hide = await loadConfirmedHideCenter(db, sessionId);
  if (!hide) {
    throw new HttpsError("failed-precondition", "No confirmed hiding zone center.");
  }
  const { answer, hotterTowards } = computeThermometerAnswerFromHide(
    endpoints.pointA,
    endpoints.pointB,
    hide,
  );
  const now = new Date().toISOString();
  const metadata = {
    ...(data.metadata && typeof data.metadata === "object" ? data.metadata : {}),
    thermometerAnswer: answer,
    hotterTowards,
    opsRecomputedAt: now,
    opsRecomputedByUid: adminUid,
  };
  await ref.update({
    status: "active",
    updatedAt: now,
    metadata,
  });
  return {
    ok: true,
    annotationId,
    status: "active",
    thermometerAnswer: answer,
    hotterTowards,
  };
}

export async function runSessionBoardOps(
  db,
  sessionId,
  action,
  annotationId,
  adminUid,
  annotationIds,
) {
  await requireSession(db, sessionId);

  if (action === "listAnnotations") {
    return listAnnotations(db, sessionId);
  }

  let result;
  if (action === "softDeleteAnnotations" || action === "restoreAnnotations") {
    result = await bulkSetAnnotationStatus(db, sessionId, action, annotationIds, adminUid);
  } else if (!annotationId) {
    throw new HttpsError("invalid-argument", "annotationId is required.");
  } else if (action === "softDeleteAnnotation") {
    result = await softDeleteAnnotation(db, sessionId, annotationId, adminUid);
  } else if (action === "restoreAnnotation") {
    result = await restoreAnnotation(db, sessionId, annotationId, adminUid);
  } else if (action === "recomputeThermometerFromHide") {
    result = await recomputeThermometerFromHide(db, sessionId, annotationId, adminUid);
  } else {
    throw new HttpsError("invalid-argument", "Invalid board ops action.");
  }

  const loggedIds = Array.isArray(result.annotationIds)
    ? result.annotationIds
    : [result.annotationId];
  await appendAdminOp(db, sessionId, {
    kind: "board",
    action,
    byUid: adminUid,
    annotationIds: loggedIds,
  });
  return result;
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
    );
  }),
);
