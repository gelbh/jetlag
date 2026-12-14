import { stopCursorCloudAgent } from "./cursorCloudAgentStop.mjs";
import { fixCaseCodeHistoryIsTerminal, readFixCase, transitionFixCase } from "./fixCase.mjs";
import { extractCursorBranchPrUrl, fetchGithubPullState, usablePrUrl } from "./fixCaseDedupe.mjs";
import {
  attachSupportNotice,
  deliverAttachedSupportNotice,
  relayPendingSupportEffects,
  supportNoticeId,
} from "./fixCasePendingEffects.mjs";
import { getSessionOpsRun } from "./sessionOpsCursorAgent.mjs";
import { isSessionOpsRunTerminal, pollSessionOpsRuns } from "./sessionOpsRunPoller.mjs";
import { appendSupportThreadMessage } from "./sessionOpsThread.mjs";

export const FIX_CASE_CODE_RUN_MAX_AGE_MS = 45 * 60 * 1000;

const CODE_FOLLOWUP_PHASES = new Set(["live_running", "live_done"]);

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function readCodePrUrl(snapshot) {
  if (!snapshot || typeof snapshot !== "object") {
    return null;
  }
  const raw = snapshot.raw && typeof snapshot.raw === "object" ? snapshot.raw : null;
  const candidates = [
    { git: { branches: [{ prUrl: snapshot.prUrl }] } },
    snapshot,
    raw,
    raw?.run,
    snapshot.run,
  ];
  for (const candidate of candidates) {
    const found = extractCursorBranchPrUrl(candidate);
    if (found) {
      return found;
    }
  }
  return null;
}

function sameBlockedCodeOutcome(fixCase, reason, runId) {
  if (fixCase.phase !== "blocked" || fixCase.blockReason !== reason) {
    return false;
  }
  const storedRun = nonEmpty(fixCase.codeRunId);
  const incoming = nonEmpty(runId);
  return !storedRun || !incoming || storedRun === incoming;
}

function includeInCodePoll(incident) {
  const fixCase = readFixCase(incident);
  if (fixCase.phase === "code_running") {
    return true;
  }
  if (fixCaseCodeHistoryIsTerminal(fixCase)) {
    return false;
  }
  return CODE_FOLLOWUP_PHASES.has(fixCase.phase) && Boolean(nonEmpty(fixCase.codeAgentId));
}

function includeInStoredPrRecheck(incident) {
  const fixCase = readFixCase(incident);
  return fixCase.phase === "code_pr_open" && Boolean(usablePrUrl(fixCase.prUrl));
}

function codeRunAnchorMs(incident, fixCase) {
  const agent = incident?.agent && typeof incident.agent === "object" ? incident.agent : null;
  const launchedAt = typeof agent?.launchedAt === "string" ? Date.parse(agent.launchedAt) : NaN;
  if (!Number.isNaN(launchedAt)) {
    return launchedAt;
  }
  const updatedAt = typeof fixCase?.updatedAt === "string" ? Date.parse(fixCase.updatedAt) : NaN;
  return updatedAt;
}

function isCodeRunStale(incident, fixCase, now, maxAgeMs) {
  const anchor = codeRunAnchorMs(incident, fixCase);
  if (Number.isNaN(anchor)) {
    return false;
  }
  return now().getTime() - anchor >= maxAgeMs;
}

function codeRunIds(incident, fixCase) {
  const agent = incident?.agent && typeof incident.agent === "object" ? incident.agent : null;
  const agentId = nonEmpty(fixCase.codeAgentId) || nonEmpty(agent?.cursorAgentId);
  const runId = nonEmpty(fixCase.codeRunId) || nonEmpty(agent?.cursorRunId);
  return { agentId, runId };
}

function samePolledCodeRun(incident, agentId, runId) {
  const fixCase = readFixCase(incident);
  if (!includeInCodePoll({ ...incident, fixCase })) {
    return false;
  }
  const ids = codeRunIds(incident, fixCase);
  return ids.agentId === agentId && ids.runId === runId;
}

function orphanReconcilePhaseIsSafe(fixCase, agentId) {
  if (fixCase.phase === "code_pr_open" || fixCase.phase === "already_fixed") {
    return false;
  }
  if (fixCase.phase === "code_running") {
    const currentAgent = nonEmpty(fixCase.codeAgentId);
    if (currentAgent && currentAgent !== agentId) {
      return false;
    }
  }
  return true;
}

