import { randomUUID } from "node:crypto";
import { readFixCase, transitionFixCase } from "./fixCase.mjs";
import { cannedFixCaseLiveSummary } from "./fixCaseHandoff.mjs";
import { maybeEnqueueFixCaseCode } from "./fixCaseOrchestrator.mjs";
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

  const succeeded = snapshot.status === "FINISHED" && !agedOut;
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

  // Re-check runId so we never merge finished over a newer active run.
  const freshSnap = await db.collection("incidents").doc(incidentId).get();
  const fresh = freshSnap.exists ? (freshSnap.data() ?? {}) : {};
  const freshRun =
    fresh.supportAgentRun && typeof fresh.supportAgentRun === "object"
      ? fresh.supportAgentRun
      : null;
  if (
    !freshRun ||
    typeof freshRun.runId !== "string" ||
    freshRun.runId !== runId ||
    freshRun.status !== "finalizing"
  ) {
    return {
      handled: false,
      reason: "stale_run",
      assistantMessageId: appended?.messageId ?? null,
    };
  }

  const finishedAt = now().toISOString();
  const finishedPatch = {
    supportAgentRun: {
      ...claimedRun,
      status: succeeded ? "finished" : "failed",
      finishedAt,
      terminalStatus: agedOut ? "EXPIRED" : snapshot.status,
      assistantMessageId: appended?.messageId ?? null,
    },
    updatedAt: finishedAt,
  };
  if (succeeded && wantsDurableHandoff(fresh)) {
    finishedPatch.fixCase = {
      ...readFixCase(fresh),
      pendingEnqueue: true,
      updatedAt: finishedAt,
    };
  }
  await db.collection("incidents").doc(incidentId).set(finishedPatch, { merge: true });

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
    if (!runStillOwnsSlot(data, runId)) {
      return null;
    }
    const fixCase = readFixCase(data);
    if (fixCase.pendingEnqueue !== true) {
      return null;
    }
    const updatedAt = now().toISOString();
    return { ...fixCase, pendingEnqueue: false, updatedAt };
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

async function ensureBlockedFixCase(db, incidentId, runId, fallback, now, appendMessage) {
  const ref = db.collection("incidents").doc(incidentId);
  const snap = await ref.get();
  const data = snap.exists ? (snap.data() ?? {}) : {};
  if (!runStillOwnsSlot(data, runId)) {
    return false;
  }
  const current = readFixCase(
    data.fixCase && typeof data.fixCase === "object" ? data : { fixCase: fallback },
  );
  if (
    current.phase === "blocked" ||
    current.phase === "code_running" ||
    current.phase === "code_pr_open" ||
    current.phase === "already_fixed" ||
    nonEmpty(current.codeAgentId)
  ) {
    return true;
  }
  const blocked = transitionFixCase(current, { type: "blocked" });
  const updatedAt = now().toISOString();
  const blockedFix = {
    ...(blocked.ok ? blocked.next : { ...current, phase: "blocked" }),
    pendingEnqueue: false,
    updatedAt,
  };
  await ref.set({ fixCase: blockedFix, updatedAt }, { merge: true });
  if (typeof appendMessage === "function") {
    await appendMessage({
      sender: "system",
      kind: "status",
      visibility: "support",
      text: "The durable code fix is blocked.",
      createdAt: updatedAt,
    });
  }
  return true;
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
    if (!runStillOwnsSlot(fresh, runId)) {
      return;
    }
    fixCase = liveDoneFrom(fresh, incident, agentId, now);
    await ref.set({ fixCase, updatedAt: fixCase.updatedAt }, { merge: true });
  } else {
    fixCase = await runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap?.exists ? (snap.data() ?? {}) : {};
      if (!runStillOwnsSlot(data, runId)) {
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
async function listDefaultPendingEnqueueIncidents(db) {
  if (typeof db?.collection !== "function") {
    return [];
  }
  const collection = db.collection("incidents");
  if (typeof collection.where !== "function") {
    return [];
  }
  const snap = await collection.where("fixCase.pendingEnqueue", "==", true).limit(50).get();
  return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() ?? {} }));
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
  if (status !== "finished") {
    return { handled: false, reason: "not_finished" };
  }
  const now = deps.now ?? (() => new Date());
  const generateId = deps.generateId ?? (() => randomUUID());
  const appendMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, generateId));
  await recordLiveFinishedFixCase(db, incidentId, incident, incident, {
    ...deps,
    runId: typeof run?.runId === "string" ? run.runId : "",
    agentId: typeof run?.agentId === "string" ? run.agentId : "",
    appendMessage,
    now,
    generateId,
  });
  return { handled: true };
}

export async function pollSessionOpsRuns(db, deps) {
  const listActiveIncidents =
    deps.listActiveIncidents ??
    (async () => {
      const snap = await db
        .collection("incidents")
        .where("supportAgentRun.status", "in", ["working", "running"])
        .limit(50)
        .get();
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() ?? {} }));
    });

  const incidents = await listActiveIncidents();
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

  const listPending =
    deps.listPendingEnqueueIncidents ?? (() => listDefaultPendingEnqueueIncidents(db));
  const pending = await listPending();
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
  return results;
}
