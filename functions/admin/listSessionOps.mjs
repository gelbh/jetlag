import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { undoEligibility, undoTargetIds, undoTargetsFromSnapshots } from "./adminOpsLog.mjs";

const ADMIN_OPS_PAGE = 30;

export async function listSessionOps(db, sessionId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const snap = await sessionRef
    .collection("adminOps")
    .orderBy("at", "desc")
    .limit(ADMIN_OPS_PAGE)
    .get();
  const ops = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

  const ids = undoTargetIds(ops);
  let targets = new Map();
  let sessionResetAt;
  if (ids.length > 0) {
    const annotations = sessionRef.collection("annotations");
    const [sessionSnap, ...snaps] = await db.getAll(
      sessionRef,
      ...ids.map((id) => annotations.doc(id)),
    );
    sessionResetAt = sessionSnap.data()?.sessionResetAt;
    targets = undoTargetsFromSnapshots(ids, snaps);
  }

  return {
    ops: ops.map((op) => ({
      ...op,
      ...undoEligibility(op, { sessionResetAt, targets, laterOps: ops }),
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