function sameOrphanReconcile(incident, agentId, runId) {
  const fixCase = readFixCase(incident);
  if (fixCase.needsOrphanReconcile !== true) {
    return false;
  }
  if (
    nonEmpty(fixCase.orphanCodeAgentId) !== agentId ||
    nonEmpty(fixCase.orphanCodeRunId) !== runId
  ) {
    return false;
  }
  return orphanReconcilePhaseIsSafe(fixCase, agentId);
}

function reattachedAgent(incident, agentId, runId, launchedAt) {
  const prior =
    incident?.agent && typeof incident.agent === "object" && !Array.isArray(incident.agent)
      ? incident.agent
      : {};
  return {
    ...prior,
    status: "launched",
    cursorAgentId: agentId || null,
    cursorRunId: runId || null,
    launchedAt,
    source: nonEmpty(prior.source) || "fix_case",
  };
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

async function commitFixCaseCodeOutcome({
  db,
  incidentId,
  deps,
  writeIncident,
  incident,
  fixCase,
  agentId,
  runId,
  buildNext,
}) {
  const apply = (currentIncident) => {
    if (!samePolledCodeRun(currentIncident, agentId, runId)) {
      return null;
    }
    return buildNext(readFixCase(currentIncident));
  };
  const runTransaction = resolveRunTransaction(db, deps);
  const explicitWrite = typeof deps.writeIncident === "function";
  if (typeof runTransaction !== "function") {
    const stored = apply({ ...incident, fixCase });
    if (!stored) {
      return { ok: false, reason: "stale_run" };
    }
    await writeIncident({ fixCase: stored, updatedAt: stored.updatedAt });
    return { ok: true, stored };
  }
  const ref = db.collection("incidents").doc(incidentId);
  const committed = await runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : { fixCase };
    const stored = apply(fresh);
    if (!stored) {
      return { ok: false, reason: "stale_run" };
    }
    const patch = { fixCase: stored, updatedAt: stored.updatedAt };
    if (!explicitWrite) {
      await transaction.set(ref, patch, { merge: true });
    }
    return { ok: true, stored, patch };
  });
  if (committed?.ok && explicitWrite) {
    await writeIncident(committed.patch);
  }
  return committed;
}

async function commitOrphanReconcile({
  db,
  incidentId,
  deps,
  writeIncident,
  incident,
  agentId,
  runId,
  buildPatch,
}) {
  const apply = (currentIncident) => {
    if (!sameOrphanReconcile(currentIncident, agentId, runId)) {
      return null;
    }
    return buildPatch(currentIncident);
  };
  const runTransaction = resolveRunTransaction(db, deps);
  const explicitWrite = typeof deps.writeIncident === "function";
  if (typeof runTransaction !== "function") {
    const patch = apply(incident);
    if (!patch) {
      return { ok: false, reason: "stale_reconcile" };
    }
    await writeIncident(patch);
    return { ok: true, patch };
  }
  const ref = db.collection("incidents").doc(incidentId);
  const committed = await runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : incident;
    const patch = apply(fresh);
    if (!patch) {
      return { ok: false, reason: "stale_reconcile" };
    }
    if (!explicitWrite) {
      await transaction.set(ref, patch, { merge: true });
    }
    return { ok: true, patch };
  });
  if (committed?.ok && explicitWrite) {
    await writeIncident(committed.patch);
  }
  return committed;
}

async function writeBlockedCodeRun({
  db,
  incidentId,
  deps,
  incident,
  fixCase,
  agentId,
  reason,
  runId,
  text,
  writeIncident,
  appendSupportMessage,
  now,
}) {
  if (sameBlockedCodeOutcome(fixCase, reason, runId)) {
    return { handled: false, phase: "blocked", reason: "already_blocked" };
  }
  const updatedAt = now().toISOString();
  const noticeId = supportNoticeId(deps.generateId);
  const committed = await commitFixCaseCodeOutcome({
    db,
    incidentId,
    deps,
    writeIncident,
    incident,
    fixCase,
    agentId,
    runId,
    buildNext: (current) => {
      if (sameBlockedCodeOutcome(current, reason, runId)) {
        return null;
      }
      const blocked = transitionFixCase(current, { type: "blocked" });
      const next = {
        ...(blocked.ok ? blocked.next : { ...current, phase: "blocked" }),
        blockReason: reason,
        updatedAt,
      };
      return attachSupportNotice(next, { id: noticeId, text, runId, kind: "status" }).fixCase;
    },
  });
  if (!committed.ok) {
    return { handled: false, reason: committed.reason ?? "stale_run" };
  }
  await deliverAttachedSupportNotice({
    db,
    incidentId,
    deps,
    effect: noticeOn(committed.stored, noticeId),
    fixCase: committed.stored,
    appendSupportMessage,
    writeIncident,
    now,
  });
  return { handled: true, phase: "blocked", reason };
}

