/**
 * Plan-included Cloud Agents model pin (cheapest pool option among Grok/Composer).
 * Omitting model lets Cursor default to auto-smart, which fails for this account.
 */
export const CURSOR_CLOUD_AGENT_MODEL = Object.freeze({
  id: "composer-2.5",
  params: Object.freeze([{ id: "fast", value: "true" }]),
});

const FAST_PARAM = Object.freeze({ id: "fast", value: "true" });

/**
 * @param {{ modelId?: string | null }} [input]
 * @returns {{ id: string, params: Array<{ id: string, value: string }> }}
 */
export function resolveCursorCloudAgentModel(input = {}) {
  const raw = typeof input?.modelId === "string" ? input.modelId.trim() : "";
  return {
    id: raw || CURSOR_CLOUD_AGENT_MODEL.id,
    params: [FAST_PARAM],
  };
}
