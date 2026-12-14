const CURSOR_DOC_ID = "fixCaseSchedulerCursors";

export function emptyFixCasePollCursors() {
  return { codeFamilyRotate: 0 };
}

function normalizeCursor(value) {
  if (!value || typeof value !== "object") {
    return null;
  }
  if (typeof value.docId !== "string" || !value.docId) {
    return null;
  }
  return { updatedAt: value.updatedAt ?? "", docId: value.docId };
}

function cursorRef(db) {
  if (typeof db?.collection !== "function") {
    return null;
  }
  const collection = db.collection("ops");
  if (!collection || typeof collection.doc !== "function") {
    return null;
  }
  return collection.doc(CURSOR_DOC_ID);
}

export async function readFixCasePollCursors(db) {
  const empty = emptyFixCasePollCursors();
  const ref = cursorRef(db);
  if (!ref || typeof ref.get !== "function") {
    return empty;
  }
  try {
    const snap = await ref.get();
    if (!snap?.exists) {
      return empty;
    }
    const data = typeof snap.data === "function" ? (snap.data() ?? {}) : {};
    const cursors = {
      codeFamilyRotate: Number.isInteger(data.codeFamilyRotate) ? data.codeFamilyRotate : 0,
    };
    for (const [key, value] of Object.entries(data)) {
      if (key === "codeFamilyRotate") {
        continue;
      }
      cursors[key] = normalizeCursor(value);
    }
    return cursors;
  } catch {
    return empty;
  }
}

export async function writeFixCasePollCursors(db, cursors) {
  const ref = cursorRef(db);
  if (!ref || typeof ref.set !== "function") {
    return;
  }
  await ref.set(cursors, { merge: true });
}

export function applyPageCursor(cursors, queryKey, page) {
  if (page?.truncated && page.nextCursor) {
    cursors[queryKey] = page.nextCursor;
    return true;
  }
  cursors[queryKey] = null;
  return false;
}

export function warnPollTruncation(queryKey, cursor) {
  console.warn("[fixCasePoll] query truncated", queryKey, cursor);
}
