import { randomUUID } from "node:crypto";
import { readFixCase, transitionFixCase } from "./fixCase.mjs";
import { cannedFixCaseLiveSummary } from "./fixCaseHandoff.mjs";
import { maybeEnqueueFixCaseCode } from "./fixCaseOrchestrator.mjs";
import {
  ensureFixCasePollBudget,
  FIX_CASE_POLL_PAGE_SIZE,
  pageIncidentQuery,
  pollClock,
  queryIncidentPage,
} from "./fixCasePollBudget.mjs";
import {
  applyPageCursor,
  readFixCasePollCursors,
  warnPollTruncation,
  writeFixCasePollCursors,
} from "./fixCasePollCursors.mjs";
import { getSessionOpsRun } from "./sessionOpsCursorAgent.mjs";
import { appendSupportThreadMessage, SUPPORT_AGENT_WORKING_TEXT } from "./sessionOpsThread.mjs";

export const SESSION_OPS_RUN_TERMINAL = new Set(["FINISHED", "ERROR", "CANCELLED", "EXPIRED"]);

export const SESSION_OPS_RUN_FAILURE_TEXT =
  "I could not finish that request. Please try again in a moment.";

/** Release stuck working runs after this age (default 15 minutes). */
export const SESSION_OPS_RUN_MAX_AGE_MS = 15 * 60 * 1000;

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

/**
 * @param {unknown} status
 */
export function isSessionOpsRunTerminal(status) {
  return typeof status === "string" && SESSION_OPS_RUN_TERMINAL.has(status);
}

/**
 * @param {object} run
 * @param {() => Date} now
 * @param {number} maxAgeMs
 */
export function isSessionOpsRunExpired(run, now, maxAgeMs = SESSION_OPS_RUN_MAX_AGE_MS) {
  const startedAt = typeof run?.startedAt === "string" ? Date.parse(run.startedAt) : NaN;
  if (Number.isNaN(startedAt)) {
    return false;
  }
  return now().getTime() - startedAt >= maxAgeMs;
}

/**
 * Transactionally claim an active run for finalize (working|running → finalizing).
 * Refuses if runId no longer matches or status is no longer active.
 *
 * @param db
 * @param {string} incidentId
 * @param {string} runId
 * @param {() => Date} now
 * @param {{ runTransaction?: Function }} [deps]
 */
export async function claimSessionOpsRunFinalize(db, incidentId, runId, now, deps = {}) {
  const runTransaction = deps.runTransaction ?? ((fn) => db.runTransaction(fn));
  const ref = db.collection("incidents").doc(incidentId);

  return runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) {
      return { ok: false, reason: "missing_incident" };
    }
    const data = snap.data() ?? {};
    const run =
      data.supportAgentRun && typeof data.supportAgentRun === "object"
        ? data.supportAgentRun
        : null;
    if (!run) {
      return { ok: false, reason: "no_run" };
    }
    if (typeof run.runId !== "string" || run.runId !== runId) {
      return { ok: false, reason: "stale_run" };
    }
    const status = typeof run.status === "string" ? run.status : "";
    if (status !== "working" && status !== "running") {
      return { ok: false, reason: "not_active", status };
    }
    const nextRun = {
      ...run,
      status: "finalizing",
      claimedAt: now().toISOString(),
    };
    transaction.set(
      ref,
      {
        supportAgentRun: nextRun,
        updatedAt: now().toISOString(),
      },
      { merge: true },
    );
    return { ok: true, run: nextRun, incident: data };
  });
}

/**
 * @param db
 * @param {string} incidentId
 * @param {string} workingMessageId
 * @param {string} text
 */
async function clearWorkingPlaceholder(db, incidentId, workingMessageId, text) {
  if (!workingMessageId) {
    return;
  }
  const patch = {
    working: false,
    superseded: true,
    text,
  };
  try {
    await db
      .collection("incidents")
      .doc(incidentId)
      .collection("threads")
      .doc("support")
      .collection("messages")
      .doc(workingMessageId)
      .set(patch, { merge: true });
  } catch {
    // Best-effort.
  }
  try {
    await db
      .collection("incidents")
      .doc(incidentId)
      .collection("messages")
      .doc(workingMessageId)
      .set(patch, { merge: true });
  } catch {
    // Desk mirror may be absent.
  }
}

