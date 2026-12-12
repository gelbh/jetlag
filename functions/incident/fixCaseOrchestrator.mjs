import { randomUUID } from "node:crypto";
import { fixCaseCodeHistoryIsTerminal, readFixCase, transitionFixCase } from "./fixCase.mjs";
import { launchFixCaseCode } from "./fixCaseCodeLaunch.mjs";
import { dedupeFixCaseCode, findGithubMergedOrOpenFix } from "./fixCaseDedupe.mjs";
import { buildFixCaseHandoff } from "./fixCaseHandoff.mjs";
import { appendSupportThreadMessage } from "./sessionOpsThread.mjs";

const QUIET_TERMINAL = new Set(["code_running", "code_pr_open", "already_fixed", "closed"]);
const CLAIMED_CODE_PHASES = new Set(["code_running", "code_pr_open", "already_fixed"]);
const CODE_CLAIM_TTL_MS = 2 * 60 * 1000;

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

function statusMessage(text, now) {
  return {
    sender: "system",
    kind: "status",
    visibility: "support",
    text,
    createdAt: now().toISOString(),
  };
}

function dedupingClaimIsCurrent(current, now) {
  if (current.phase !== "deduping" || !nonEmpty(current.codeClaimToken)) {
    return false;
  }
  const claimAt =
    typeof current.codeClaimAt === "string" ? Date.parse(current.codeClaimAt) : Number.NaN;
  if (Number.isNaN(claimAt)) {
    return false;
  }
  return now().getTime() - claimAt < CODE_CLAIM_TTL_MS;
}

async function claimFixCaseCodeLaunch(db, incidentId, incident, now, deps) {
  const runTransaction =
    deps.runTransaction ??
    (typeof db?.runTransaction === "function" ? (fn) => db.runTransaction(fn) : null);
  if (typeof runTransaction !== "function") {
    return { ok: true, fixCase: null };
  }
  const ref =
    typeof db?.collection === "function"
      ? db.collection("incidents").doc(incidentId)
      : { id: incidentId, path: `incidents/${incidentId}` };
  return runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const fresh = snap?.exists ? (snap.data() ?? {}) : {};
    const current = readFixCase(snap?.exists ? fresh : incident);
    const codeAgentIsLive =
      nonEmpty(current.codeAgentId) && current.phase !== "blocked" && current.phase !== "deduping";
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

async function blockFixCase({ writeIncident, appendSupportMessage, now, phaseState, code }) {
  const blocked = transitionFixCase(phaseState, { type: "blocked" });
  const updatedAt = now().toISOString();
  const stored = {
    ...(blocked.ok ? blocked.next : { ...phaseState, phase: "blocked" }),
    updatedAt,
    dedupeResult: { action: "blocked", reason: code },
  };
  await writeIncident({ fixCase: stored, updatedAt });
  await appendSupportMessage(statusMessage("The durable code fix is blocked.", now));
  return { enqueued: false, phase: "blocked", code };
}

export async function maybeEnqueueFixCaseCode(db, incidentId, incident, deps = {}) {
  const now = deps.now ?? (() => new Date());
  const fixCase = readFixCase(incident);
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

  const toolOutcomes = Array.isArray(deps.toolOutcomes)
    ? deps.toolOutcomes
    : Array.isArray(incident?.toolOutcomes)
      ? incident.toolOutcomes
      : [];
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
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code,
    });
  }

  const updatedAt = now().toISOString();

  if (decision?.action === "skip_already_fixed") {
    const next = transitionFixCase(phaseState, { type: "already_fixed" });
    const stored = {
      ...(next.ok ? next.next : { ...phaseState, phase: "already_fixed" }),
      phase: "already_fixed",
      prUrl: decision.prUrl ?? phaseState.prUrl ?? null,
      dedupeResult: decision,
      updatedAt,
    };
    await writeIncident({ fixCase: stored, updatedAt });
    const pr = stored.prUrl ? ` ${stored.prUrl}` : "";
    await appendSupportMessage(
      statusMessage(`A fix for this incident is already merged.${pr}`, now),
    );
    return { enqueued: false, phase: "already_fixed", prUrl: stored.prUrl ?? null };
  }

  if (decision?.action === "skip_in_flight") {
    const next = transitionFixCase(phaseState, { type: "code_pr_recorded" });
    const stored = {
      ...(next.ok ? next.next : { ...phaseState, phase: "code_pr_open" }),
      prUrl: decision.prUrl ?? phaseState.prUrl ?? null,
      dedupeResult: decision,
      updatedAt,
    };
    await writeIncident({ fixCase: stored, updatedAt });
    const pr = stored.prUrl ? ` ${stored.prUrl}` : "";
    await appendSupportMessage(
      statusMessage(`A fix for this incident is already in progress.${pr}`, now),
    );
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
    const code = error instanceof Error ? error.message : "CURSOR_HOTFIX_FAILED";
    return blockFixCase({
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code,
    });
  }

  const runId = nonEmpty(launched?.runId);
  if (!runId) {
    return blockFixCase({
      writeIncident,
      appendSupportMessage,
      now,
      phaseState,
      code: "code_launch_missing_run",
    });
  }

  const started = transitionFixCase(phaseState, { type: "code_started" });
  const stored = {
    ...(started.ok ? started.next : { ...phaseState, phase: "code_running" }),
    codeAgentId: launched?.agentId ?? null,
    codeRunId: runId,
    codeClaimToken: null,
    dedupeResult: decision ?? { action: "launch" },
    updatedAt,
  };
  await writeIncident({
    fixCase: stored,
    agent: {
      status: "launched",
      cursorAgentId: launched?.agentId ?? null,
      cursorAgentUrl: launched?.agentUrl ?? null,
      cursorRunId: runId,
      launchedAt: updatedAt,
      source: "fix_case",
    },
    updatedAt,
  });
  try {
    await appendSupportMessage(statusMessage("A durable code fix is running.", now));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("[fixCaseOrchestrator] code_running status append failed:", detail);
  }
  return {
    enqueued: true,
    phase: "code_running",
    agentId: launched?.agentId ?? null,
    agentUrl: launched?.agentUrl ?? null,
    runId,
  };
}
