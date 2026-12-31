import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { undoEligibility, undoTargetIds, undoTargetsFromSnapshots } from "./adminOpsLog.mjs";
import { loadLaterOps } from "./sessionBoardOps.mjs";

const ADMIN_OPS_PAGE = 30;

export async function listSessionOps(db, sessionId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const opsCol = sessionRef.collection("adminOps");
  const snap = await opsCol.orderBy("at", "desc").limit(ADMIN_OPS_PAGE).get();
  const ops = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

  const ids = undoTargetIds(ops);
  let targets = new Map();
  let sessionResetAt;
  const laterOpsById = new Map();
  if (ids.length > 0) {
    const annotations = sessionRef.collection("annotations");
    const [sessionSnap, ...snaps] = await db.getAll(
      sessionRef,
      ...ids.map((id) => annotations.doc(id)),
    );
    sessionResetAt = sessionSnap.data()?.sessionResetAt;
    targets = undoTargetsFromSnapshots(ids, snaps);
    const reader = { get: (query) => query.get() };
    for (const op of ops) {
      if (undoTargetIds([op]).length === 0) continue;
      laterOpsById.set(op.id, await loadLaterOps(reader, opsCol, op));
    }
  }

  return {
    ops: ops.map((op) => ({
      ...op,
      ...undoEligibility(op, {
        sessionResetAt,
        targets,
        laterOps: laterOpsById.get(op.id) ?? [],
      }),
    })),
  };
}

export const adminListSessionOps = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const sessionId = typeof request.data?.sessionId === "string" ? request.data.sessionId : "";
    if (!sessionId) {
      throw new HttpsError("invalid-argument", "sessionId is required.");
    }

    return listSessionOps(getFirestore(), sessionId);
  }),
);
