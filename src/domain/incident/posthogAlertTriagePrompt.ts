import { formatFreshnessAge } from "@/domain/admin/formatAdminFreshness";
import type { IncidentRecord } from "./incidentTypes";

export const POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY = "No open PostHog alert incidents.";

const OPEN = new Set(["resolved", "dismissed"]);

function isOpenPosthogAlert(incident: IncidentRecord): boolean {
  if (OPEN.has(incident.status)) {
    return false;
  }
  return incident.posthogIssue != null && typeof incident.posthogIssue.id === "string";
}

function orDash(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "—";
}

/**
 * Clipboard markdown for an external agent to triage/fix open PostHog-alert incidents.
 */
export function buildPosthogAlertTriagePrompt(
  incidents: readonly IncidentRecord[],
  { nowMs = Date.now() }: { nowMs?: number } = {},
): string {
  const open = incidents.filter(isOpenPosthogAlert);
  if (open.length === 0) {
    return POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY;
  }

  const lines = [
    "# PostHog alert triage",
    "",
    "Triage each open PostHog-alert incident below. For each: decide fix vs suppress-as-noise.",
    "For fixable items, propose a concrete code change in the jetlag repo (file + approach).",
    "Do not launch Cursor agents from this prompt alone.",
    "",
  ];

  for (const incident of open) {
    const issue = incident.posthogIssue!;
    lines.push(`## ${incident.id}`);
    lines.push("");
    lines.push(`- Name: ${orDash(issue.name)}`);
    lines.push(`- Description: ${orDash(issue.description)}`);
    lines.push(
      `- Occurrences: ${typeof issue.occurrences === "number" ? String(issue.occurrences) : "—"}`,
    );
    lines.push(`- First seen: ${orDash(issue.firstSeen)}`);
    lines.push(`- Last seen: ${orDash(issue.lastSeen)}`);
    lines.push(`- PostHog URL: ${orDash(issue.url)}`);
    lines.push(`- Age: ${formatFreshnessAge(incident.createdAt, nowMs)}`);
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}
