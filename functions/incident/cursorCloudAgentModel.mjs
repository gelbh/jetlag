/**
 * Plan-included Cloud Agents model pin (cheapest pool option among Grok/Composer).
 * Omitting model lets Cursor default to auto-smart, which fails for this account.
 */
export const CURSOR_CLOUD_AGENT_MODEL = Object.freeze({
  id: "composer-2.5",
  params: Object.freeze([{ id: "fast", value: "true" }]),
});
