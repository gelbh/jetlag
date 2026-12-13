import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { stopCursorCloudAgent } from "../../incident/cursorCloudAgentStop.mjs";

describe("stopCursorCloudAgent fetch resolution", { concurrency: 1 }, () => {
  test("stopCursorCloudAgent is a no-op without fetch", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = undefined;
    try {
      const result = await stopCursorCloudAgent({
        apiKey: "cursor-test-key",
        agentId: "bc-orphan",
      });
      assert.deepEqual(result, { ok: false, reason: "unsupported" });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("stopCursorCloudAgent falls back to global fetch when deps.fetch is missing", async () => {
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      return { ok: true, status: 200 };
    };
    try {
      const result = await stopCursorCloudAgent({
        apiKey: "cursor-test-key",
        agentId: "bc-orphan",
      });
      assert.deepEqual(result, { ok: true });
      assert.equal(calls.length, 1);
      assert.equal(calls[0].method, "DELETE");
      assert.equal(calls[0].url, "https://api.cursor.com/v1/agents/bc-orphan");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("stopCursorCloudAgent treats HTTP 404 as a confirmed stop", async () => {
  const result = await stopCursorCloudAgent(
    { apiKey: "cursor-test-key", agentId: "bc-orphan" },
    {
      fetch: async () => ({ ok: false, status: 404 }),
    },
  );
  assert.deepEqual(result, { ok: true, reason: "not_found" });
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
