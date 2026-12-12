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