/**
 * Finalize one incident supportAgentRun if the Cursor run is terminal (or aged out).
 *
 * @param db
 * @param incidentId {string}
 * @param incident {Record<string, unknown>}
 * @param deps {{
 *   apiKey: string,
 *   getRun?: typeof getSessionOpsRun,
 *   fetch?: typeof fetch,
 *   now?: () => Date,
 *   generateId?: () => string,
 *   appendSupportMessage?: Function,
 *   runTransaction?: Function,
 *   maxAgeMs?: number,
 * }}
 */
export async function finalizeSessionOpsRunIfReady(db, incidentId, incident, deps) {
  const run =
    incident?.supportAgentRun && typeof incident.supportAgentRun === "object"
      ? incident.supportAgentRun
      : null;
  if (!run) {
    return { handled: false, reason: "no_run" };
  }
  const status = typeof run.status === "string" ? run.status : "";
  if (status !== "working" && status !== "running") {
    return { handled: false, reason: "not_active" };
  }

  const agentId =
    typeof run.agentId === "string" && run.agentId
      ? run.agentId
      : typeof incident.cursorAgentId === "string"
        ? incident.cursorAgentId
        : "";
  const runId = typeof run.runId === "string" ? run.runId : "";
  const apiKey = typeof deps.apiKey === "string" ? deps.apiKey.trim() : "";
  if (!agentId || !runId || !apiKey) {
    return { handled: false, reason: "misconfigured" };
  }

  const now = deps.now ?? (() => new Date());
  const maxAgeMs =
    typeof deps.maxAgeMs === "number" && deps.maxAgeMs > 0
      ? deps.maxAgeMs
      : SESSION_OPS_RUN_MAX_AGE_MS;
  const agedOut = isSessionOpsRunExpired(run, now, maxAgeMs);

  const getRun = deps.getRun ?? getSessionOpsRun;
  let snapshot = { status: "RUNNING", text: null };
  try {
    snapshot = await getRun({ apiKey, agentId, runId }, { fetch: deps.fetch });
  } catch (error) {
    if (!agedOut) {
      throw error;
    }
    snapshot = { status: "ERROR", text: null };
  }

  if (!isSessionOpsRunTerminal(snapshot.status) && !agedOut) {
    return { handled: false, reason: "still_running", status: snapshot.status };
  }

  const claimed = await claimSessionOpsRunFinalize(db, incidentId, runId, now, deps);
  if (!claimed.ok) {
    return { handled: false, reason: claimed.reason ?? "claim_failed" };
  }

  const claimedRun = claimed.run;
  const generateId = deps.generateId ?? (() => randomUUID());
  const appendMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, generateId));

  const succeeded =
    snapshot.status === "FINISHED" &&
    !agedOut &&
    typeof snapshot.text === "string" &&
    snapshot.text.trim().length > 0;
  const assistantText =
    succeeded && typeof snapshot.text === "string" && snapshot.text.trim()
      ? snapshot.text.trim()
      : SESSION_OPS_RUN_FAILURE_TEXT;

  const kind = assistantText.includes("?") ? "question" : "status";
  const appended = await appendMessage({
    sender: "ops_agent",
    senderUid: null,
    kind,
    text: assistantText,
    visibility: "support",
    working: false,
    createdAt: now().toISOString(),
    runId,
    runStatus: agedOut ? "EXPIRED" : snapshot.status,
  });

  const workingMessageId =
    typeof claimedRun.workingMessageId === "string" ? claimedRun.workingMessageId : "";
  await clearWorkingPlaceholder(db, incidentId, workingMessageId, SUPPORT_AGENT_WORKING_TEXT);

  // Re-check runId inside the write so a newer CODE launch is not overwritten.
  const finishedAt = now().toISOString();
  const ref = db.collection("incidents").doc(incidentId);
  const buildFinished = (data) => {
    const freshRun =
      data?.supportAgentRun && typeof data.supportAgentRun === "object"
        ? data.supportAgentRun
        : null;
    if (
      !freshRun ||
      typeof freshRun.runId !== "string" ||
      freshRun.runId !== runId ||
      freshRun.status !== "finalizing"
    ) {
      return null;
    }
    const patch = {
      supportAgentRun: {
        ...claimedRun,
        status: succeeded ? "finished" : "failed",
        finishedAt,
        terminalStatus: agedOut ? "EXPIRED" : snapshot.status,
        assistantMessageId: appended?.messageId ?? null,
      },
      updatedAt: finishedAt,
    };
    if (succeeded && wantsDurableHandoff(data)) {
      patch.fixCase = {
        ...readFixCase(data),
        pendingEnqueue: true,
        pendingEnqueueRunId: runId,
        updatedAt: finishedAt,
      };
    }
    return { patch, fresh: { ...data, ...patch } };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  let committed = null;
  if (typeof runTransaction !== "function") {
    const freshSnap = await ref.get();
    committed = buildFinished(freshSnap.exists ? (freshSnap.data() ?? {}) : {});
    if (committed) {
      await ref.set(committed.patch, { merge: true });
    }
  } else {
    committed = await runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const built = buildFinished(snap?.exists ? (snap.data() ?? {}) : {});
      if (!built) {
        return null;
      }
      await tx.set(ref, built.patch, { merge: true });
      return built;
    });
  }
  if (!committed) {
    return {
      handled: false,
      reason: "stale_run",
      assistantMessageId: appended?.messageId ?? null,
    };
  }
  const fresh = committed.fresh;

  if (succeeded) {
    await recordLiveFinishedFixCase(db, incidentId, incident, fresh, {
      ...deps,
      runId,
      agentId,
      assistantText,
      appendMessage,
      now,
      generateId,
    });
  } else {
    await recordLiveUnfinishedFixCase(db, incidentId, incident, fresh, now, runId, deps);
  }

  return {
    handled: true,
    status: agedOut ? "EXPIRED" : snapshot.status,
    assistantMessageId: appended?.messageId ?? null,
  };
}

