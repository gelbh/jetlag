import assert from "node:assert/strict";
import test from "node:test";
import { resolveCursorCloudAgentModel } from "../../incident/cursorCloudAgentModel.mjs";

test("resolveCursorCloudAgentModel uses non-default override id", () => {
  const model = resolveCursorCloudAgentModel({ modelId: "grok-something" });
  assert.equal(model.id, "grok-something");
  assert.ok(model.params.some((param) => param.id === "fast" && param.value === "true"));
});

test("resolveCursorCloudAgentModel blank falls back to composer-2.5 with fast", () => {
  const model = resolveCursorCloudAgentModel({ modelId: "  " });
  assert.equal(model.id, "composer-2.5");
  assert.ok(model.params.some((param) => param.id === "fast" && param.value === "true"));
});

test("resolveCursorCloudAgentModel missing modelId falls back to composer-2.5 with fast", () => {
  const omitted = resolveCursorCloudAgentModel();
  const empty = resolveCursorCloudAgentModel({});
  for (const model of [omitted, empty]) {
    assert.equal(model.id, "composer-2.5");
    assert.ok(model.params.some((param) => param.id === "fast" && param.value === "true"));
  }
});
