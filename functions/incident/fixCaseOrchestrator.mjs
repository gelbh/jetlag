import { randomUUID } from "node:crypto";
import { stopCursorCloudAgent } from "./cursorCloudAgentStop.mjs";
import {
  fixCaseCodeClaimIsFresh,
  fixCaseCodeHistoryIsTerminal,
  readFixCase,
  transitionFixCase,
} from "./fixCase.mjs";
import { launchFixCaseCode } from "./fixCaseCodeLaunch.mjs";
import { dedupeFixCaseCode, findGithubMergedOrOpenFix } from "./fixCaseDedupe.mjs";
import { buildFixCaseHandoff, toolOutcomesFromAuditRows } from "./fixCaseHandoff.mjs";
import {
  attachSupportNotice,
  deliverAttachedSupportNotice,
  supportNoticeId,
} from "./fixCasePendingEffects.mjs";
import {
  cannedCursorLaunchLastError,
  resolveCursorLaunchFailureCode,
} from "./launchCursorHotfix.mjs";
import { appendSupportThreadMessage } from "./sessionOpsThread.mjs";

const QUIET_TERMINAL = new Set(["code_running", "code_pr_open", "already_fixed", "closed"]);
const CLAIMED_CODE_PHASES = new Set(["code_running", "code_pr_open", "already_fixed"]);
const TOOL_AUDIT_READ_LIMIT = 20;

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function legacyCodeAgentActive(incident) {
  const agent = incident?.agent;
  if (!agent || typeof agent !== "object") {
    return false;
  }
  if (agent.status === "failed" || agent.status === "misconfigured") {
    return false;
  }
  return Boolean(nonEmpty(agent.cursorAgentId) && nonEmpty(agent.cursorAgentUrl));
}

function isCodeRunActive(fixCase, incident) {
  if (fixCaseCodeHistoryIsTerminal(fixCase)) {
    return false;
  }
  if (nonEmpty(fixCase.codeAgentId)) {
    return true;
  }
  return legacyCodeAgentActive(incident);
}

function restoredCodePhase(fixCase) {
  if (fixCaseCodeHistoryIsTerminal(fixCase)) {
    return "";
  }
  if (nonEmpty(fixCase.prUrl)) {
    return "code_pr_open";
  }
  if (nonEmpty(fixCase.codeAgentId)) {
    return "code_running";
  }
  return "";
}

function dedupingClaimIsCurrent(current, now) {
  if (current.phase !== "deduping") {
    return false;
  }
  return fixCaseCodeClaimIsFresh(current, now);
}

function incidentDocRef(db, incidentId) {
  if (typeof db?.collection === "function") {
    return db.collection("incidents").doc(incidentId);
  }
  return { id: incidentId, path: `incidents/${incidentId}` };
}

function launchOwnsFixCase(snapshot, fresh) {
  if (CLAIMED_CODE_PHASES.has(fresh?.phase)) {
    return true;
  }
  const freshAgent = nonEmpty(fresh?.codeAgentId);
  const freshRun = nonEmpty(fresh?.codeRunId);
  if (freshAgent && freshAgent !== nonEmpty(snapshot?.codeAgentId)) {
    return true;
  }
  if (freshRun && freshRun !== nonEmpty(snapshot?.codeRunId)) {
    return true;
  }
  return false;
}

function resolveRunTransaction(db, deps) {
  return (
    deps.runTransaction ??
    (typeof db?.runTransaction === "function" ? (fn) => db.runTransaction(fn) : null)
  );
}

async function loadAllowlistedToolOutcomes(db, incidentId) {
  if (!incidentId || typeof db?.collection !== "function") {
    return [];
  }
  try {
    let query = db.collection("incidents").doc(incidentId).collection("toolAudit");
    if (!query || typeof query !== "object") {
      return [];
    }
    if (typeof query.orderBy === "function") {
      query = query.orderBy("createdAt", "desc");
    }
    if (query && typeof query.limit === "function") {
      query = query.limit(TOOL_AUDIT_READ_LIMIT);
    }
    if (!query || typeof query.get !== "function") {
      return [];
    }
    const snap = await query.get();
    const docs = Array.isArray(snap?.docs) ? snap.docs : [];
    const rows = docs.map((doc) => (typeof doc?.data === "function" ? doc.data() : null));
    return toolOutcomesFromAuditRows(rows);
  } catch {
    return [];
  }
}