function noticeOn(fixCase, noticeId) {
  const effects = Array.isArray(fixCase?.pendingEffects) ? fixCase.pendingEffects : [];
  return effects.find((item) => item?.id === noticeId);
}

async function commitStoredPrRecheck({
  db,
  incidentId,
  deps,
  writeIncident,
  incident,
  prUrl,
  buildNext,
}) {
  const apply = (currentIncident) => {
    const current = readFixCase(currentIncident);
    if (current.phase !== "code_pr_open" || usablePrUrl(current.prUrl) !== prUrl) {
      return null;
    }
    return buildNext(current);
  };
  const runTransaction = resolveRunTransaction(db, deps);
  const explicitWrite = typeof deps.writeIncident === "function";
  if (typeof runTransaction !== "function") {
    const stored = apply(incident);
    if (!stored) {
      return { ok: false, reason: "stale_pr" };
    }
    await writeIncident({ fixCase: stored, updatedAt: stored.updatedAt });
    return { ok: true, stored };
  }
  const ref = db.collection("incidents").doc(incidentId);
  const committed = await runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : incident;
    const stored = apply(fresh);
    if (!stored) {
      return { ok: false, reason: "stale_pr" };
    }
    const patch = { fixCase: stored, updatedAt: stored.updatedAt };
    if (!explicitWrite) {
      await transaction.set(ref, patch, { merge: true });
    }
    return { ok: true, stored, patch };
  });
  if (committed?.ok && explicitWrite) {
    await writeIncident(committed.patch);
  }
  return committed;
}

async function writeStoredPullOutcome({
  db,
  incidentId,
  deps,
  incident,
  prUrl,
  phase,
  blockReason,
  text,
  writeIncident,
  appendSupportMessage,
  now,
}) {
  const updatedAt = now().toISOString();
  const noticeId = supportNoticeId(deps.generateId);
  const committed = await commitStoredPrRecheck({
    db,
    incidentId,
    deps,
    writeIncident,
    incident,
    prUrl,
    buildNext: (current) => {
      const next = {
        ...current,
        phase,
        prUrl,
        updatedAt,
        ...(blockReason ? { blockReason } : {}),
      };
      return attachSupportNotice(next, { id: noticeId, text, kind: "status" }).fixCase;
    },
  });
  if (!committed?.ok) {
    return { handled: false, phase: "code_pr_open", reason: committed?.reason ?? "stale_pr" };
  }
  await deliverAttachedSupportNotice({
    db,
    incidentId,
    deps,
    effect: noticeOn(committed.stored, noticeId),
    fixCase: committed.stored,
    appendSupportMessage,
    writeIncident,
    now,
  });
  return {
    handled: true,
    phase,
    prUrl,
    ...(blockReason ? { reason: blockReason } : {}),
  };
}

async function recheckOpenFixCasePull(db, incidentId, incident, deps) {
  const fixCase = readFixCase(incident);
  const prUrl = usablePrUrl(fixCase.prUrl);
  const now = deps.now ?? (() => new Date());
  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });
  const appendSupportMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, deps.generateId));
  const pull = await fetchGithubPullState({
    prUrl,
    githubToken: deps.githubToken,
    fetch: deps.fetch,
  });
  if (pull.state === "merged") {
    return writeStoredPullOutcome({
      db,
      incidentId,
      deps,
      incident,
      prUrl,
      phase: "already_fixed",
      text: `A fix for this incident is already merged. ${prUrl}`,
      writeIncident,
      appendSupportMessage,
      now,
    });
  }
  if (pull.state === "closed") {
    return writeStoredPullOutcome({
      db,
      incidentId,
      deps,
      incident,
      prUrl,
      phase: "blocked",
      blockReason: "pr_closed_unmerged",
      text: `The pull request for this fix was closed without merging. ${prUrl}`,
      writeIncident,
      appendSupportMessage,
      now,
    });
  }
  return {
    handled: false,
    phase: "code_pr_open",
    reason: pull.state === "open" ? "pr_still_open" : "pr_recheck_unavailable",
  };
}

