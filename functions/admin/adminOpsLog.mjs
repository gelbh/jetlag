import { createHash } from "node:crypto";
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

export function boardState(id, data) {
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

export function buildBoardReceipt({ action, byUid, at, seq, before, after, summary, undoOfOpId }) {
  const doc = {
    kind: "board",
    action,
    at,
    byUid,
    annotationIds: before.map((entry) => entry.id),
    before,
    after,
  };
  if (typeof seq === "number") doc.seq = seq;
  if (summary) doc.summary = summary;
  if (undoOfOpId) doc.undoOfOpId = undoOfOpId;
  return doc;
}

function hasUndoableReceipt(op) {
  return (
    op.kind === "board" &&
    op.action !== "undo" &&
    !op.undoOfOpId &&
    Array.isArray(op.before) &&
    Array.isArray(op.after) &&
    op.before.length > 0 &&
    op.before.length === op.after.length
  );
}

function sameState(left, right) {
  return (
    left.status === right.status &&
    left.thermometerAnswer === right.thermometerAnswer &&
    left.hotterTowards === right.hotterTowards &&
    left.geometryDigest === right.geometryDigest
  );
}

function isLaterBoardOp(later, op) {
  if (typeof later.seq === "number" && typeof op.seq === "number") {
    return later.seq > op.seq;
  }
  return !(later.at < op.at);
}

function undoBlocker(op, { sessionResetAt, targets, laterOps }) {
  if (typeof sessionResetAt === "string" && sessionResetAt >= op.at) {
    return "The board was reset after this action.";
  }
  for (const expected of op.after) {
    const data = targets.get(expected.id);
    if (!data) return `Annotation ${expected.id} no longer exists.`;
    if (!sameState(boardState(expected.id, data), expected)) {
      return `Annotation ${expected.id} changed after this action.`;
    }
  }
  const ids = new Set(op.after.map((entry) => entry.id));
  for (const later of laterOps) {
    if (later.id === op.id || later.kind !== "board" || !isLaterBoardOp(later, op)) continue;
    if (later.undoneAt || later.action === "undo") continue;
    const shared = (later.annotationIds ?? []).find((id) => ids.has(id));
    if (shared) return `Annotation ${shared} has a later board action.`;
  }
  return null;
}

export function undoTargetIds(ops) {
  const ids = [];
  const seen = new Set();
  for (const op of ops) {
    if (!hasUndoableReceipt(op) || op.undoneAt) continue;
    for (const { id } of op.after) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function undoTargetsFromSnapshots(ids, snapshots) {
  const targets = new Map();
  snapshots.forEach((snap, index) => {
    targets.set(ids[index], snap.exists ? (snap.data() ?? {}) : null);
  });
  return targets;
}

export function undoEligibility(op, { sessionResetAt, targets, laterOps }) {
  if (!hasUndoableReceipt(op)) return { undoState: "none" };
  if (op.undoneAt) return { undoState: "undone" };
  const undoBlockedReason = undoBlocker(op, { sessionResetAt, targets, laterOps });
  if (undoBlockedReason) return { undoState: "stale", undoBlockedReason };
  return { undoState: "available" };
}
