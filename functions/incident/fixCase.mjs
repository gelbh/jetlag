export const FIX_CASE_CODE_CLAIM_TTL_MS = 2 * 60 * 1000;

export const FIX_CASE_PHASES = Object.freeze([
  "idle",
  "live_running",
  "live_done",
  "deduping",
  "code_running",
  "code_pr_open",
  "already_fixed",
  "blocked",
  "closed",
]);

const PHASE_SET = new Set(FIX_CASE_PHASES);

const TRANSITIONS = Object.freeze({
  live_started: Object.freeze({
    idle: "live_running",
    live_done: "live_running",
    blocked: "live_running",
  }),
  live_finished: Object.freeze({
    live_running: "live_done",
  }),
  dedupe_started: Object.freeze({
    idle: "deduping",
    live_done: "deduping",
  }),
  already_fixed: Object.freeze({
    deduping: "already_fixed",
    code_pr_open: "already_fixed",
  }),
  code_started: Object.freeze({
    deduping: "code_running",
  }),
  code_pr_recorded: Object.freeze({
    deduping: "code_pr_open",
    code_running: "code_pr_open",
    live_running: "code_pr_open",
    live_done: "code_pr_open",
    blocked: "code_pr_open",
  }),
  blocked: Object.freeze({
    idle: "blocked",
    live_running: "blocked",
    live_done: "blocked",
    deduping: "blocked",
    code_running: "blocked",
    code_pr_open: "blocked",
  }),
  closed: Object.freeze({
    idle: "closed",
    live_running: "closed",
    live_done: "closed",
    deduping: "closed",
    code_running: "closed",
    code_pr_open: "closed",
    already_fixed: "closed",
    blocked: "closed",
  }),
  reopen_live: Object.freeze({
    idle: "live_running",
    live_done: "live_running",
    blocked: "live_running",
    already_fixed: "live_running",
    closed: "live_running",
    code_pr_open: "live_running",
  }),
  force_code: Object.freeze({
    idle: "deduping",
    live_running: "deduping",
    live_done: "deduping",
    blocked: "deduping",
    already_fixed: "deduping",
    deduping: "deduping",
  }),
});

export function fixCaseCodeClaimIsFresh(fixCase, now = new Date()) {
  const token = typeof fixCase?.codeClaimToken === "string" ? fixCase.codeClaimToken.trim() : "";
  if (!token) {
    return false;
  }
  const claimAt =
    typeof fixCase?.codeClaimAt === "string" ? Date.parse(fixCase.codeClaimAt) : Number.NaN;
  if (Number.isNaN(claimAt)) {
    return false;
  }
  const clock = typeof now === "function" ? now() : now;
  const nowMs = clock instanceof Date ? clock.getTime() : Number(clock);
  if (!Number.isFinite(nowMs)) {
    return false;
  }
  return nowMs - claimAt < FIX_CASE_CODE_CLAIM_TTL_MS;
}

export function fixCaseCodeHistoryIsTerminal(fixCase) {
  const phase = PHASE_SET.has(fixCase?.phase) ? fixCase.phase : "idle";
  if (phase === "code_running" || phase === "code_pr_open") {
    return false;
  }
  if (phase === "blocked") {
    return true;
  }
  const blockReason = typeof fixCase?.blockReason === "string" ? fixCase.blockReason.trim() : "";
  if (blockReason) {
    return true;
  }
  const dedupe = fixCase?.dedupeResult;
  return Boolean(dedupe && typeof dedupe === "object" && dedupe.action === "blocked");
}

function normalizedOrphanId(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizePendingEffects(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const effects = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const text = typeof item.text === "string" ? item.text : "";
    if (!id || !text) {
      continue;
    }
    const effect = { id, text };
    if (typeof item.type === "string" && item.type.trim()) {
      effect.type = item.type.trim();
    }
    if (typeof item.kind === "string" && item.kind.trim()) {
      effect.kind = item.kind.trim();
    }
    if (typeof item.runId === "string" && item.runId.trim()) {
      effect.runId = item.runId.trim();
    }
    if (typeof item.createdAt === "string" && item.createdAt.trim()) {
      effect.createdAt = item.createdAt.trim();
    }
    effects.push(effect);
  }
  return effects;
}

export function readFixCase(incident) {
  const raw = incident?.fixCase;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { phase: "idle" };
  }
  const phase = PHASE_SET.has(raw.phase) ? raw.phase : "idle";
  const fixCase = { ...raw, phase };
  if ("needsOrphanReconcile" in raw) {
    fixCase.needsOrphanReconcile = raw.needsOrphanReconcile === true;
  }
  if ("orphanCodeAgentId" in raw) {
    fixCase.orphanCodeAgentId = normalizedOrphanId(raw.orphanCodeAgentId);
  }
  if ("orphanCodeRunId" in raw) {
    fixCase.orphanCodeRunId = normalizedOrphanId(raw.orphanCodeRunId);
  }
  if ("pendingEffects" in raw || "hasPendingEffects" in raw) {
    fixCase.pendingEffects = normalizePendingEffects(raw.pendingEffects);
    fixCase.hasPendingEffects = fixCase.pendingEffects.length > 0;
  }
  return fixCase;
}

export function transitionFixCase(current, event) {
  const phase = PHASE_SET.has(current?.phase) ? current.phase : "idle";
  const type = typeof event?.type === "string" ? event.type : "";
  const nextPhase = TRANSITIONS[type]?.[phase];
  if (!nextPhase) {
    return { ok: false, reason: "illegal_transition" };
  }
  const base = current && typeof current === "object" && !Array.isArray(current) ? current : {};
  return {
    ok: true,
    next: { ...base, phase: nextPhase },
  };
}