/**
 * @param {object} db
 * @param {string} incidentId
 * @param {Record<string, unknown>} incident
 * @param {{
 *   apiKey?: string,
 *   getRun?: typeof getSessionOpsRun,
 *   fetch?: typeof fetch,
 *   now?: () => Date,
 *   generateId?: () => string,
 *   writeIncident?: (patch: object) => Promise<void>,
 *   appendSupportMessage?: (message: object) => Promise<{ messageId?: string }>,
 * }} [deps]
 */
export async function finalizeFixCaseCodeRunIfReady(db, incidentId, incident, deps = {}) {
  if (includeInStoredPrRecheck(incident)) {
    return recheckOpenFixCasePull(db, incidentId, incident, deps);
  }
  const fixCase = readFixCase(incident);
  if (!includeInCodePoll(incident)) {
    return { handled: false, reason: "not_code_running" };
  }

  const { agentId, runId } = codeRunIds(incident, fixCase);
  const apiKey = typeof deps.apiKey === "string" ? deps.apiKey.trim() : "";
  if (!agentId || !runId || (!deps.getRun && !apiKey)) {
    return { handled: false, reason: "misconfigured" };
  }

  const now = deps.now ?? (() => new Date());
  const maxAgeMs =
    typeof deps.maxAgeMs === "number" && deps.maxAgeMs > 0
      ? deps.maxAgeMs
      : FIX_CASE_CODE_RUN_MAX_AGE_MS;
  const agedOut = isCodeRunStale(incident, fixCase, now, maxAgeMs);
  const getRun = deps.getRun ?? getSessionOpsRun;
  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });
  const appendSupportMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, deps.generateId));
  const outcomeBase = {
    db,
    incidentId,
    deps,
    incident,
    fixCase,
    agentId,
    runId,
    writeIncident,
    appendSupportMessage,
    now,
  };

  let snapshot;
  try {
    snapshot = await getRun({ apiKey, agentId, runId }, { fetch: deps.fetch });
  } catch (error) {
    if (!agedOut) {
      throw error;
    }
    return writeBlockedCodeRun({
      ...outcomeBase,
      reason: "code_run_lookup_failed",
      text: "The durable code fix could not be checked before its deadline.",
    });
  }
  const status = typeof snapshot?.status === "string" ? snapshot.status : "";

  if (!isSessionOpsRunTerminal(status)) {
    if (agedOut) {
      return writeBlockedCodeRun({
        ...outcomeBase,
        reason: "code_run_stale",
        text: "The durable code fix stalled before opening a pull request.",
      });
    }
    return { handled: false, reason: "still_running", status };
  }

  const prUrl = readCodePrUrl(snapshot);
  if (status === "FINISHED" && prUrl) {
    const updatedAt = now().toISOString();
    const noticeId = supportNoticeId(deps.generateId);
    const text = `A pull request is open for this fix: ${prUrl}`;
    const committed = await commitFixCaseCodeOutcome({
      ...outcomeBase,
      buildNext: (current) => {
        const next = transitionFixCase(current, { type: "code_pr_recorded" });
        const stored = {
          ...(next.ok ? next.next : { ...current, phase: "code_pr_open" }),
          prUrl,
          updatedAt,
        };
        return attachSupportNotice(stored, { id: noticeId, text, kind: "status" }).fixCase;
      },
    });
    if (!committed.ok) {
      return { handled: false, reason: committed.reason ?? "stale_run" };
    }
    await deliverAttachedSupportNotice({
      db,
      incidentId,
      deps,
      effect: noticeOn(committed.stored, noticeId),
      fixCase: committed.stored,
      appendSupportMessage,
      writeIncident,
      now,
    });
    return { handled: true, phase: "code_pr_open", prUrl };
  }

  if (status === "FINISHED") {
    return writeBlockedCodeRun({
      ...outcomeBase,
      reason: "code_finished_without_pr",
      text: "The durable code fix finished without opening a pull request.",
    });
  }

  const failureText = {
    ERROR: "The durable code fix stopped with an error.",
    EXPIRED: "The durable code fix expired before opening a pull request.",
    CANCELLED: "The durable code fix was cancelled.",
  };
  return writeBlockedCodeRun({
    ...outcomeBase,
    reason: `code_run_${status.toLowerCase()}`,
    text: failureText[status] ?? "The durable code fix is blocked.",
  });
}

