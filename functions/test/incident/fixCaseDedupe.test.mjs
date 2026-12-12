import assert from "node:assert/strict";
import test from "node:test";
import { dedupeFixCaseCode } from "../../incident/fixCaseDedupe.mjs";

test("skips when fixCase already has prUrl", async () => {
  const result = await dedupeFixCaseCode({
    incident: {
      fixCase: { phase: "code_pr_open", prUrl: "https://github.com/gelbh/jetlag/pull/1176" },
    },
    handoff: { incidentId: "c8f27d3a" },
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
