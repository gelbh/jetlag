import assert from "node:assert/strict";
import test from "node:test";
import { stopCursorCloudAgent } from "../../incident/cursorCloudAgentStop.mjs";

test("stopCursorCloudAgent is a no-op without fetch", async () => {
  const result = await stopCursorCloudAgent({ apiKey: "cursor-test-key", agentId: "bc-orphan" });
  assert.deepEqual(result, { ok: false, reason: "unsupported" });
});

test("stopCursorCloudAgent treats HTTP 404 as a confirmed stop", async () => {
  const result = await stopCursorCloudAgent(
    { apiKey: "cursor-test-key", agentId: "bc-orphan" },
    {
      fetch: async () => ({ ok: false, status: 404 }),
    },
  );
  assert.deepEqual(result, { ok: true });
});

test("stopCursorCloudAgent does not throw when fetch rejects", async () => {
  const result = await stopCursorCloudAgent(
    { apiKey: "cursor-test-key", agentId: "bc-orphan" },
    {
      fetch: async () => {
        throw new Error("network down");
      },
    },
  );
  assert.deepEqual(result, { ok: false, reason: "stop_failed" });
});