async function listDefaultCodePollIncidents(db) {
  const phases = ["code_running", ...CODE_FOLLOWUP_PHASES, "code_pr_open"];
  const seen = new Set();
  const rows = [];
  for (const phase of phases) {
    const snap = await db
      .collection("incidents")
      .where("fixCase.phase", "==", phase)
      .limit(50)
      .get();
    for (const doc of snap.docs) {
      if (seen.has(doc.id)) {
        continue;
      }
      const data = doc.data() ?? {};
      if (!includeInCodePoll(data) && !includeInStoredPrRecheck(data)) {
        continue;
      }
      seen.add(doc.id);
      rows.push({ id: doc.id, data });
    }
  }
  return rows;
}

export async function listPendingEffectIncidents(db) {
  if (typeof db?.collection !== "function") {
    return [];
  }
  const collection = db.collection("incidents");
  if (!collection || typeof collection.where !== "function") {
    return [];
  }
  let query = collection.where("fixCase.hasPendingEffects", "==", true);
  if (query && typeof query.limit === "function") {
    query = query.limit(50);
  }
  if (!query || typeof query.get !== "function") {
    return [];
  }
  const snap = await query.get();
  const docs = Array.isArray(snap?.docs) ? snap.docs : [];
  return docs.map((doc) => ({
    id: doc.id,
    data: typeof doc.data === "function" ? (doc.data() ?? {}) : {},
  }));
}

export async function listOrphanReconcileIncidents(db) {
  if (typeof db?.collection !== "function") {
    return [];
  }
  const collection = db.collection("incidents");
  if (!collection || typeof collection.where !== "function") {
    return [];
  }
  let query = collection.where("fixCase.needsOrphanReconcile", "==", true);
  if (query && typeof query.limit === "function") {
    query = query.limit(50);
  }
  if (!query || typeof query.get !== "function") {
    return [];
  }
  const snap = await query.get();
  const docs = Array.isArray(snap?.docs) ? snap.docs : [];
  return docs.map((doc) => ({
    id: doc.id,
    data: typeof doc.data === "function" ? (doc.data() ?? {}) : {},
  }));
}

function runLookupIsMissing(snapshot) {
  return snapshot?.status === "NOT_FOUND" || snapshot?.reason === "not_found";
}

async function orphanAgentIsGone(agentId, deps) {
  const stop = await stopCursorCloudAgent(
    { apiKey: deps.apiKey, agentId, baseUrl: deps.baseUrl },
    { fetch: deps.fetch },
  );
  return stop?.reason === "not_found";
}

async function confirmedOrphanStop(agentId, runId, deps) {
  if (!agentId || !runId) {
    return false;
  }
  const getRun = typeof deps.getRun === "function" ? deps.getRun : null;
  const apiKey = typeof deps.apiKey === "string" ? deps.apiKey.trim() : "";
  if (!getRun && !apiKey) {
    return false;
  }
  const readRun = getRun ?? getSessionOpsRun;
  let missing = false;
  const fetchImpl = typeof deps.fetch === "function" ? deps.fetch : globalThis.fetch;
  const fetchForRun =
    getRun || typeof fetchImpl !== "function"
      ? deps.fetch
      : async (url, init) => {
          const response = await fetchImpl(url, init);
          if (response?.status === 404) {
            missing = true;
          }
          return response;
        };
  let snapshot;
  try {
    snapshot = await readRun(
      { apiKey, agentId, runId, baseUrl: deps.baseUrl },
      { fetch: fetchForRun },
    );
  } catch (error) {
    if (!(missing || error?.status === 404)) {
      return false;
    }
    return orphanAgentIsGone(agentId, deps);
  }
  if (snapshot?.status === "CANCELLED") {
    return true;
  }
  if (!runLookupIsMissing(snapshot)) {
    return false;
  }
  return orphanAgentIsGone(agentId, deps);
}