function wantsDurableHandoff(incident) {
  const fixCase = readFixCase(incident);
  return fixCase.pendingDurable === true || incident?.triage?.outcome === "agent";
}

function resolveRunTransaction(db, deps) {
  if (typeof deps?.runTransaction === "function") {
    return deps.runTransaction;
  }
  if (typeof db?.runTransaction === "function") {
    return (fn) => db.runTransaction(fn);
  }
  return null;
}

function runStillOwnsSlot(data, runId) {
  if (!runId) {
    return true;
  }
  const run =
    data?.supportAgentRun && typeof data.supportAgentRun === "object" ? data.supportAgentRun : null;
  if (!run || typeof run.runId !== "string") {
    return false;
  }
  return run.runId === runId;
}

function handoffStillOwns(data, runId) {
  if (runStillOwnsSlot(data, runId)) {
    return true;
  }
  const fixCase = readFixCase(data);
  return fixCase.pendingEnqueue === true && nonEmpty(fixCase.pendingEnqueueRunId) === runId;
}

function hotfixEnqueueFailed(result) {
  if (!result || result.enqueued === true) {
    return false;
  }
  const code = typeof result.code === "string" ? result.code : "";
  if (code.startsWith("CURSOR_HOTFIX_")) {
    return true;
  }
  return result.phase === "blocked";
}

function handoffSettled(result) {
  if (!result || typeof result !== "object") {
    return false;
  }
  if (result.enqueued === true || result.skipped === "not_durable") {
    return true;
  }
  if (result.reason === "already_launched" && result.phase === "deduping") {
    return false;
  }
  if (result.reason === "already_launched") {
    return true;
  }
  return (
    result.phase === "blocked" ||
    result.phase === "already_fixed" ||
    result.phase === "code_pr_open" ||
    result.phase === "code_running" ||
    result.phase === "closed"
  );
}

