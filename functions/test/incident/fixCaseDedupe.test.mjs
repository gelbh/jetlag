import assert from "node:assert/strict";
import test from "node:test";
import { dedupeFixCaseCode } from "../../incident/fixCaseDedupe.mjs";

test("skips when fixCase already has an open prUrl", async () => {
  const result = await dedupeFixCaseCode({
    incident: {
      fixCase: { phase: "code_pr_open", prUrl: "https://github.com/gelbh/jetlag/pull/1176" },
    },
    handoff: { incidentId: "c8f27d3a" },
    fetch: async () => ({
      ok: true,
      json: async () => ({ state: "open", merged_at: null }),
    }),
  });
  assert.equal(result.action, "skip_in_flight");
  assert.match(result.prUrl, /1176/);
});

test("skips already_fixed when github reports merged incident PR", async () => {
  const result = await dedupeFixCaseCode({
    incident: { fixCase: { phase: "deduping" }, id: "c8f27d3a-26a9-4a9c-97b0-d907f470d4cd" },
    handoff: { incidentId: "c8f27d3a-26a9-4a9c-97b0-d907f470d4cd" },
    github: {
      findMergedOrOpenFix: async () => ({
        state: "merged",
        prUrl: "https://github.com/gelbh/jetlag/pull/1176",
      }),
    },
  });
  assert.equal(result.action, "skip_already_fixed");
});

test("launches when no match", async () => {
  const result = await dedupeFixCaseCode({
    incident: { fixCase: { phase: "deduping" } },
    handoff: { incidentId: "inc-new" },
    github: { findMergedOrOpenFix: async () => null },
    cursor: { findCodePrForIncident: async () => null },
  });
  assert.equal(result.action, "launch");
});

test("stored open PR URL that GitHub reports merged yields skip_already_fixed", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/1176";
  const result = await dedupeFixCaseCode({
    incident: {
      fixCase: { phase: "deduping", prUrl },
    },
    handoff: { incidentId: "c8f27d3a" },
    githubToken: "gh-test",
    fetch: async (url, init) => {
      assert.equal(url, "https://api.github.com/repos/gelbh/jetlag/pulls/1176");
      assert.equal(init?.headers?.Authorization, "Bearer gh-test");
      return {
        ok: true,
        json: async () => ({
          state: "closed",
          merged_at: "2026-12-14T11:00:00Z",
          html_url: prUrl,
        }),
      };
    },
  });
  assert.equal(result.action, "skip_already_fixed");
  assert.equal(result.prUrl, prUrl);
  assert.equal(result.reason, "merged");
});

test("stored PR URL that GitHub reports closed does not skip create", async () => {
  const result = await dedupeFixCaseCode({
    incident: {
      id: "inc-closed",
      fixCase: {
        phase: "deduping",
        prUrl: "https://github.com/gelbh/jetlag/pull/1177",
      },
    },
    handoff: { incidentId: "inc-closed" },
    fetch: async () => ({
      ok: true,
      json: async () => ({ state: "closed", merged_at: null }),
    }),
    github: { findMergedOrOpenFix: async () => null },
    cursor: { findCodePrForIncident: async () => null },
  });
  assert.equal(result.action, "launch");
});

test("closed stored branch PR does not skip create via the same cursor URL", async () => {
  const prUrl = "https://github.com/gelbh/jetlag/pull/1177";
  const result = await dedupeFixCaseCode({
    incident: {
      id: "inc-closed-branch",
      fixCase: { phase: "deduping" },
      agent: { git: { branches: [{ prUrl }] } },
    },
    handoff: { incidentId: "inc-closed-branch" },
    fetch: async () => ({
      ok: true,
      json: async () => ({ state: "closed", merged_at: null }),
    }),
    github: { findMergedOrOpenFix: async () => null },
  });
  assert.equal(result.action, "launch");
});

test("stored PR URL stays skip_in_flight when the GitHub GET fails", async () => {
  const result = await dedupeFixCaseCode({
    incident: {
      fixCase: {
        phase: "deduping",
        prUrl: "https://github.com/gelbh/jetlag/pull/1178",
      },
    },
    handoff: { incidentId: "inc-get-fail" },
    fetch: async () => {
      throw new Error("github down");
    },
  });
  assert.equal(result.action, "skip_in_flight");
  assert.match(result.prUrl, /1178/);
});
