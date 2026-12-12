export function buildFixCaseHandoff(input) {
  const source = input && typeof input === "object" ? input : {};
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
    toolOutcomes: Array.isArray(source.toolOutcomes) ? source.toolOutcomes.slice() : [],
    liveSummary: typeof source.liveSummary === "string" ? source.liveSummary : "",
  };
}
