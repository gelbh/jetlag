import { readFixCase, transitionFixCase } from "./fixCase.mjs";
import { extractCursorBranchPrUrl } from "./fixCaseDedupe.mjs";
import { getSessionOpsRun } from "./sessionOpsCursorAgent.mjs";
import { isSessionOpsRunTerminal } from "./sessionOpsRunPoller.mjs";
import { appendSupportThreadMessage } from "./sessionOpsThread.mjs";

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

function statusMessage(text, now) {
  return {
    sender: "system",
    kind: "status",
    visibility: "support",
    text,
    createdAt: now().toISOString(),
  };
}

function codeRunIds(incident, fixCase) {
  const agent = incident?.agent && typeof incident.agent === "object" ? incident.agent : null;
  const agentId = nonEmpty(fixCase.codeAgentId) || nonEmpty(agent?.cursorAgentId);
  const runId = nonEmpty(fixCase.codeRunId) || nonEmpty(agent?.cursorRunId);
  return { agentId, runId };
}

async function writeBlockedCodeRun({
  fixCase,
  reason,
  text,
  writeIncident,
  appendSupportMessage,
  now,
}) {
  const blocked = transitionFixCase(fixCase, { type: "blocked" });
  const updatedAt = now().toISOString();
  const stored = {
    ...(blocked.ok ? blocked.next : { ...fixCase, phase: "blocked" }),
    blockReason: reason,
    updatedAt,
  };
  await writeIncident({ fixCase: stored, updatedAt });
  await appendSupportMessage(statusMessage(text, now));
  return { handled: true, phase: "blocked", reason };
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
  const fixCase = readFixCase(incident);
  if (fixCase.phase !== "code_running") {
    return { handled: false, reason: "not_code_running" };
  }

  const { agentId, runId } = codeRunIds(incident, fixCase);
  const apiKey = typeof deps.apiKey === "string" ? deps.apiKey.trim() : "";
  if (!agentId || !runId || (!deps.getRun && !apiKey)) {
    return { handled: false, reason: "misconfigured" };
  }

  const now = deps.now ?? (() => new Date());
  const getRun = deps.getRun ?? getSessionOpsRun;
  const snapshot = await getRun({ apiKey, agentId, runId }, { fetch: deps.fetch });
  const status = typeof snapshot?.status === "string" ? snapshot.status : "";
  if (!isSessionOpsRunTerminal(status)) {
    return { handled: false, reason: "still_running", status };
  }

  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });
  const appendSupportMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, deps.generateId));

  const prUrl = readCodePrUrl(snapshot);
  if (status === "FINISHED" && prUrl) {
    const next = transitionFixCase(fixCase, { type: "code_pr_recorded" });
    const updatedAt = now().toISOString();
    const stored = {
      ...(next.ok ? next.next : { ...fixCase, phase: "code_pr_open" }),
      prUrl,
      updatedAt,
    };
    await writeIncident({ fixCase: stored, updatedAt });
    await appendSupportMessage(statusMessage(`A pull request is open for this fix: ${prUrl}`, now));
    return { handled: true, phase: "code_pr_open", prUrl };
  }

  if (status === "FINISHED") {
    return writeBlockedCodeRun({
      fixCase,
      reason: "code_finished_without_pr",
      text: "The durable code fix finished without opening a pull request.",
      writeIncident,
      appendSupportMessage,
      now,
    });
  }

  const failureText = {
    ERROR: "The durable code fix stopped with an error.",
    EXPIRED: "The durable code fix expired before opening a pull request.",
    CANCELLED: "The durable code fix was cancelled.",
  };
  return writeBlockedCodeRun({
    fixCase,
    reason: `code_run_${status.toLowerCase()}`,
    text: failureText[status] ?? "The durable code fix is blocked.",
    writeIncident,
    appendSupportMessage,
    now,
  });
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
    deps.listCodeRunningIncidents ??
    (async () => {
      const snap = await db
        .collection("incidents")
        .where("fixCase.phase", "==", "code_running")
        .limit(50)
        .get();
      return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() ?? {} }));
    });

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
  return results;
}