async function resolveToolOutcomes(db, incidentId, incident, deps) {
  if (Array.isArray(deps.toolOutcomes)) {
    return deps.toolOutcomes;
  }
  if (Array.isArray(incident?.toolOutcomes) && incident.toolOutcomes.length > 0) {
    return incident.toolOutcomes;
  }
  return loadAllowlistedToolOutcomes(db, incidentId);
}

async function persistUnlessLaunchOwns({
  db,
  incidentId,
  phaseState,
  deps,
  writeIncident,
  buildNext,
  extra,
}) {
  const runTransaction = resolveRunTransaction(db, deps);
  const patchFor = (stored) => ({
    fixCase: stored,
    updatedAt: stored.updatedAt,
    ...(extra && typeof extra === "object" ? extra : {}),
  });
  if (typeof runTransaction !== "function") {
    const stored = buildNext(phaseState);
    await writeIncident(patchFor(stored));
    return { ok: true, stored };
  }
  const ref = incidentDocRef(db, incidentId);
  return runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : {};
    const current = readFixCase(snap?.exists ? fresh : { fixCase: phaseState });
    if (launchOwnsFixCase(phaseState, current)) {
      return { ok: false, phase: current.phase, reason: "already_launched" };
    }
    const stored = buildNext(current);
    await transaction.set(ref, patchFor(stored), { merge: true });
    return { ok: true, stored };
  });
}

async function claimFixCaseCodeLaunch(db, incidentId, incident, now, deps) {
  const runTransaction = resolveRunTransaction(db, deps);
  if (typeof runTransaction !== "function") {
    return { ok: true, fixCase: null };
  }
  const ref = incidentDocRef(db, incidentId);
  return runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : {};
    const current = readFixCase(snap?.exists ? fresh : incident);
    if (current.needsOrphanReconcile === true) {
      return { ok: false, phase: current.phase, reason: "orphan_reconcile_pending" };
    }
    const terminalForce = deps.forceCode === true && fixCaseCodeHistoryIsTerminal(current);
    const codeAgentIsLive =
      nonEmpty(current.codeAgentId) &&
      current.phase !== "blocked" &&
      current.phase !== "deduping" &&
      !terminalForce;
    if (codeAgentIsLive || CLAIMED_CODE_PHASES.has(current.phase)) {
      const phase = CLAIMED_CODE_PHASES.has(current.phase)
        ? current.phase
        : nonEmpty(current.prUrl)
          ? "code_pr_open"
          : "code_running";
      return { ok: false, phase, reason: "already_launched" };
    }
    if (dedupingClaimIsCurrent(current, now)) {
      return { ok: false, phase: "deduping", reason: "already_launched" };
    }
    if (current.phase !== "deduping") {
      const eventType = deps.forceCode === true ? "force_code" : "dedupe_started";
      const allowed = transitionFixCase(current, { type: eventType });
      if (!allowed.ok) {
        return { ok: false, phase: current.phase, reason: allowed.reason };
      }
    }
    const updatedAt = now().toISOString();
    const claimed = {
      ...current,
      phase: "deduping",
      codeClaimToken: randomUUID(),
      codeClaimAt: updatedAt,
      updatedAt,
    };
    await transaction.set(ref, { fixCase: claimed, updatedAt }, { merge: true });
    return { ok: true, fixCase: claimed };
  });
}

async function blockFixCase({
  db,
  incidentId,
  deps,
  writeIncident,
  appendSupportMessage,
  now,
  phaseState,
  code,
  agentPatch,
}) {
  const updatedAt = now().toISOString();
  const noticeId = supportNoticeId(deps.generateId);
  const text = "The durable code fix is blocked.";
  const agent = agentPatch && typeof agentPatch === "object" ? { ...agentPatch, updatedAt } : null;
  const persisted = await persistUnlessLaunchOwns({
    db,
    incidentId,
    phaseState,
    deps,
    writeIncident,
    extra: agent ? { agent } : undefined,
    buildNext: (current) => {
      const blocked = transitionFixCase(current, { type: "blocked" });
      const next = {
        ...(blocked.ok ? blocked.next : { ...current, phase: "blocked" }),
        updatedAt,
        dedupeResult: { action: "blocked", reason: code },
      };
      return attachSupportNotice(next, { id: noticeId, text, kind: "status" }).fixCase;
    },
  });
  if (!persisted.ok) {
    return { enqueued: false, phase: persisted.phase, reason: persisted.reason };
  }
  await deliverAttachedSupportNotice({
    db,
    incidentId,
    deps,
    effect: noticeOn(persisted.stored, noticeId),
    fixCase: persisted.stored,
    appendSupportMessage,
    writeIncident,
    now,
  });
  return { enqueued: false, phase: "blocked", code };
}

