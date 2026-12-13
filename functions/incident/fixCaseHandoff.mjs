import { SESSION_OPS_TOOL_IDS } from "./sessionOpsTools.mjs";

const SESSION_OPS_TOOL_ID_SET = new Set(SESSION_OPS_TOOL_IDS);
const TOOL_AUDIT_OUTCOME_LIMIT = 20;

export function toolOutcomesFromAuditRows(rows) {
  if (!Array.isArray(rows)) {
    return [];
  }
  const outcomes = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") {
      continue;
    }
    const toolId = typeof row.tool === "string" ? row.tool : "";
    if (!SESSION_OPS_TOOL_ID_SET.has(toolId)) {
      continue;
    }
    if (row.status !== "accepted" && row.status !== "rejected") {
      continue;
    }
    outcomes.push({ toolId, ok: row.status === "accepted" });
    if (outcomes.length >= TOOL_AUDIT_OUTCOME_LIMIT) {
      break;
    }
  }
  return outcomes;
}

export function cannedFixCaseLiveSummary(toolOutcomeCount = 0) {
  const count = Number.isInteger(toolOutcomeCount) && toolOutcomeCount > 0 ? toolOutcomeCount : 0;
  if (count === 0) {
    return "LIVE support run finished.";
  }
  return `LIVE support run finished. Tool outcomes: ${count}.`;
}

export function buildFixCaseHandoff(input) {
  const source = input && typeof input === "object" ? input : {};
  const toolOutcomes = Array.isArray(source.toolOutcomes) ? source.toolOutcomes.slice() : [];
  return {
    incidentId: typeof source.incidentId === "string" ? source.incidentId : "",
    diagnostics:
      source.diagnostics &&
      typeof source.diagnostics === "object" &&
      !Array.isArray(source.diagnostics)
        ? source.diagnostics
        : {},
    triage:
      source.triage && typeof source.triage === "object" && !Array.isArray(source.triage)
        ? source.triage
        : {},
    adminPrompt: typeof source.adminPrompt === "string" ? source.adminPrompt : "",
    toolOutcomes,
    liveSummary: cannedFixCaseLiveSummary(toolOutcomes.length),
  };
}
