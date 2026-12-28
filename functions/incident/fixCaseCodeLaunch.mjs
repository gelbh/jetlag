import {
  buildCursorHotfixPrompt,
  CURSOR_HOTFIX_MISCONFIGURED,
  createCursorCloudAgent,
} from "./launchCursorHotfix.mjs";

export async function launchFixCaseCode(input, deps = {}) {
  const handoff = input?.handoff && typeof input.handoff === "object" ? input.handoff : {};
  const base = buildCursorHotfixPrompt({
    incidentId: typeof handoff.incidentId === "string" ? handoff.incidentId : "",
    diagnostics: handoff.diagnostics ?? {},
    triage: handoff.triage ?? {},
    adminPrompt: handoff.adminPrompt ?? "",
  });
  let toolJson = "[]";
  try {
    toolJson = JSON.stringify(Array.isArray(handoff.toolOutcomes) ? handoff.toolOutcomes : []);
  } catch {
    toolJson = "[]";
  }
  const liveSummary = typeof handoff.liveSummary === "string" ? handoff.liveSummary : "";
  const promptText = `${base}\n\n### FixCase handoff\n\n${liveSummary}\n\n${toolJson}`;

  const apiKey = typeof deps.apiKey === "string" ? deps.apiKey.trim() : "";
  const repositoryUrl = typeof deps.repositoryUrl === "string" ? deps.repositoryUrl.trim() : "";
  if (!apiKey || !repositoryUrl) {
    throw new Error(CURSOR_HOTFIX_MISCONFIGURED);
  }

  const create = deps.createCursorCloudAgent ?? createCursorCloudAgent;
  const incidentId = typeof handoff.incidentId === "string" ? handoff.incidentId : "";
  const result = await create(
    {
      apiKey,
      promptText,
      repositoryUrl,
      startingRef: deps.startingRef,
      autoCreatePR: deps.autoCreatePR,
      baseUrl: deps.baseUrl,
      modelId: deps.modelId,
      name: `Incident ${incidentId.slice(0, 8)} hotfix`,
    },
    { fetch: deps.fetch },
  );

  return {
    agentId: result.agentId,
    agentUrl: result.agentUrl ?? null,
    runId: result.runId ?? null,
  };
}
