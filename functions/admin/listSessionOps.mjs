import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { isUndoableOp, undoBlocker } from "./adminOpsLog.mjs";

const ADMIN_OPS_PAGE = 30;

export async function listSessionOps(db, sessionId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const snap = await sessionRef
    .collection("adminOps")
    .orderBy("at", "desc")
    .limit(ADMIN_OPS_PAGE)
    .get();
  const ops = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

  const candidates = ops.filter((op) => isUndoableOp(op) && !op.undoneAt);
  const targets = new Map();
  let sessionResetAt;
  if (candidates.length > 0) {
    const ids = [...new Set(candidates.flatMap((op) => op.after.map((entry) => entry.id)))];
    const annotations = sessionRef.collection("annotations");
    const [sessionSnap, ...snaps] = await db.getAll(
      sessionRef,
      ...ids.map((id) => annotations.doc(id)),
    );
    sessionResetAt = sessionSnap.data()?.sessionResetAt;
    snaps.forEach((target, index) => {
      targets.set(ids[index], target.exists ? (target.data() ?? {}) : null);
    });
  }

  return {
    ops: ops.map((op) => {
      if (!isUndoableOp(op)) return { ...op, undoState: "none" };
      if (op.undoneAt) return { ...op, undoState: "undone" };
      const blocker = undoBlocker(op, { sessionResetAt, targets, laterOps: ops });
      return blocker
        ? { ...op, undoState: "stale", undoBlockedReason: blocker }
        : { ...op, undoState: "available" };
    }),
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
