import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "@/domain/device/changelog";
import { bindLiveAuth, resetLiveAuthUidForTests } from "@/services/core/firebase/liveAuthUid";
import { useSessionStore } from "@/state/sessionStore";
import { createTestRemoteSession } from "@/test/fixtures/sessions";
import { resetAllStores } from "@/test/helpers/storeReset";
import {
  ensureRemoteSessionMembership,
  ensureRemoteSessionWriteAccess,
  resolveRemoteSessionMembership,
} from "./membership";

const getRemoteSessionByIdFromServer = vi.hoisted(() => vi.fn());
const joinRemoteSessionByCode = vi.hoisted(() => vi.fn());
const ensureMemberProof = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../memberProofs", () => ({ ensureMemberProof }));

vi.mock("@/services/core/firebase/firebase", () => ({
  getFirestoreDb: () => ({}),
}));

vi.mock("./join", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./join")>()),
  getRemoteSessionByIdFromServer,
  joinRemoteSessionByCode,
}));

describe("ensureRemoteSessionWriteAccess offline shortcut", () => {
  let onLine = true;

  beforeEach(() => {
    resetAllStores();
    // resetAllStores keeps reachability; clear it so cases stay independent.
    useSessionStore.getState().setNetworkReachable(null);
    onLine = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
    getRemoteSessionByIdFromServer.mockReset();
    ensureMemberProof.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("trusts the caller's cached member session when unreachable", async () => {
    const session = createTestRemoteSession({ memberUids: ["user-host"] });
    useSessionStore.getState().setNetworkReachable(false);

    const result = await ensureRemoteSessionWriteAccess(session, "user-host", "seeker");

    expect(result).toEqual({ session, uid: "user-host" });
    expect(getRemoteSessionByIdFromServer).not.toHaveBeenCalled();
  });

  it("trusts the cached member session when the browser is offline", async () => {
    const session = createTestRemoteSession({ memberUids: ["user-host"] });
    onLine = false;

    await ensureRemoteSessionWriteAccess(session, "user-host", "seeker");

    expect(getRemoteSessionByIdFromServer).not.toHaveBeenCalled();
  });

  it("still reads the server when online", async () => {
    const session = createTestRemoteSession({ memberUids: ["user-host"] });
    getRemoteSessionByIdFromServer.mockResolvedValue(session);

    await ensureRemoteSessionWriteAccess(session, "user-host", "seeker");

    expect(getRemoteSessionByIdFromServer).toHaveBeenCalledTimes(1);
  });

  it("does not trust the cache when offline and the uid is not a cached member", async () => {
    const session = createTestRemoteSession({ memberUids: ["someone-else"] });
    useSessionStore.getState().setNetworkReachable(false);
    getRemoteSessionByIdFromServer.mockRejectedValue(new Error("unavailable"));

    await expect(ensureRemoteSessionWriteAccess(session, "user-host", "seeker")).rejects.toThrow(
      "unavailable",
    );
    expect(getRemoteSessionByIdFromServer).toHaveBeenCalledTimes(1);
  });

  it("does not trust a cached session that has ended", async () => {
    const session = createTestRemoteSession({
      memberUids: ["user-host"],
      endedAt: new Date().toISOString(),
    });
    useSessionStore.getState().setNetworkReachable(false);
    getRemoteSessionByIdFromServer.mockRejectedValue(new Error("unavailable"));

    await expect(ensureRemoteSessionWriteAccess(session, "user-host", "seeker")).rejects.toThrow(
      "unavailable",
    );
  });

  it("never trusts the cache for a membership heal, even offline", async () => {
    const session = createTestRemoteSession({ memberUids: ["user-host"] });
    useSessionStore.getState().setNetworkReachable(false);
    getRemoteSessionByIdFromServer.mockResolvedValue(session);

    await ensureRemoteSessionMembership(session, "user-host", "seeker");

    expect(getRemoteSessionByIdFromServer).toHaveBeenCalledTimes(1);
  });

  it("repairs the member's heal proof when the uid is already a member", async () => {
    const session = createTestRemoteSession({ memberUids: ["user-host"] });
    getRemoteSessionByIdFromServer.mockResolvedValue(session);

    await ensureRemoteSessionMembership(session, "user-host", "seeker");

    expect(ensureMemberProof).toHaveBeenCalledWith(session.id, "user-host");
  });
});

describe("ensureRemoteSessionMembership with live auth", () => {
  const session = createTestRemoteSession({ memberUids: ["old"] });

  beforeEach(() => {
    resetAllStores();
    useSessionStore.getState().setNetworkReachable(null);
    getRemoteSessionByIdFromServer.mockReset();
    getRemoteSessionByIdFromServer.mockResolvedValue(session);
    joinRemoteSessionByCode.mockReset();
    joinRemoteSessionByCode.mockResolvedValue({
      status: "joined",
      session: createTestRemoteSession({ memberUids: ["new"] }),
    });
    bindLiveAuth({ currentUser: { uid: "new" } }, () => () => {});
  });

  afterEach(() => {
    resetLiveAuthUidForTests();
  });

  it("joins with the live uid when the caller passes the stale returning uid", async () => {
    await ensureRemoteSessionMembership(session, "old", "seeker", {
      returningMemberUid: "old",
      persistedMyUid: "old",
    });

    expect(joinRemoteSessionByCode).toHaveBeenCalledWith(
      session.code,
      "new",
      "seeker",
      APP_VERSION,
      {
        returningMemberUid: "old",
        persistedMyUid: "old",
      },
    );
  });

  it("treats a stale caller uid as the returning member when no options are given", async () => {
    await ensureRemoteSessionMembership(session, "old", "seeker");

    expect(joinRemoteSessionByCode).toHaveBeenCalledWith(
      session.code,
      "new",
      "seeker",
      APP_VERSION,
      {
        returningMemberUid: "old",
        persistedMyUid: "old",
      },
    );
  });

  it("does not trust an offline cached session that only lists the stale uid", async () => {
    useSessionStore.getState().setNetworkReachable(false);

    await ensureRemoteSessionWriteAccess(session, "old", "seeker");

    expect(getRemoteSessionByIdFromServer).toHaveBeenCalledTimes(1);
  });

  it("returns the live uid it resolved even when live auth changes again during join", async () => {
    const joined = createTestRemoteSession({ memberUids: ["new"] });
    const auth = { currentUser: { uid: "new" } };
    bindLiveAuth(auth, () => () => {});
    joinRemoteSessionByCode.mockImplementation(async () => {
      auth.currentUser = { uid: "newer" };
      return { status: "joined", session: joined };
    });

    const result = await resolveRemoteSessionMembership(session, "old", "seeker", {
      returningMemberUid: "old",
      persistedMyUid: "old",
    });

    expect(result).toEqual({ session: joined, uid: "new" });
  });
});
