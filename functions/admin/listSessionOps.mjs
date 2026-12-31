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
  let laterOps = [];
  if (ids.length > 0) {
    const annotations = sessionRef.collection("annotations");
    const [sessionSnap, ...snaps] = await db.getAll(
      sessionRef,
      ...ids.map((id) => annotations.doc(id)),
    );
    sessionResetAt = sessionSnap.data()?.sessionResetAt;
    targets = undoTargetsFromSnapshots(ids, snaps);
    const undoableOps = ops.filter((op) => undoTargetIds([op]).length > 0);
    let minAt = undoableOps[0].at;
    let minSeq;
    for (const op of undoableOps) {
      if (op.at < minAt) minAt = op.at;
      if (typeof op.seq === "number" && (minSeq === undefined || op.seq < minSeq)) {
        minSeq = op.seq;
      }
    }
    laterOps = await loadLaterOps(
      { get: (query) => query.get() },
      opsCol,
      minSeq === undefined ? { at: minAt } : { at: minAt, seq: minSeq },
    );
  }

  return {
    ops: ops.map((op) => ({
      ...op,
      ...undoEligibility(op, {
        sessionResetAt,
        targets,
        laterOps,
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