function noticeOn(fixCase, noticeId) {
  const effects = Array.isArray(fixCase?.pendingEffects) ? fixCase.pendingEffects : [];
  return effects.find((item) => item?.id === noticeId);
}

export async function maybeEnqueueFixCaseCode(db, incidentId, incident, deps = {}) {
  const now = deps.now ?? (() => new Date());
  const fixCase = readFixCase(incident);
  if (fixCase.needsOrphanReconcile === true) {
    return { enqueued: false, phase: fixCase.phase, reason: "orphan_reconcile_pending" };
  }
  const wantsCode =
    fixCase.pendingDurable === true ||
    incident?.triage?.outcome === "agent" ||
    deps.forceCode === true;
  if (!wantsCode) {
    return { enqueued: false, phase: fixCase.phase, skipped: "not_durable" };
  }

  if (QUIET_TERMINAL.has(fixCase.phase) && deps.forceCode !== true) {
    return { enqueued: false, phase: fixCase.phase };
  }

  const writeIncident =
    deps.writeIncident ??
    (async (patch) => {
      await db.collection("incidents").doc(incidentId).set(patch, { merge: true });
    });
  const appendSupportMessage =
    deps.appendSupportMessage ??
    ((message) => appendSupportThreadMessage(db, incidentId, message, deps.generateId));

  if (isCodeRunActive(fixCase, incident)) {
    const restored = restoredCodePhase(fixCase);
    const phase = restored || fixCase.phase;
    if (restored && restored !== fixCase.phase) {
      const updatedAt = now().toISOString();
      await writeIncident({
        fixCase: { ...fixCase, phase: restored, updatedAt },
        updatedAt,
      });
    }
    return { enqueued: false, phase, reason: "already_launched" };
  }

  let phaseState = fixCase;
  if (deps.forceCode === true) {
    const forced = transitionFixCase(fixCase, { type: "force_code" });
    if (!forced.ok) {
      return { enqueued: false, phase: fixCase.phase, reason: forced.reason };
    }
    phaseState = forced.next;
  } else if (fixCase.phase !== "deduping") {
    const started = transitionFixCase(fixCase, { type: "dedupe_started" });
    if (!started.ok) {
      return { enqueued: false, phase: fixCase.phase, reason: started.reason };
    }
    phaseState = started.next;
  }

  const toolOutcomes = await resolveToolOutcomes(db, incidentId, incident, deps);
  const handoff = buildFixCaseHandoff({
    incidentId,
    diagnostics: incident?.diagnostics,
    triage: incident?.triage,
    adminPrompt: incident?.adminPrompt,
    toolOutcomes,
    liveSummary: typeof deps.liveSummary === "string" ? deps.liveSummary : "",
  });

  const dedupe =
    deps.dedupe ??
    ((query) =>
      dedupeFixCaseCode({
        ...query,
        githubToken: deps.githubToken,
        fetch: deps.fetch,
        github: deps.github ?? {
          findMergedOrOpenFix: (githubQuery) =>
            findGithubMergedOrOpenFix({
              ...githubQuery,
              githubToken: deps.githubToken,
              repoUrl: deps.repositoryUrl,
              fetch: deps.fetch,
            }),
        },
        cursor: deps.cursor,
      }));

  let decision;
  try {
    decision = await dedupe({
      incident: { ...incident, fixCase: phaseState },
      handoff,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "fix_case_dedupe_failed";
    return blockFixCase({
      db,
      incidentId,
      deps,
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code,
    });
  }

  const updatedAt = now().toISOString();

  if (decision?.action === "skip_already_fixed") {
    const noticeId = supportNoticeId(deps.generateId);
    const persisted = await persistUnlessLaunchOwns({
      db,
      incidentId,
      phaseState,
      deps,
      writeIncident,
      buildNext: (current) => {
        const next = transitionFixCase(current, { type: "already_fixed" });
        const prUrl = decision.prUrl ?? current.prUrl ?? null;
        const pr = prUrl ? ` ${prUrl}` : "";
        const stored = {
          ...(next.ok ? next.next : { ...current, phase: "already_fixed" }),
          phase: "already_fixed",
          prUrl,
          dedupeResult: decision,
          updatedAt,
        };
        return attachSupportNotice(stored, {
          id: noticeId,
          text: `A fix for this incident is already merged.${pr}`,
          kind: "status",
        }).fixCase;
      },
    });
    if (!persisted.ok) {
      return { enqueued: false, phase: persisted.phase, reason: persisted.reason };
    }
    const stored = persisted.stored;
    await deliverAttachedSupportNotice({
      db,
      incidentId,
      deps,
      effect: noticeOn(stored, noticeId),
      fixCase: stored,
      appendSupportMessage,
      writeIncident,
      now,
    });
    return { enqueued: false, phase: "already_fixed", prUrl: stored.prUrl ?? null };
  }

  if (decision?.action === "skip_in_flight") {
    const noticeId = supportNoticeId(deps.generateId);
    const persisted = await persistUnlessLaunchOwns({
      db,
      incidentId,
      phaseState,
      deps,
      writeIncident,
      buildNext: (current) => {
        const next = transitionFixCase(current, { type: "code_pr_recorded" });
        const prUrl = decision.prUrl ?? current.prUrl ?? null;
        const pr = prUrl ? ` ${prUrl}` : "";
        const stored = {
          ...(next.ok ? next.next : { ...current, phase: "code_pr_open" }),
          prUrl,
          dedupeResult: decision,
          updatedAt,
        };
        return attachSupportNotice(stored, {
          id: noticeId,
          text: `A fix for this incident is already in progress.${pr}`,
          kind: "status",
        }).fixCase;
      },
    });
    if (!persisted.ok) {
      return { enqueued: false, phase: persisted.phase, reason: persisted.reason };
    }
    const stored = persisted.stored;
    await deliverAttachedSupportNotice({
      db,
      incidentId,
      deps,
      effect: noticeOn(stored, noticeId),
      fixCase: stored,
      appendSupportMessage,
      writeIncident,
      now,
    });
    return { enqueued: false, phase: stored.phase, prUrl: stored.prUrl ?? null };
  }

  const launchCode = deps.launchCode ?? ((launchInput) => launchFixCaseCode(launchInput, deps));
  const claim = await claimFixCaseCodeLaunch(
    db,
    incidentId,
    { ...incident, fixCase: phaseState },
    now,
    deps,
  );
  if (!claim.ok) {
    return { enqueued: false, phase: claim.phase, reason: claim.reason };
  }
  if (claim.fixCase) {
    phaseState = claim.fixCase;
  }

  let launched;
  try {
    launched = await launchCode({ handoff, incidentId, incident });
  } catch (error) {
    const code = resolveCursorLaunchFailureCode(error);
    const lastError = cannedCursorLaunchLastError(code);
    return blockFixCase({
      db,
      incidentId,
      deps,
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code,
      agentPatch: {
        status: "failed",
        error: code,
        lastError,
        upstreamDetail: null,
        cursorAgentId: null,
        cursorAgentUrl: null,
        cursorRunId: null,
        source: "fix_case",
      },
    });
  }

  const runId = nonEmpty(launched?.runId);
  if (!runId) {
    const missingCode = "code_launch_missing_run";
    return blockFixCase({
      db,
      incidentId,
      deps,
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code: missingCode,
      agentPatch: {
        status: "failed",
        error: missingCode,
        lastError: cannedCursorLaunchLastError(missingCode),
        upstreamDetail: null,
        cursorAgentId: null,
        cursorAgentUrl: null,
        cursorRunId: null,
        source: "fix_case",
      },
    });
  }

  const agentId = nonEmpty(launched?.agentId) || null;
  const noticeId = supportNoticeId(deps.generateId);
  const runningText = "A durable code fix is running.";
  const buildRunning = (base) => {
    const started = transitionFixCase(base, { type: "code_started" });
    return attachSupportNotice(
      {
        ...(started.ok ? started.next : { ...base, phase: "code_running" }),
        codeAgentId: agentId,
        codeRunId: runId,
        codeClaimToken: null,
        prUrl: null,
        blockReason: null,
        needsOrphanReconcile: false,
        orphanCodeAgentId: null,
        orphanCodeRunId: null,
        dedupeResult: decision ?? { action: "launch" },
        updatedAt,
      },
      { id: noticeId, text: runningText, runId, kind: "status" },
      deps.generateId,
      now,
    );
  };
  const agentPatch = {
    status: "launched",
    cursorAgentId: agentId,
    cursorAgentUrl: launched?.agentUrl ?? null,
    cursorRunId: runId,
    launchedAt: updatedAt,
    source: "fix_case",
    error: null,
    upstreamDetail: null,
    lastError: null,
  };
  let stored = null;
  let runningNotice = null;
  let wroteCodeRunning = false;
  const runTransaction = resolveRunTransaction(db, deps);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      if (typeof runTransaction === "function") {
        const ref = incidentDocRef(db, incidentId);
        const committed = await runTransaction(async (transaction) => {
          const snap = await transaction.get(ref);
          const fresh = snap?.exists ? (snap.data() ?? {}) : {};
          const current = readFixCase(snap?.exists ? fresh : { fixCase: phaseState });
          const attached = buildRunning(current);
          await transaction.set(
            ref,
            { fixCase: attached.fixCase, agent: agentPatch, updatedAt },
            { merge: true },
          );
          return attached;
        });
        stored = committed.fixCase;
        runningNotice = committed.effect;
      } else {
        const attached = buildRunning(phaseState);
        stored = attached.fixCase;
        runningNotice = attached.effect;
        await writeIncident({
          fixCase: stored,
          agent: agentPatch,
          updatedAt,
        });
      }
      wroteCodeRunning = true;
      break;
    } catch {
      wroteCodeRunning = false;
    }
  }
  if (!wroteCodeRunning || !stored || !runningNotice) {
    return compensateOrphanCodeLaunch({
      incidentId,
      phaseState,
      agentId,
      runId,
      updatedAt,
      deps,
      writeIncident,
    });
  }
  await deliverAttachedSupportNotice({
    db,
    incidentId,
    deps,
    effect: runningNotice,
    fixCase: stored,
    appendSupportMessage,
    writeIncident,
    now,
  });
  return {
    enqueued: true,
    phase: "code_running",
    agentId,
    agentUrl: launched?.agentUrl ?? null,
    runId,
  };
}

