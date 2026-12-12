/**
 * Admin force-launch of Cursor coding agent for an incident.
 * AuthZ (admin) is enforced by the callable wrapper.
 */

import { maybeEnqueueFixCaseCode } from "./fixCaseOrchestrator.mjs";
import {
  CURSOR_HOTFIX_FAILED,
  CURSOR_HOTFIX_MISCONFIGURED,
  CURSOR_HOTFIX_SKIPPED,
} from "./launchCursorHotfix.mjs";
import { INCIDENT_NOT_FOUND } from "./postIncidentMessage.mjs";

export const CURSOR_HOTFIX_ALREADY_LAUNCHED = "CURSOR_HOTFIX_ALREADY_LAUNCHED";

/**
 * @param db
 * @param {{ incidentId: string, uid: string }} input
 * @param {{
 *   forceLaunchCursorHotfix?: Function,
 *   launchDeps?: object,
 * }} [deps]
 */
export async function launchIncidentCursorAgentHandler(db, input, deps = {}) {
  const incidentId = typeof input?.incidentId === "string" ? input.incidentId.trim() : "";
  const uid = typeof input?.uid === "string" ? input.uid : "";
  if (!incidentId) {
    throw new Error(INCIDENT_NOT_FOUND);
  }

  if (typeof deps.forceLaunchCursorHotfix === "function") {
    const result = await deps.forceLaunchCursorHotfix(
      db,
      {
        incidentId,
        forcedByUid: uid || null,
      },
      deps.launchDeps ?? {},
    );
    return mapCursorHotfixLaunchResult(result);
  }

  const snap = await db.collection("incidents").doc(incidentId).get();
  if (!snap.exists) {
    throw new Error(INCIDENT_NOT_FOUND);
  }
  const incident = snap.data() ?? {};
  const enqueue = deps.maybeEnqueueFixCaseCode ?? maybeEnqueueFixCaseCode;
  const result = await enqueue(db, incidentId, incident, {
    ...(deps.launchDeps ?? {}),
    forceCode: true,
    now: deps.now,
  });
  return mapFixCaseEnqueueResult(result);
}

function mapCursorHotfixLaunchResult(result) {
  if (result?.launched) {
    return {
      launched: true,
      agentId: result.agentId ?? null,
      agentUrl: result.agentUrl ?? null,
      runId: result.runId ?? null,
      status: "launched",
    };
  }
  if (result?.reason === "not_found" || result?.reason === "no_incident") {
    throw new Error(INCIDENT_NOT_FOUND);
  }
  if (result?.reason === "already_launched") {
    throw new Error(CURSOR_HOTFIX_ALREADY_LAUNCHED);
  }
  if (result?.code === CURSOR_HOTFIX_MISCONFIGURED) {
    throw new Error(CURSOR_HOTFIX_MISCONFIGURED);
  }
  if (result?.code === CURSOR_HOTFIX_FAILED) {
    throw new Error(CURSOR_HOTFIX_FAILED);
  }
  throw new Error(CURSOR_HOTFIX_SKIPPED);
}

function mapFixCaseEnqueueResult(result) {
  if (result?.enqueued) {
    return {
      launched: true,
      agentId: result.agentId ?? null,
      agentUrl: result.agentUrl ?? null,
      runId: result.runId ?? null,
      status: "launched",
    };
  }
  if (result?.code === CURSOR_HOTFIX_MISCONFIGURED) {
    throw new Error(CURSOR_HOTFIX_MISCONFIGURED);
  }
  if (result?.code === CURSOR_HOTFIX_FAILED) {
    throw new Error(CURSOR_HOTFIX_FAILED);
  }
  if (result?.reason === "not_found" || result?.reason === "no_incident") {
    throw new Error(INCIDENT_NOT_FOUND);
  }
  if (result?.reason === "already_launched") {
    throw new Error(CURSOR_HOTFIX_ALREADY_LAUNCHED);
  }
  throw new Error(CURSOR_HOTFIX_SKIPPED);
}
