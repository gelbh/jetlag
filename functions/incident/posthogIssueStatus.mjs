import { fetchWithTimeout } from "../lib/fetchWithTimeout.mjs";

export const POSTHOG_ISSUES_API =
  "https://eu.posthog.com/api/projects/232295/error_tracking/issues";
export const POSTHOG_ISSUE_STATUS_INVALID = "POSTHOG_ISSUE_STATUS_INVALID";
export const POSTHOG_SYNC_MISCONFIGURED = "POSTHOG_SYNC_MISCONFIGURED";
export const POSTHOG_ISSUE_PATCH_FAILED = "POSTHOG_ISSUE_PATCH_FAILED";

const ALLOWED = new Set(["suppressed", "resolved", "active"]);
const FETCH_TIMEOUT_MS = 2_000;

/**
 * PATCH a PostHog Error Tracking issue status (EU project 232295).
 *
 * @param {{
 *   fetch?: typeof fetchWithTimeout,
 *   apiKey: string,
 *   issueId: string,
 *   status: "suppressed" | "resolved" | "active",
 * }} input
 */
export async function patchPosthogIssueStatus(input) {
  const { issueId, status } = input;
  const apiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  if (!apiKey) {
    throw new Error(POSTHOG_SYNC_MISCONFIGURED);
  }
  if (!ALLOWED.has(status)) {
    throw new Error(POSTHOG_ISSUE_STATUS_INVALID);
  }
  if (typeof issueId !== "string" || issueId.length === 0) {
    throw new Error(POSTHOG_ISSUE_STATUS_INVALID);
  }

  const fetchImpl = input.fetch ?? fetchWithTimeout;
  const response = await fetchImpl(
    `${POSTHOG_ISSUES_API}/${encodeURIComponent(issueId)}/`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status }),
    },
    FETCH_TIMEOUT_MS,
  );

  if (!response.ok) {
    const error = new Error(`${POSTHOG_ISSUE_PATCH_FAILED}:${response.status}`);
    error.status = response.status;
    throw error;
  }
}
