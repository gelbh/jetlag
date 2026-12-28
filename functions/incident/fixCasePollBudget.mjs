export const FIX_CASE_POLL_MAX_ITEMS = 50;
export const FIX_CASE_POLL_PAGE_SIZE = 50;
export const FIX_CASE_POLL_MAX_MS = 45_000;
export const FIX_CASE_POLL_MAX_PAGES = 50;

export const FIX_CASE_CODE_FAMILY_KEYS = [
  "codePhase:code_running",
  "codePhase:live_running",
  "codePhase:live_done",
  "codePhase:code_pr_open",
  "orphan",
  "effects",
];

function clockMs(now) {
  const value = now();
  return value instanceof Date ? value.getTime() : Number(value);
}

function cursorFromRow(row) {
  if (row?.cursor && typeof row.cursor === "object") {
    return {
      updatedAt: row.cursor.updatedAt ?? "",
      docId: row.cursor.docId ?? row.id ?? "",
    };
  }
  const data = row?.data && typeof row.data === "object" ? row.data : {};
  const fixUpdated = data.fixCase?.updatedAt;
  const updatedAt =
    typeof fixUpdated === "string"
      ? fixUpdated
      : typeof data.updatedAt === "string"
        ? data.updatedAt
        : "";
  return { updatedAt, docId: row?.id ?? "" };
}

export function createFixCasePollBudget({
  maxItems = FIX_CASE_POLL_MAX_ITEMS,
  maxMs = FIX_CASE_POLL_MAX_MS,
  now,
}) {
  const startedAt = now();
  const liveItems = Math.floor(maxItems / 2);
  const codeItems = maxItems - liveItems;
  return {
    startedAt,
    maxMs,
    maxItems,
    live: { maxItems: liveItems, itemsUsed: 0, startedAt, maxMs },
    code: { maxItems: codeItems, itemsUsed: 0, startedAt, maxMs },
  };
}

export function ensureFixCasePollBudget(deps = {}) {
  if (deps.pollBudget) {
    return deps.pollBudget;
  }
  const clock = deps.now ?? (() => new Date());
  return createFixCasePollBudget({
    maxItems: typeof deps.pollMaxItems === "number" ? deps.pollMaxItems : FIX_CASE_POLL_MAX_ITEMS,
    maxMs: typeof deps.pollMaxMs === "number" ? deps.pollMaxMs : FIX_CASE_POLL_MAX_MS,
    now: () => clockMs(clock),
  });
}

export function pollClock(deps = {}) {
  const clock = deps.now ?? (() => new Date());
  return () => clockMs(clock);
}

export async function pageIncidentQuery({
  runQueryPage,
  pageSize = FIX_CASE_POLL_PAGE_SIZE,
  maxPages = FIX_CASE_POLL_MAX_PAGES,
  maxMs,
  now = () => Date.now(),
  budget,
  cursor = null,
}) {
  const rows = [];
  const startedAt = budget?.startedAt ?? clockMs(now);
  const limitMs = maxMs ?? budget?.maxMs ?? Number.POSITIVE_INFINITY;
  const itemCap = budget?.maxItems ?? Number.POSITIVE_INFINITY;
  let itemsUsed = budget?.itemsUsed ?? 0;
  let pageCursor = cursor ?? null;
  let nextCursor = cursor ?? null;
  let truncated = false;

  for (let page = 0; page < maxPages; page += 1) {
    if (clockMs(now) - startedAt >= limitMs) {
      truncated = true;
      nextCursor = pageCursor;
      break;
    }
    const remaining = itemCap - itemsUsed;
    if (remaining <= 0) {
      truncated = true;
      nextCursor = pageCursor;
      break;
    }
    const take = Math.min(pageSize, remaining);
    const pageRows = await runQueryPage(pageCursor, take);
    const list = Array.isArray(pageRows) ? pageRows : [];
    if (list.length === 0) {
      truncated = false;
      nextCursor = null;
      break;
    }
    rows.push(...list);
    itemsUsed += list.length;
    const advanced = cursorFromRow(list[list.length - 1]);
    pageCursor = advanced;
    nextCursor = advanced;
    if (list.length < take) {
      truncated = false;
      nextCursor = null;
      break;
    }
    if (itemsUsed >= itemCap || page + 1 >= maxPages) {
      truncated = true;
      nextCursor = advanced;
      break;
    }
  }

  if (budget) {
    budget.itemsUsed = itemsUsed;
  }
  return { rows, truncated, budget, nextCursor };
}

function readOrderValue(data, orderField) {
  const raw = orderField
    .split(".")
    .reduce((acc, key) => (acc == null ? undefined : acc[key]), data);
  if (typeof raw === "string") {
    return raw;
  }
  return raw == null ? "" : String(raw);
}

export async function queryIncidentPage(
  db,
  { whereField, whereOp, whereValue, orderField, cursor, pageSize },
) {
  if (typeof db?.collection !== "function") {
    return [];
  }
  const collection = db.collection("incidents");
  if (!collection || typeof collection.where !== "function") {
    return [];
  }
  let query = collection.where(whereField, whereOp, whereValue);
  if (!query) {
    return [];
  }
  const canPage = typeof query.orderBy === "function";
  if (!canPage && cursor) {
    return [];
  }
  if (canPage) {
    query = query.orderBy(orderField);
    if (query && typeof query.orderBy === "function") {
      query = query.orderBy("__name__");
    }
    if (cursor && typeof query.startAfter === "function") {
      query = query.startAfter(cursor.updatedAt, cursor.docId);
    }
  }
  if (query && typeof query.limit === "function") {
    query = query.limit(pageSize);
  }
  if (!query || typeof query.get !== "function") {
    return [];
  }
  const snap = await query.get();
  const docs = Array.isArray(snap?.docs) ? snap.docs : [];
  return docs.slice(0, pageSize).map((doc) => {
    const data = typeof doc.data === "function" ? (doc.data() ?? {}) : {};
    return {
      id: doc.id,
      data,
      cursor: { updatedAt: readOrderValue(data, orderField), docId: doc.id },
    };
  });
}
