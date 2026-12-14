import { assertFails } from "@firebase/rules-unit-testing";
import { describe, it } from "vitest";
import { adminContext, bindRulesTestEnv, seedSessionMembers, sessionPayload } from "./helpers";

describe("firestore.rules — session adminOps", () => {
  const rules = bindRulesTestEnv();

  async function seedAdminOp() {
    await rules.testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection("sessions").doc("session-1").set(sessionPayload("host-1"));
      await ctx
        .firestore()
        .collection("sessions")
        .doc("session-1")
        .collection("adminOps")
        .doc("op-1")
        .set({
          kind: "moderate",
          action: "end",
          at: "2026-01-01T00:00:00.000Z",
          byUid: "admin-1",
        });
    });
    await seedSessionMembers(rules.testEnv, {
      "host-1": "seeker",
      "hider-1": "hider",
    });
  }

  function opsCollection(db: ReturnType<ReturnType<typeof adminContext>["firestore"]>) {
    return db.collection("sessions").doc("session-1").collection("adminOps");
  }

  it("rejects member read and write of adminOps", async () => {
    await seedAdminOp();
    const member = rules.testEnv.authenticatedContext("hider-1");
    const ops = opsCollection(member.firestore());
    await assertFails(ops.doc("op-1").get());
    await assertFails(ops.get());
    await assertFails(
      ops.doc("op-2").set({
        kind: "board",
        action: "softDeleteAnnotation",
        at: "2026-01-01T00:01:00.000Z",
        byUid: "hider-1",
      }),
    );
    await assertFails(ops.doc("op-1").update({ summary: "tampered" }));
  });

  it("rejects an admin-claim client read and write of adminOps", async () => {
    await seedAdminOp();
    const admin = adminContext(rules.testEnv);
    const ops = opsCollection(admin.firestore());
    await assertFails(ops.doc("op-1").get());
    await assertFails(ops.get());
    await assertFails(
      ops.doc("op-2").set({
        kind: "notice",
        action: "publish",
        at: "2026-01-01T00:01:00.000Z",
        byUid: "admin-1",
      }),
    );
  });
});
