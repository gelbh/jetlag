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

test("readFixCase normalizes orphan reconcile fields", () => {
  const fixCase = readFixCase({
    fixCase: {
      phase: "blocked",
      needsOrphanReconcile: true,
      orphanCodeAgentId: "  bc-orphan  ",
      orphanCodeRunId: " run-orphan ",
    },
  });
  assert.equal(fixCase.needsOrphanReconcile, true);
  assert.equal(fixCase.orphanCodeAgentId, "bc-orphan");
  assert.equal(fixCase.orphanCodeRunId, "run-orphan");

  const junk = readFixCase({
    fixCase: {
      phase: "blocked",
      needsOrphanReconcile: "yes",
      orphanCodeAgentId: "  ",
      orphanCodeRunId: 12,
    },
  });
  assert.equal(junk.needsOrphanReconcile, false);
  assert.equal(junk.orphanCodeAgentId, null);
  assert.equal(junk.orphanCodeRunId, null);

  const untouched = readFixCase({ fixCase: { phase: "live_done" } });
  assert.equal("needsOrphanReconcile" in untouched, false);
  assert.equal("orphanCodeAgentId" in untouched, false);
  assert.equal("orphanCodeRunId" in untouched, false);
});

test("readFixCase normalizes pending support effects", () => {
  const fixCase = readFixCase({
    fixCase: {
      phase: "code_pr_open",
      hasPendingEffects: true,
      pendingEffects: [
        {
          id: " fx-1 ",
          type: "support_notice",
          kind: "status",
          text: "A pull request is open",
          runId: " run-1 ",
        },
      ],
    },
  });
  assert.equal(fixCase.hasPendingEffects, true);
  assert.equal(fixCase.pendingEffects.length, 1);
  assert.equal(fixCase.pendingEffects[0].id, "fx-1");
  assert.equal(fixCase.pendingEffects[0].runId, "run-1");
  assert.equal(fixCase.pendingEffects[0].text, "A pull request is open");
  assert.equal(fixCase.pendingEffects[0].type, "support_notice");

  const junk = readFixCase({
    fixCase: {
      phase: "blocked",
      hasPendingEffects: "yes",
      pendingEffects: [{ id: " ", text: "drop" }, "nope"],
    },
  });
  assert.equal(junk.hasPendingEffects, false);
  assert.deepEqual(junk.pendingEffects, []);

  const untouched = readFixCase({ fixCase: { phase: "live_done" } });
  assert.equal("hasPendingEffects" in untouched, false);
  assert.equal("pendingEffects" in untouched, false);
});

test("force_code from live_running goes to deduping", () => {
  const result = transitionFixCase(
    { phase: "live_running", codeAgentId: "bc-dead", blockReason: "code_run_error" },
    { type: "force_code" },
  );
  assert.equal(result.ok, true);
  assert.equal(result.next.phase, "deduping");
});
