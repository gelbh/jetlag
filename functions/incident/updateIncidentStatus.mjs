import { randomUUID } from "node:crypto";
import { POSTHOG_SYNC_MISCONFIGURED } from "./posthogIssueStatus.mjs";
import { INCIDENT_NOT_FOUND } from "./postIncidentMessage.mjs";

export const INCIDENT_STATUS_TARGETS = new Set(["resolved", "dismissed", "chatting"]);

export const INCIDENT_INVALID_STATUS = "INCIDENT_INVALID_STATUS";
export const INCIDENT_INVALID_TRANSITION = "INCIDENT_INVALID_TRANSITION";

const CLOSE_FROM = new Set(["open", "chatting", "mitigating", "hotfix_pending"]);

const REOPEN_FROM = new Set(["resolved", "dismissed"]);

const STATUS_LABELS = {
  resolved: "Incident marked resolved",
  dismissed: "Incident dismissed",
  chatting: "Incident reopened",
};

/**
 * @param {unknown} sync
 * @param {Record<string, unknown>} incident
 * @param {string} status
 */
async function syncPosthogIssueIfNeeded(sync, incident, status) {
  if (sync === "skip" || sync == null) {
    return;
  }
  const posthogStatusByIncident = {
    dismissed: "suppressed",
    resolved: "resolved",
    chatting: "active",
  };
  const posthogStatus = posthogStatusByIncident[status];
  if (posthogStatus == null) {
    return;
  }
  const issueId = incident.posthogIssue?.id;
  if (typeof issueId !== "string" || issueId.length === 0) {
    return;
  }
  if (
    typeof sync !== "object" ||
    typeof sync.patch !== "function" ||
    typeof sync.apiKey !== "string" ||
    sync.apiKey.trim().length === 0
  ) {
    throw new Error(POSTHOG_SYNC_MISCONFIGURED);
  }
  try {
    await sync.patch({
      apiKey: sync.apiKey,
      issueId,
      status: posthogStatus,
      ...(sync.fetch ? { fetch: sync.fetch } : {}),
    });
  } catch (error) {
    if (error && typeof error === "object" && error.status === 404) {
      return;
    }
    throw error;
  }
}

/**
 * Admin-only incident status transitions for resolve / dismiss / reopen.
 *
 * @param db Firestore admin instance or compatible mock
 * @param input { incidentId, status, uid }
 * @param deps { now, generateId, notifyReporterResolved?, posthogSync? }
 */
export async function updateIncidentStatusHandler(db, input, deps = {}) {
  const { incidentId, status, uid } = input;
  if (!INCIDENT_STATUS_TARGETS.has(status)) {
    throw new Error(INCIDENT_INVALID_STATUS);
  }
  if (typeof incidentId !== "string" || incidentId.length === 0) {
    throw new Error(INCIDENT_NOT_FOUND);
  }

  const now = deps.now ?? (() => new Date());
  const generateId = deps.generateId ?? (() => randomUUID());
  const incidentRef = db.collection("incidents").doc(incidentId);
  const snapshot = await incidentRef.get();
  if (!snapshot.exists) {
    throw new Error(INCIDENT_NOT_FOUND);
  }

  const incident = snapshot.data() ?? {};
  const current = incident.status;
  if (status === "chatting") {
    if (!REOPEN_FROM.has(current)) {
      throw new Error(INCIDENT_INVALID_TRANSITION);
    }
  } else if (!CLOSE_FROM.has(current)) {
    throw new Error(INCIDENT_INVALID_TRANSITION);
  }

  await syncPosthogIssueIfNeeded(deps.posthogSync ?? "skip", incident, status);

  const nowIso = now().toISOString();
  await incidentRef.collection("messages").doc(generateId()).set({
    sender: "system",
    kind: "chat",
    text: STATUS_LABELS[status],
    createdAt: nowIso,
    createdByUid: uid,
  });

  await incidentRef.update({
    status,
    updatedAt: nowIso,
  });

  if (
    status === "resolved" &&
    typeof incident.reporterUid === "string" &&
    incident.reporterUid.length > 0 &&
    typeof deps.notifyReporterResolved === "function"
  ) {
    try {
      await deps.notifyReporterResolved({
        incidentId,
        reporterUid: incident.reporterUid,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn("[updateIncidentStatus] notifyReporterResolved failed:", detail);
    }
  }

  return { status };
}
