import assert from "node:assert/strict";
import test from "node:test";
import { CURSOR_HOTFIX_MISCONFIGURED } from "../../incident/launchCursorHotfix.mjs";
import {
  CURSOR_HOTFIX_ALREADY_LAUNCHED,
  launchIncidentCursorAgentHandler,
} from "../../incident/launchIncidentCursorAgent.mjs";
import { INCIDENT_NOT_FOUND } from "../../incident/postIncidentMessage.mjs";

test("launchIncidentCursorAgentHandler rejects empty incidentId", async () => {
  await assert.rejects(
    launchIncidentCursorAgentHandler({}, { incidentId: "  ", uid: "admin-1" }),
    (error) => error.message === INCIDENT_NOT_FOUND,
  );
});

test("launchIncidentCursorAgentHandler force-launches with forcedByUid", async () => {
  const launches = [];
  const result = await launchIncidentCursorAgentHandler(
    {},
    { incidentId: "inc-1", uid: "admin-9" },
    {
      forceLaunchCursorHotfix: async (_db, input, deps) => {
        launches.push({ input, deps });
        return {
          launched: true,
          agentId: "bc-1",
          agentUrl: "https://cursor.com/agents/bc-1",
          runId: "run-1",
        };
      },
      launchDeps: { apiKey: "k", repositoryUrl: "https://github.com/gelbh/jetlag" },
    },
  );

  assert.equal(result.launched, true);
  assert.equal(result.agentId, "bc-1");
  assert.equal(result.status, "launched");
  assert.equal(launches.length, 1);
  assert.equal(launches[0].input.forcedByUid, "admin-9");
  assert.equal(launches[0].input.incidentId, "inc-1");
  assert.equal(launches[0].input.force, undefined);
});

test("launchIncidentCursorAgentHandler maps not_found", async () => {
  await assert.rejects(
    launchIncidentCursorAgentHandler(
      {},
      { incidentId: "missing", uid: "admin-1" },
      {
        forceLaunchCursorHotfix: async () => ({
          launched: false,
          reason: "not_found",
          code: "CURSOR_HOTFIX_SKIPPED",
        }),
      },
    ),
    (error) => error.message === INCIDENT_NOT_FOUND,
  );
});

test("launchIncidentCursorAgentHandler maps already_launched", async () => {
  await assert.rejects(
    launchIncidentCursorAgentHandler(
      {},
      { incidentId: "inc-1", uid: "admin-1" },
      {
        forceLaunchCursorHotfix: async () => ({
          launched: false,
          reason: "already_launched",
          agentId: "bc-existing",
          code: "CURSOR_HOTFIX_SKIPPED",
        }),
      },
    ),
    (error) => error.message === CURSOR_HOTFIX_ALREADY_LAUNCHED,
  );
});

test("launchIncidentCursorAgentHandler force-enqueues FixCase code", async () => {
  const calls = [];
  const db = {
    collection() {
      return {
        doc() {
          return {
            get: async () => ({
              exists: true,
              data: () => ({
                fixCase: { phase: "live_done", pendingDurable: true },
                triage: { outcome: "agent", reason: "clear_bug" },
                adminPrompt: "summary",
                diagnostics: {},
              }),
            }),
          };
        },
      };
    },
  };
  const result = await launchIncidentCursorAgentHandler(
    db,
    { incidentId: "inc-1", uid: "admin-9" },
    {
      maybeEnqueueFixCaseCode: async (_db, incidentId, incident, deps) => {
        calls.push({
          incidentId,
          phase: incident.fixCase.phase,
          forceCode: deps.forceCode,
          apiKey: deps.apiKey,
        });
        return {
          enqueued: true,
          phase: "code_running",
          agentId: "bc-code",
          agentUrl: "https://cursor.com/agents/bc-code",
          runId: "run-1",
        };
      },
      launchDeps: { apiKey: "k", repositoryUrl: "https://github.com/gelbh/jetlag" },
    },
  );
  assert.equal(result.launched, true);
  assert.equal(result.agentId, "bc-code");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].forceCode, true);
  assert.equal(calls[0].incidentId, "inc-1");
  assert.equal(calls[0].apiKey, "k");
});

test("launchIncidentCursorAgentHandler maps FixCase misconfigured", async () => {
  const db = {
    collection() {
      return {
        doc() {
          return {
            get: async () => ({
              exists: true,
              data: () => ({ fixCase: { phase: "idle" } }),
            }),
          };
        },
      };
    },
  };
  await assert.rejects(
    launchIncidentCursorAgentHandler(
      db,
      { incidentId: "inc-1", uid: "admin-1" },
      {
        maybeEnqueueFixCaseCode: async () => ({
          enqueued: false,
          code: CURSOR_HOTFIX_MISCONFIGURED,
        }),
      },
    ),
    (error) => error.message === CURSOR_HOTFIX_MISCONFIGURED,
  );
});

test("launchIncidentCursorAgentHandler maps misconfigured", async () => {
  await assert.rejects(
    launchIncidentCursorAgentHandler(
      {},
      { incidentId: "inc-1", uid: "admin-1" },
      {
        forceLaunchCursorHotfix: async () => ({
          launched: false,
          code: CURSOR_HOTFIX_MISCONFIGURED,
        }),
      },
    ),
    (error) => error.message === CURSOR_HOTFIX_MISCONFIGURED,
  );
});
