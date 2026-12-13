import assert from "node:assert/strict";
import test from "node:test";
import { FIX_CASE_PHASES, readFixCase, transitionFixCase } from "../../incident/fixCase.mjs";

test("readFixCase defaults to idle", () => {
  assert.equal(readFixCase({}).phase, "idle");
});

test("live_running → live_done on live_finished", () => {
  const result = transitionFixCase({ phase: "live_running" }, { type: "live_finished" });
  assert.equal(result.ok, true);
  assert.equal(result.next.phase, "live_done");
});

test("rejects live_finished from idle", () => {
  const result = transitionFixCase({ phase: "idle" }, { type: "live_finished" });
  assert.equal(result.ok, false);
});

test("FIX_CASE_PHASES includes already_fixed", () => {
  assert.ok(FIX_CASE_PHASES.includes("already_fixed"));
});

test("force_code from deduping stays deduping", () => {
  const result = transitionFixCase(
    { phase: "deduping", codeClaimToken: "claim-1" },
    { type: "force_code" },
  );
  assert.equal(result.ok, true);
  assert.equal(result.next.phase, "deduping");
  assert.equal(result.next.codeClaimToken, "claim-1");
});

test("force_code from live_running goes to deduping", () => {
  const result = transitionFixCase(
    { phase: "live_running", codeAgentId: "bc-dead", blockReason: "code_run_error" },
    { type: "force_code" },
  );
  assert.equal(result.ok, true);
  assert.equal(result.next.phase, "deduping");
});
