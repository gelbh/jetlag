import { assertFails } from "@firebase/rules-unit-testing";
import { describe, it } from "vitest";
import { adminContext, bindRulesTestEnv } from "./helpers";

describe("firestore.rules — opsNoticeTemplates", () => {
  const rules = bindRulesTestEnv();

  async function seedTemplate() {
    await rules.testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection("opsNoticeTemplates").doc("pause").set({
        label: "Pause",
        text: "Pause play.",
        tone: "warn",
        ttlSeconds: 60,
        active: true,
        sortOrder: 0,
        updatedAt: "2026-01-01T00:00:00.000Z",
        updatedByUid: "admin-1",
      });
    });
  }

  it("rejects member and admin-claim client read and write", async () => {
    await seedTemplate();
    for (const ctx of [
      rules.testEnv.authenticatedContext("player-1"),
      adminContext(rules.testEnv),
    ]) {
      const col = ctx.firestore().collection("opsNoticeTemplates");
      await assertFails(col.doc("pause").get());
      await assertFails(col.get());
      await assertFails(col.doc("x").set({ label: "X" }));
      await assertFails(col.doc("pause").update({ label: "Nope" }));
      await assertFails(col.doc("pause").delete());
    }
  });
});
