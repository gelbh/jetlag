import { logger } from "firebase-functions/logger";

export async function appendAdminOp(db, sessionId, op) {
  const doc = {
    kind: op.kind,
    action: op.action,
    at: typeof op.at === "string" ? op.at : new Date().toISOString(),
    byUid: op.byUid,
  };
  if (Array.isArray(op.annotationIds)) {
    doc.annotationIds = op.annotationIds;
  }
  if (typeof op.noticeId === "string") {
    doc.noticeId = op.noticeId;
  }
  if (typeof op.summary === "string") {
    doc.summary = op.summary;
  }
  try {
    await db.collection("sessions").doc(sessionId).collection("adminOps").add(doc);
  } catch (error) {
    // A log write must not roll back a mutate that already succeeded.
    logger.error("adminOps append failed", {
      sessionId,
      kind: op.kind,
      action: op.action,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}