async function compensateOrphanCodeLaunch({
  incidentId,
  phaseState,
  agentId,
  runId,
  updatedAt,
  deps,
  writeIncident,
}) {
  const stop = await stopCursorCloudAgent(
    { apiKey: deps.apiKey, agentId: agentId ?? "", baseUrl: deps.baseUrl },
    { fetch: deps.fetch },
  );
  const agentGone = stop?.reason === "not_found";
  const blocked = transitionFixCase(phaseState, { type: "blocked" });
  const orphanFixCase = {
    ...(blocked.ok ? blocked.next : { ...phaseState, phase: "blocked" }),
    phase: "blocked",
    blockReason: "orphan_code_launch",
    orphanCodeAgentId: agentGone ? null : agentId,
    orphanCodeRunId: agentGone ? null : runId,
    needsOrphanReconcile: !agentGone,
    codeClaimToken: null,
    updatedAt,
  };
  try {
    await writeIncident({ fixCase: orphanFixCase, updatedAt });
  } catch {
    console.error(
      "[fixCaseOrchestrator] orphan code launch unpersisted",
      incidentId,
      agentId,
      runId,
    );
    return {
      enqueued: false,
      reason: "orphan_code_launch_unpersisted",
      orphanCodeAgentId: agentId,
      orphanCodeRunId: runId,
    };
  }
  return { enqueued: false, phase: "blocked", reason: "orphan_code_launch" };
}
