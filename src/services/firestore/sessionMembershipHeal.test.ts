import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionRecord } from "../../domain/map/annotations";
import { bindLiveAuth, resetLiveAuthUidForTests } from "../core/firebase/liveAuthUid";

const membership = vi.hoisted(() => ({
  ensureRemoteSessionWriteAccess: vi.fn(),
  resolveRemoteSessionMembership: vi.fn(),
}));

vi.mock("./sessions/membership", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sessions/membership")>()),
  ensureRemoteSessionWriteAccess: membership.ensureRemoteSessionWriteAccess,
  resolveRemoteSessionMembership: membership.resolveRemoteSessionMembership,
}));
vi.mock("./sessions/shared", () => ({
  isFirestorePermissionDenied: (error: unknown) =>
    (error as { code?: string } | null)?.code === "permission-denied",
}));
vi.mock("./firestoreSessions", () => ({}));

import { isFinalSessionHealFailure } from "./sessionHealFailure";
import { withSessionWriteAccess } from "./sessionMembershipHeal";

function session(memberRoles: Record<string, "seeker" | "hider">): SessionRecord {
  return {
    id: "sess-1",
    code: "ABCD",
    memberUids: Object.keys(memberRoles),
    memberRoles,
  } as unknown as SessionRecord;
}

describe("withSessionWriteAccess", () => {
  beforeEach(() => {
    membership.resolveRemoteSessionMembership.mockReset();
    membership.ensureRemoteSessionWriteAccess.mockReset();
  });

  it("heals a drifted hider with the old uid's role", async () => {
    const drifted = session({ host: "seeker", "old-hider": "hider" });
    const healed = session({ host: "seeker", "new-hider": "hider" });
    membership.ensureRemoteSessionWriteAccess.mockResolvedValue({
      session: healed,
      uid: "new-hider",
    });
    const write = vi.fn().mockResolvedValue(undefined);

    await withSessionWriteAccess({
      session: drifted,
      uid: "new-hider",
      myUid: "old-hider",
      onSessionChange: vi.fn(),
      write,
    });

    expect(membership.ensureRemoteSessionWriteAccess).toHaveBeenCalledWith(
      drifted,
      "new-hider",
      "hider",
      { returningMemberUid: "old-hider", persistedMyUid: "old-hider" },
    );
    expect(write).toHaveBeenCalledWith("sess-1", "new-hider");
  });

  it("keeps the new uid's role on retry when the session is already healed", async () => {
    const alreadyHealed = session({ host: "seeker", "new-hider": "hider" });
    membership.resolveRemoteSessionMembership.mockResolvedValue({
      session: alreadyHealed,
      uid: "new-hider",
    });
    const write = vi
      .fn()
      .mockRejectedValueOnce({ code: "permission-denied" })
      .mockResolvedValueOnce(undefined);

    await withSessionWriteAccess({
      session: alreadyHealed,
      uid: "new-hider",
      myUid: "old-hider",
      onSessionChange: vi.fn(),
      write,
    });

    expect(membership.ensureRemoteSessionWriteAccess).not.toHaveBeenCalled();
    expect(membership.resolveRemoteSessionMembership).toHaveBeenCalledWith(
      alreadyHealed,
      "new-hider",
      "hider",
      expect.anything(),
    );
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("heals a stale caller uid with the live uid", async () => {
    const stale = session({ host: "seeker", "old-hider": "hider" });
    membership.ensureRemoteSessionWriteAccess.mockResolvedValue({
      session: session({ host: "seeker", "new-hider": "hider" }),
      uid: "new-hider",
    });
    bindLiveAuth({ currentUser: { uid: "new-hider" } }, () => () => {});
    const onSessionChange = vi.fn();

    try {
      await withSessionWriteAccess({
        session: stale,
        uid: "old-hider",
        onSessionChange,
        write: vi.fn().mockResolvedValue(undefined),
      });
    } finally {
      resetLiveAuthUidForTests();
    }

    expect(membership.ensureRemoteSessionWriteAccess).toHaveBeenCalledWith(
      stale,
      "new-hider",
      "hider",
      { returningMemberUid: "old-hider", persistedMyUid: "old-hider" },
    );
    expect(onSessionChange).toHaveBeenCalledOnce();
  });

  it("forwards the membership uid to onSessionChange and write", async () => {
    const drifted = session({ host: "seeker", "old-hider": "hider" });
    const healed = session({ host: "seeker", "new-hider": "hider" });
    membership.ensureRemoteSessionWriteAccess.mockResolvedValue({
      session: healed,
      uid: "healed-hider",
    });
    const onSessionChange = vi.fn();
    const write = vi.fn().mockResolvedValue(undefined);

    await withSessionWriteAccess({
      session: drifted,
      uid: "new-hider",
      myUid: "old-hider",
      onSessionChange,
      write,
    });

    expect(onSessionChange).toHaveBeenCalledWith(healed, "healed-hider");
    expect(write).toHaveBeenCalledWith("sess-1", "healed-hider");
  });

  it("retries the write with the uid returned by the second heal", async () => {
    const alreadyHealed = session({ host: "seeker", "new-hider": "hider" });
    membership.resolveRemoteSessionMembership.mockResolvedValue({
      session: alreadyHealed,
      uid: "retry-hider",
    });
    const write = vi
      .fn()
      .mockRejectedValueOnce({ code: "permission-denied" })
      .mockResolvedValueOnce(undefined);

    await withSessionWriteAccess({
      session: alreadyHealed,
      uid: "new-hider",
      myUid: "old-hider",
      onSessionChange: vi.fn(),
      write,
    });

    expect(write).toHaveBeenNthCalledWith(1, "sess-1", "new-hider");
    expect(write).toHaveBeenNthCalledWith(2, "sess-1", "retry-hider");
  });

  it("rethrows the same heal error and marks it", async () => {
    const drifted = session({ host: "seeker", "old-hider": "hider" });
    const failure = new Error("heal failed");
    membership.ensureRemoteSessionWriteAccess.mockRejectedValue(failure);

    await expect(
      withSessionWriteAccess({
        session: drifted,
        uid: "new-hider",
        myUid: "old-hider",
        onSessionChange: vi.fn(),
        write: vi.fn(),
      }),
    ).rejects.toBe(failure);
    expect(isFinalSessionHealFailure(failure)).toBe(true);
  });

  it("does not mark a write rejection", async () => {
    const alreadyHealed = session({ host: "seeker", "new-hider": "hider" });
    const failure = new Error("write failed");
    const write = vi.fn().mockRejectedValue(failure);

    await expect(
      withSessionWriteAccess({
        session: alreadyHealed,
        uid: "new-hider",
        myUid: "old-hider",
        onSessionChange: vi.fn(),
        write,
      }),
    ).rejects.toBe(failure);
    expect(isFinalSessionHealFailure(failure)).toBe(false);
  });
});
