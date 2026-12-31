import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSeedTargets } from "./seed-local.mjs";

describe("parseSeedTargets", () => {
  it("returns the explicit target list", () => {
    assert.deepEqual(parseSeedTargets(["--targets=base"]), ["base"]);
    assert.deepEqual(parseSeedTargets(["--targets=base,session"]), ["base", "session"]);
  });

  it("rejects a missing list, all, and unknown names", () => {
    assert.throws(() => parseSeedTargets([]), /--targets=/);
    assert.throws(() => parseSeedTargets(["--targets=all"]), /all/);
    assert.throws(() => parseSeedTargets(["--targets=base,insights"]), /insights/);
  });
});
