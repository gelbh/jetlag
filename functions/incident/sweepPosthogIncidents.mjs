import { fetchWithTimeout } from "../lib/fetchWithTimeout.mjs";
import { POSTHOG_ISSUES_API } from "./posthogIssueStatus.mjs";
import { updateIncidentStatusHandler } from "./updateIncidentStatus.mjs";

export const POSTHOG_SWEEP_UID = "system:posthog-sweep";
export const POSTHOG_SWEEP_MAX_PER_RUN = 50;
export const POSTHOG_SWEEP_AUTH_FAILED = "POSTHOG_SWEEP_AUTH_FAILED";

const FETCH_TIMEOUT_MS = 2_000;
/** Same allowlist as ingestPosthogAlert (desk “PostHog issue” links). */
const POSTHOG_ISSUE_URL_PREFIX = "https://eu.posthog.com/";

/** PostHog issue status → incident status. Anything unmapped leaves the incident open. */
const TARGET_STATUS = {
  resolved: "resolved",
  suppressed: "dismissed",
  archived: "dismissed",
};

/**
 * Merge PostHog issue body into stored `posthogIssue`.
 * Only string/number values overwrite; `null`/missing keep the stored value
 * (retrieve GET often returns `description: null` with no aggregations).
 *
 * @param {Record<string, unknown>} existing
 * @param {Record<string, unknown>} body
 */
export function enrichPosthogIssueFromBody(existing, body) {
  const next = {
    id: existing.id,
    name: existing.name,
    url: existing.url ?? null,
    description: existing.description ?? null,
    firstSeen: existing.firstSeen ?? null,
    lastSeen: existing.lastSeen ?? null,
  };
  if (typeof existing.occurrences === "number" && Number.isFinite(existing.occurrences)) {
    next.occurrences = existing.occurrences;
  }
  if (typeof body.name === "string" && body.name.trim()) {
    next.name = body.name;
  }
  if (typeof body.url === "string" && body.url.startsWith(POSTHOG_ISSUE_URL_PREFIX)) {
    next.url = body.url;
  }
  if (typeof body.description === "string") {
    next.description = body.description;
  }
  if (typeof body.first_seen === "string") {
    next.firstSeen = body.first_seen;
  }
  if (typeof body.last_seen === "string") {
    next.lastSeen = body.last_seen;
  }
  const aggregations =
    body.aggregations && typeof body.aggregations === "object" ? body.aggregations : null;
  const occurrences =
    typeof body.occurrences === "number"
      ? body.occurrences
      : typeof aggregations?.occurrences === "number"
        ? aggregations.occurrences
        : null;
  if (typeof occurrences === "number" && Number.isFinite(occurrences)) {
    next.occurrences = occurrences;
  }
  return next;
}

/** Stable compare so enrich can skip no-op writes (and avoid bumping desk sort). */
export function posthogIssueEqual(a, b) {
  const norm = (issue) =>
    JSON.stringify({
      id: issue?.id ?? null,
      name: issue?.name ?? null,
      url: issue?.url ?? null,
      description: issue?.description ?? null,
      firstSeen: issue?.firstSeen ?? null,
      lastSeen: issue?.lastSeen ?? null,
      occurrences:
        typeof issue?.occurrences === "number" && Number.isFinite(issue.occurrences)
          ? issue.occurrences
          : null,
    });
  return norm(a) === norm(b);
}

async function readPosthogIssue(fetchImpl, apiKey, incidentId, issueId) {
  try {
    const response = await fetchImpl(
      `${POSTHOG_ISSUES_API}/${encodeURIComponent(issueId)}/`,
      { headers: { Authorization: `Bearer ${apiKey}` } },
      FETCH_TIMEOUT_MS,
    );
    if (!response.ok) {
      console.warn("[sweepPosthogIncidents] PostHog lookup failed:", incidentId, response.status);
      return {
        status: null,
        body: null,
        authFailed: response.status === 401 || response.status === 403,
      };
    }
    const body = await response.json();
    return {
      status: typeof body?.status === "string" ? body.status : null,
      body: body && typeof body === "object" ? body : null,
      authFailed: false,
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    console.warn("[sweepPosthogIncidents] PostHog lookup threw:", incidentId, name);
    return { status: null, body: null, authFailed: false };
  }
}

/**
 * Close `open` PostHog-alert incidents whose PostHog issue is resolved, suppressed or archived.
 * Goes through `updateIncidentStatusHandler` so transitions and the system message stay in one place.
 * When the issue stays open, persists enrich fields from the GET body.
 *
 * @param db Firestore admin instance or compatible mock
 * @param deps { apiKey, fetch?, now?, updateIncidentStatus? }
 */
export async function sweepPosthogIncidents(db, deps) {
  const fetchImpl = deps.fetch ?? fetchWithTimeout;
  const updateStatus = deps.updateIncidentStatus ?? updateIncidentStatusHandler;
  const snapshot = await db.collection("incidents").where("status", "==", "open").get();
  const candidates = snapshot.docs
    .filter((doc) => {
      const data = doc.data() ?? {};
      return data.source === "posthog_alert" && typeof data.posthogIssue?.id === "string";
    })
    .slice(0, POSTHOG_SWEEP_MAX_PER_RUN);

  const counts = { checked: 0, resolved: 0, dismissed: 0, skipped: 0 };
  let authFailed = false;
  // Sequential on purpose: one PostHog API call at a time, and 50 lookups × 2s timeout fit the 120s run.
  for (let i = 0; i < candidates.length; i += 1) {
    const doc = candidates[i];
    counts.checked += 1;
    const data = doc.data() ?? {};
    const lookup = await readPosthogIssue(fetchImpl, deps.apiKey, doc.id, data.posthogIssue.id);
    authFailed ||= lookup.authFailed;
    if (lookup.authFailed) {
      counts.skipped += 1 + (candidates.length - i - 1);
      break;
    }
    const posthogStatus = lookup.status;
    const target = posthogStatus ? TARGET_STATUS[posthogStatus] : undefined;
    if (!target) {
      if (lookup.body) {
        try {
          const ref = db.collection("incidents").doc(doc.id);
          // Re-read before write so a delayed GET cannot clobber newer metadata
          // from an overlapping sweep (null/missing fields keep stored values).
          const fresh = await ref.get();
          const current = fresh.exists ? (fresh.data()?.posthogIssue ?? data.posthogIssue) : null;
          if (current && typeof current.id === "string") {
            const enriched = enrichPosthogIssueFromBody(current, lookup.body);
            if (!posthogIssueEqual(current, enriched)) {
              // Leave updatedAt alone so daily enrich does not crowd the desk's
              // orderBy(updatedAt).limit(50) window ahead of player reports.
              await ref.update({ posthogIssue: enriched });
            }
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          console.warn("[sweepPosthogIncidents] enrich failed:", doc.id, detail);
        }
      }
      counts.skipped += 1;
      continue;
    }
    try {
      await updateStatus(
        db,
        { incidentId: doc.id, status: target, uid: POSTHOG_SWEEP_UID },
        { now: deps.now, posthogSync: "skip" },
      );
      counts[target] += 1;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[sweepPosthogIncidents] status update failed:", doc.id, detail);
      counts.skipped += 1;
    }
  }

  console.log("[sweepPosthogIncidents]", JSON.stringify(counts));
  if (authFailed) {
    throw new Error(POSTHOG_SWEEP_AUTH_FAILED);
  }
  return counts;
}
