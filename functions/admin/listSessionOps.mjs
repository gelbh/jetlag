import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";

const ADMIN_OPS_PAGE = 30;

export async function listSessionOps(db, sessionId) {
  const snap = await db
    .collection("sessions")
    .doc(sessionId)
    .collection("adminOps")
    .orderBy("at", "desc")
    .limit(ADMIN_OPS_PAGE)
    .get();
  return {
    ops: snap.docs.map((doc) => ({ ...doc.data(), id: doc.id })),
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