export async function reconcileOrphanFixCaseCode(db, incidentId, incident, deps = {}) {
  const fixCase = readFixCase(incident);
  if (fixCase.needsOrphanReconcile !== true) {
    return { action: "noop", phase: fixCase.phase };
  }
  const now = deps.now ?? (() => new Date());
  const updatedAt = now().toISOString();
  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });
  const agentId = nonEmpty(fixCase.orphanCodeAgentId);
  const runId = nonEmpty(fixCase.orphanCodeRunId);
  const stopped = await confirmedOrphanStop(agentId, runId, deps);
  const committed = await commitOrphanReconcile({
    db,
    incidentId,
    deps,
    writeIncident,
    incident,
    agentId,
    runId,
    buildPatch: (currentIncident) => {
      const current = readFixCase(currentIncident);
      if (stopped) {
        return {
          fixCase: {
            ...current,
            phase: "blocked",
            blockReason: nonEmpty(current.blockReason) || "orphan_code_launch",
            needsOrphanReconcile: false,
            updatedAt,
          },
          updatedAt,
        };
      }
      return {
        fixCase: {
          ...current,
          phase: "code_running",
          codeAgentId: agentId || null,
          codeRunId: runId || null,
          needsOrphanReconcile: false,
          blockReason: null,
          updatedAt,
        },
        agent: reattachedAgent(currentIncident, agentId, runId, updatedAt),
        updatedAt,
      };
    },
  });
  if (!committed?.ok) {
    return { action: "noop", phase: fixCase.phase };
  }
  if (stopped) {
    return { action: "cleared", phase: "blocked" };
  }
  return { action: "reattach", phase: "code_running" };
}

async function relayListedPendingEffects(db, deps) {
  const list = deps.listPendingEffectIncidents ?? (() => listPendingEffectIncidents(db));
  let rows = [];
  try {
    rows = await list();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[fixCaseCodePoller] pending effect list failed:", detail);
    return [];
  }
  const results = [];
  for (const entry of rows) {
    try {
      const result = await relayPendingSupportEffects(db, entry.id, entry.data, deps);
      results.push({ incidentId: entry.id, ...result });
    } catch (error) {
      results.push({
        incidentId: entry.id,
        relayed: 0,
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

export async function pollSessionOpsAndFixCaseCode(db, deps = {}) {
  try {
    await pollSessionOpsRuns(db, deps);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[pollSessionOpsAgentRuns] live poll failed:", detail);
  }
  /** @type {Array<object>} */
  let codeResults = [];
  try {
    codeResults = await pollFixCaseCodeRuns(db, deps);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[fixCaseCodePoller] code poll failed:", detail);
  }
  const noticeResults = await relayListedPendingEffects(db, deps);
  return [...codeResults, ...noticeResults];
}

/**
 * @param {object} db
 * @param {{
 *   listCodeRunningIncidents?: () => Promise<Array<{ id: string, data: object }>>,
 *   apiKey?: string,
 *   getRun?: typeof getSessionOpsRun,
 *   fetch?: typeof fetch,
 *   now?: () => Date,
 *   generateId?: () => string,
 *   writeIncident?: (patch: object) => Promise<void>,
 *   appendSupportMessage?: (message: object) => Promise<{ messageId?: string }>,
 * }} [deps]
 */
export async function pollFixCaseCodeRuns(db, deps = {}) {
  const listCodeRunningIncidents =
    deps.listCodeRunningIncidents ?? (() => listDefaultCodePollIncidents(db));

  const incidents = await listCodeRunningIncidents();
  /** @type {Array<object>} */
  const results = [];
  for (const entry of incidents) {
    try {
      const result = await finalizeFixCaseCodeRunIfReady(db, entry.id, entry.data, deps);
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

  const listOrphans = deps.listOrphanReconcileIncidents ?? (() => listOrphanReconcileIncidents(db));
  let orphans = [];
  try {
    orphans = await listOrphans();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[fixCaseCodePoller] orphan reconcile list failed:", detail);
  }
  const seen = new Set(incidents.map((entry) => entry.id));
  for (const entry of orphans) {
    if (seen.has(entry.id)) {
      continue;
    }
    try {
      const result = await reconcileOrphanFixCaseCode(db, entry.id, entry.data, deps);
      results.push({ incidentId: entry.id, ...result });
    } catch (error) {
      results.push({
        incidentId: entry.id,
        action: "noop",
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}