async function recordLiveUnfinishedFixCase(db, incidentId, incident, fresh, now, runId, deps = {}) {
  const ref = db.collection("incidents").doc(incidentId);
  const blockedFrom = (data) => {
    if (!runStillOwnsSlot(data, runId)) {
      return null;
    }
    const storedFix =
      data?.fixCase && typeof data.fixCase === "object"
        ? data.fixCase
        : fresh?.fixCase && typeof fresh.fixCase === "object"
          ? fresh.fixCase
          : incident?.fixCase;
    const current = readFixCase({ fixCase: storedFix });
    if (current.pendingEnqueue === true) {
      return null;
    }
    if (current.phase !== "live_running" || nonEmpty(current.codeAgentId)) {
      return null;
    }
    const blocked = transitionFixCase(current, { type: "blocked" });
    const updatedAt = now().toISOString();
    return {
      ...(blocked.ok ? blocked.next : { ...current, phase: "blocked" }),
      blockReason: "live_run_failed",
      updatedAt,
    };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  if (typeof runTransaction !== "function") {
    const fixCase = blockedFrom(fresh);
    if (!fixCase) {
      return;
    }
    await ref.set({ fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
    return;
  }
  await runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap?.exists ? (snap.data() ?? {}) : {};
    const fixCase = blockedFrom(data);
    if (!fixCase) {
      return;
    }
    await tx.set(ref, { fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
  });
}

function liveDoneFrom(data, incident, agentId, now) {
  const storedFix =
    data?.fixCase && typeof data.fixCase === "object" ? data.fixCase : incident?.fixCase;
  const current = readFixCase({ fixCase: storedFix });
  let nextFix = current;
  if (current.phase === "live_running") {
    const finished = transitionFixCase(current, { type: "live_finished" });
    if (finished.ok) {
      nextFix = finished.next;
    }
  } else if (current.phase === "idle" || current.phase === "blocked") {
    nextFix = { ...current, phase: "live_done" };
  }
  const liveAgentId =
    (typeof nextFix.liveAgentId === "string" && nextFix.liveAgentId) ||
    agentId ||
    (typeof incident?.cursorAgentId === "string" ? incident.cursorAgentId : "") ||
    null;
  return {
    ...nextFix,
    liveAgentId: liveAgentId || null,
    updatedAt: now().toISOString(),
  };
}

async function clearPendingEnqueue(db, incidentId, runId, now, deps) {
  const ref = db.collection("incidents").doc(incidentId);
  const nextFix = (data) => {
    const fixCase = readFixCase(data);
    if (fixCase.pendingEnqueue !== true) {
      return null;
    }
    const pendingRun = nonEmpty(fixCase.pendingEnqueueRunId);
    if (pendingRun) {
      if (pendingRun !== runId) {
        return null;
      }
    } else if (!runStillOwnsSlot(data, runId)) {
      return null;
    }
    const updatedAt = now().toISOString();
    return { ...fixCase, pendingEnqueue: false, pendingEnqueueRunId: null, updatedAt };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  if (typeof runTransaction !== "function") {
    const snap = await ref.get();
    const fixCase = nextFix(snap.exists ? (snap.data() ?? {}) : {});
    if (!fixCase) {
      return;
    }
    await ref.set({ fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
    return;
  }
  await runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const fixCase = nextFix(snap?.exists ? (snap.data() ?? {}) : {});
    if (!fixCase) {
      return;
    }
    await tx.set(ref, { fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
  });
}

async function ensureBlockedFixCase(db, incidentId, runId, fallback, now, appendMessage, deps) {
  const ref = db.collection("incidents").doc(incidentId);
  const decide = (data) => {
    if (!runStillOwnsSlot(data, runId)) {
      return { action: "skip", persisted: false };
    }
    const current = readFixCase(
      data?.fixCase && typeof data.fixCase === "object" ? data : { fixCase: fallback },
    );
    if (
      current.phase === "blocked" ||
      current.phase === "code_running" ||
      current.phase === "code_pr_open" ||
      current.phase === "already_fixed" ||
      nonEmpty(current.codeAgentId)
    ) {
      return { action: "noop", persisted: true };
    }
    const blocked = transitionFixCase(current, { type: "blocked" });
    const updatedAt = now().toISOString();
    return {
      action: "block",
      persisted: true,
      fixCase: {
        ...(blocked.ok ? blocked.next : { ...current, phase: "blocked" }),
        pendingEnqueue: false,
        updatedAt,
      },
    };
  };
  const runTransaction = resolveRunTransaction(db, deps);
  let decision;
  if (typeof runTransaction !== "function") {
    const snap = await ref.get();
    decision = decide(snap.exists ? (snap.data() ?? {}) : {});
    if (decision.action === "block") {
      await ref.set(
        { fixCase: decision.fixCase, updatedAt: decision.fixCase.updatedAt },
        { merge: true },
      );
    }
  } else {
    decision = await runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const next = decide(snap?.exists ? (snap.data() ?? {}) : {});
      if (next.action === "block") {
        await tx.set(
          ref,
          { fixCase: next.fixCase, updatedAt: next.fixCase.updatedAt },
          { merge: true },
        );
      }
      return next;
    });
  }
  if (decision?.action === "block" && typeof appendMessage === "function") {
    await appendMessage({
      sender: "system",
      kind: "status",
      visibility: "support",
      text: "The durable code fix is blocked.",
      createdAt: decision.fixCase.updatedAt,
    });
  }
  return decision?.persisted === true;
}

async function recordLiveFinishedFixCase(db, incidentId, incident, fresh, deps) {
  const now = deps.now ?? (() => new Date());
  const agentId = typeof deps.agentId === "string" ? deps.agentId : "";
  const runId = typeof deps.runId === "string" ? deps.runId : "";
  const appendMessage = deps.appendMessage;
  const ref = db.collection("incidents").doc(incidentId);
  const runTransaction = resolveRunTransaction(db, deps);
  let fixCase = null;
  if (typeof runTransaction !== "function") {
    if (!handoffStillOwns(fresh, runId)) {
      return;
    }
    fixCase = liveDoneFrom(fresh, incident, agentId, now);
    await ref.set({ fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
  } else {
    fixCase = await runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap?.exists ? (snap.data() ?? {}) : {};
      if (!handoffStillOwns(data, runId)) {
        return null;
      }
      const next = liveDoneFrom(data, incident, agentId, now);
      await tx.set(ref, { fixCase: next, updatedAt: next.updatedAt }, { merge: true });
      return next;
    });
  }
  if (!fixCase) {
    return;
  }

  const enqueue = deps.maybeEnqueueFixCaseCode ?? maybeEnqueueFixCaseCode;
  const enqueueIncident = {
    ...incident,
    ...fresh,
    fixCase,
    cursorAgentId: agentId || incident?.cursorAgentId,
  };
  const enqueueDeps = {
    now,
    generateId: deps.generateId,
    liveSummary: cannedFixCaseLiveSummary(
      Array.isArray(incident?.toolOutcomes) ? incident.toolOutcomes.length : 0,
    ),
    apiKey: deps.apiKey,
    repositoryUrl: deps.repositoryUrl,
    startingRef: deps.startingRef,
    fetch: deps.fetch,
    githubToken: deps.githubToken,
    appendSupportMessage: appendMessage,
  };
  try {
    const result = await enqueue(db, incidentId, enqueueIncident, enqueueDeps);
    if (hotfixEnqueueFailed(result)) {
      const code = typeof result.code === "string" ? result.code : result.phase;
      console.warn("[sessionOpsRunPoller] fixCase enqueue returned", code);
      const persisted = await ensureBlockedFixCase(
        db,
        incidentId,
        runId,
        fixCase,
        now,
        appendMessage,
        deps,
      );
      if (persisted) {
        await clearPendingEnqueue(db, incidentId, runId, now, deps);
      }
      return;
    }
    if (handoffSettled(result)) {
      await clearPendingEnqueue(db, incidentId, runId, now, deps);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[sessionOpsRunPoller] fixCase enqueue failed:", detail);
    try {
      const persisted = await ensureBlockedFixCase(
        db,
        incidentId,
        runId,
        fixCase,
        now,
        appendMessage,
        deps,
      );
      if (persisted) {
        await clearPendingEnqueue(db, incidentId, runId, now, deps);
      }
    } catch (inner) {
      const innerDetail = inner instanceof Error ? inner.message : String(inner);
      console.warn("[sessionOpsRunPoller] fixCase blocked write failed:", innerDetail);
    }
  }
}

async function pageLiveQuery(db, deps, cursors, budget, spec) {
  const page = await pageIncidentQuery({
    pageSize: FIX_CASE_POLL_PAGE_SIZE,
    maxMs: budget.maxMs,
    now: pollClock(deps),
    budget,
    cursor: cursors[spec.queryKey] ?? null,
    runQueryPage: (cursor, pageSize) =>
      queryIncidentPage(db, {
        whereField: spec.whereField,
        whereOp: spec.whereOp,
        whereValue: spec.whereValue,
        orderField: spec.orderField,
        cursor,
        pageSize,
      }),
  });
  if (applyPageCursor(cursors, spec.queryKey, page)) {
    warnPollTruncation(spec.queryKey, page.nextCursor);
  }
  return page.rows.map((row) => ({ id: row.id, data: row.data }));
}

async function retryPendingFixCaseEnqueue(db, incidentId, incident, deps) {
  const fixCase = readFixCase(incident);
  if (fixCase.pendingEnqueue !== true) {
    return { handled: false, reason: "not_pending" };
  }
  const run =
    incident?.supportAgentRun && typeof incident.supportAgentRun === "object"
      ? incident.supportAgentRun
      : null;
  const status = typeof run?.status === "string" ? run.status : "";
  if (status === "working" || status === "running" || status === "finalizing") {
    return { handled: false, reason: "not_finished" };
  }
  const pendingRunId = nonEmpty(fixCase.pendingEnqueueRunId);
  if (!pendingRunId && status !== "finished") {
    return { handled: false, reason: "not_finished" };
  }
  const now = deps.now ?? (() => new Date());
  const generateId = deps.generateId ?? (() => randomUUID());
  const appendMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, generateId));
  const handoffRunId = pendingRunId || (typeof run?.runId === "string" ? run.runId : "");
  await recordLiveFinishedFixCase(db, incidentId, incident, incident, {
    ...deps,
    runId: handoffRunId,
    agentId:
      (typeof fixCase.liveAgentId === "string" && fixCase.liveAgentId) ||
      (typeof run?.agentId === "string" ? run.agentId : ""),
    appendMessage,
    now,
    generateId,
  });
  return { handled: true };
}

/**
 * Query active session-ops runs and finalize those that are terminal.
 *
 * @param db
 * @param deps {{
 *   apiKey: string,
 *   listActiveIncidents?: () => Promise<Array<{ id: string, data: object }>>,
 *   getRun?: typeof getSessionOpsRun,
 *   fetch?: typeof fetch,
 *   now?: () => Date,
 *   generateId?: () => string,
 *   runTransaction?: Function,
 *   maxAgeMs?: number,
 * }}
 */
function liveBudgetSlice(live, additionalCap) {
  const remaining = Math.max(0, live.maxItems - live.itemsUsed);
  const cap = Math.min(remaining, Math.max(0, additionalCap));
  return {
    maxItems: live.itemsUsed + cap,
    itemsUsed: live.itemsUsed,
    startedAt: live.startedAt,
    maxMs: live.maxMs,
  };
}

export async function pollSessionOpsRuns(db, deps) {
  const budget = ensureFixCasePollBudget(deps);
  const defaultActive = typeof deps.listActiveIncidents !== "function";
  const defaultPending = typeof deps.listPendingEnqueueIncidents !== "function";
  const cursors =
    deps.pollCursors ?? (defaultActive || defaultPending ? await readFixCasePollCursors(db) : null);
  const liveMax = budget.live.maxItems;
  const reservedPending =
    liveMax <= 0 ? 0 : Math.min(liveMax, Math.max(1, Math.floor(liveMax / 2)));
  const activeCap = Math.max(0, liveMax - reservedPending);
  const activeSlice = liveBudgetSlice(budget.live, activeCap);
  const listActiveIncidents =
    deps.listActiveIncidents ??
    (async () =>
      pageLiveQuery(db, deps, cursors, activeSlice, {
        queryKey: "activeSupportRuns",
        whereField: "supportAgentRun.status",
        whereOp: "in",
        whereValue: ["working", "running"],
        orderField: "updatedAt",
      }));

  const incidents = await listActiveIncidents();
  budget.live.itemsUsed = activeSlice.itemsUsed;
  /** @type {Array<object>} */
  const results = [];
  const seen = new Set();
  for (const entry of incidents) {
    seen.add(entry.id);
    try {
      const result = await finalizeSessionOpsRunIfReady(db, entry.id, entry.data, deps);
      results.push({ incidentId: entry.id, ...result });
    } catch (error) {
      results.push({
        incidentId: entry.id,
        handled: false,
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const pendingSlice = liveBudgetSlice(
    budget.live,
    Math.max(0, budget.live.maxItems - budget.live.itemsUsed),
  );
  const listPending =
    deps.listPendingEnqueueIncidents ??
    (async () =>
      pageLiveQuery(db, deps, cursors, pendingSlice, {
        queryKey: "pendingEnqueue",
        whereField: "fixCase.pendingEnqueue",
        whereOp: "==",
        whereValue: true,
        orderField: "fixCase.updatedAt",
      }));
  const pending = await listPending();
  budget.live.itemsUsed = pendingSlice.itemsUsed;
  for (const entry of pending) {
    if (seen.has(entry.id)) {
      continue;
    }
    seen.add(entry.id);
    try {
      const result = await retryPendingFixCaseEnqueue(db, entry.id, entry.data, deps);
      results.push({ incidentId: entry.id, ...result });
    } catch (error) {
      results.push({
        incidentId: entry.id,
        handled: false,
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (!deps.pollCursors && cursors && (defaultActive || defaultPending)) {
    await writeFixCasePollCursors(db, cursors);
  }
  return results;
}
