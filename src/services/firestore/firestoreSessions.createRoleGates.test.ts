import { FirebaseError } from "firebase/app";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "../../domain/map/annotations";
import { AUTH_FAILURE_MESSAGE } from "./sessions/shared";

const getDoc = vi.hoisted(() => vi.fn());
const setDoc = vi.hoisted(() => vi.fn(async () => undefined));
const updateDoc = vi.hoisted(() => vi.fn(async () => undefined));
const deleteDoc = vi.hoisted(() => vi.fn(async () => undefined));
const batchSet = vi.hoisted(() => vi.fn());
const batchCommit = vi.hoisted(() => vi.fn(async () => undefined));
const writeBatch = vi.hoisted(() =>
  vi.fn(() => ({
    set: batchSet,
    commit: batchCommit,
  })),
);
const initSessionRoleGates = vi.hoisted(() => vi.fn());
const clientEnvUsesFirebaseEmulator = vi.hoisted(() => vi.fn(() => false));
const forceRefreshIdToken = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../../config/env", () => ({
  clientEnvUsesFirebaseEmulator,
}));

vi.mock("../core/firebase/firebase", () => ({
  getFirestoreDb: () => ({}),
  getFirebaseAuth: () => ({ currentUser: null }),
}));

vi.mock("../session/lifecycle/rolePasscodeLifecycle", () => ({
  initSessionRoleGates,
}));

vi.mock("../core/auth/forceRefreshIdToken", () => ({
  forceRefreshIdToken,
}));

const ensureMemberProof = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("./memberProofs", () => ({ ensureMemberProof }));

vi.mock("firebase/firestore", () => ({
  arrayUnion: vi.fn((value: unknown) => value),
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  })),
  deleteField: vi.fn(() => ({ __deleteField: true })),
  deleteDoc,
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    id: segments.at(-1) ?? "doc",
    path: segments.join("/"),
  })),
  getDoc,
  getDocFromServer: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  setDoc,
  updateDoc,
  writeBatch,
}));

import { createRemoteSession } from "./firestoreSessions";

const AREA: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-6.3, 53.3],
      [-6.2, 53.3],
      [-6.2, 53.4],
      [-6.3, 53.4],
      [-6.3, 53.3],
    ],
  ],
};

describe("createRemoteSession role-gate bootstrap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clientEnvUsesFirebaseEmulator.mockReturnValue(false);
    getDoc.mockResolvedValue({ exists: () => false });
    setDoc.mockResolvedValue(undefined);
    batchCommit.mockResolvedValue(undefined);
    forceRefreshIdToken.mockClear();
    initSessionRoleGates.mockResolvedValue({
      observerPasscode: "OBSV",
      rolePasscode: "ROLE",
    });
  });

  it("skips gate init on emulator and returns ungated session", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(true);

    const session = await createRemoteSession(AREA, "host-1");

    expect(initSessionRoleGates).not.toHaveBeenCalled();
    expect(session.roleGates).toBeUndefined();
    expect(batchCommit).toHaveBeenCalled();
  });

  it("stamps roleGates after successful init outside emulator", async () => {
    const session = await createRemoteSession(AREA, "host-1");

    expect(initSessionRoleGates).toHaveBeenCalledOnce();
    expect(session.roleGates).toEqual({
      version: 1,
      leaders: { seeker: "host-1" },
    });
  });

  it("refreshes auth and retries create writes after permission-denied", async () => {
    batchCommit
      .mockRejectedValueOnce(
        new FirebaseError("permission-denied", "Missing or insufficient permissions."),
      )
      .mockResolvedValue(undefined);

    await expect(createRemoteSession(AREA, "host-1")).resolves.toMatchObject({
      hostUid: "host-1",
    });

    expect(forceRefreshIdToken).toHaveBeenCalledOnce();
    expect(batchCommit).toHaveBeenCalledTimes(2);
  });

  it("throws auth failure when create writes stay permission-denied", async () => {
    batchCommit.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );

    await expect(createRemoteSession(AREA, "host-1")).rejects.toThrow(AUTH_FAILURE_MESSAGE);
    expect(initSessionRoleGates).not.toHaveBeenCalled();
  });

  it("rolls back session docs when init fails outside emulator", async () => {
    initSessionRoleGates.mockRejectedValueOnce(new Error("functions down"));

    await expect(createRemoteSession(AREA, "host-1")).rejects.toThrow(/Couldn't set up role codes/);

    expect(updateDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "ended",
      }),
    );
    expect(deleteDoc).toHaveBeenCalled();
  });

  it("persists castleSiege mode fields and observer host on create", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(true);

    const dials = {
      zoneRadiusMeters: 500,
      turnLengthSeconds: 300,
      maxRounds: 12,
      beltWidthMeters: 200,
      breachToleranceMeters: 50,
      siegeLimitSeconds: 1800,
    };

    const session = await createRemoteSession(
      AREA,
      "host-1",
      "free",
      undefined,
      "seeker",
      "medium",
      {},
      "imperial",
      undefined,
      {
        mode: "castleSiege",
        hostCastleSiegeRole: "teamB",
        seriesLength: 3,
        setupMode: "fairSplit",
        dials,
      },
    );

    expect(session).toMatchObject({
      mode: "castleSiege",
      memberRoles: { "host-1": "observer" },
      castleSiegeRoles: { "host-1": "teamB" },
      seriesLength: 3,
      gameIndex: 1,
      score: { teamA: 0, teamB: 0 },
      setupMode: "fairSplit",
      dials,
    });

    expect(batchSet).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: "castleSiege",
        memberRoles: { "host-1": "observer" },
        castleSiegeRoles: { "host-1": "teamB" },
        seriesLength: 3,
        gameIndex: 1,
        score: { teamA: 0, teamB: 0 },
        setupMode: "fairSplit",
        dials,
      }),
    );

    const [, codePayload] = batchSet.mock.calls[1] ?? [];
    expect(codePayload).toMatchObject({
      mode: "castleSiege",
      seriesLength: 3,
      status: "active",
    });
    expect(codePayload).not.toHaveProperty("castleSiegeRoles");
  });

  it("defaults castleSiege host team to teamA and BO1 scoreboard", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(true);

    const session = await createRemoteSession(
      AREA,
      "host-1",
      "free",
      undefined,
      "seeker",
      "medium",
      {},
      "imperial",
      undefined,
      { mode: "castleSiege" },
    );

    expect(session.mode).toBe("castleSiege");
    expect(session.memberRoles).toEqual({ "host-1": "observer" });
    expect(session.castleSiegeRoles).toEqual({ "host-1": "teamA" });
    expect(session.seriesLength).toBe(1);
    expect(session.gameIndex).toBe(1);
    expect(session.score).toEqual({ teamA: 0, teamB: 0 });
    expect(session.setupMode).toBeUndefined();

    const [, codePayload] = batchSet.mock.calls[1] ?? [];
    expect(codePayload).toMatchObject({
      mode: "castleSiege",
      seriesLength: 1,
    });
  });

  it("calls initSessionRoleGates for castleSiege outside emulator and stamps team leader", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(false);

    const session = await createRemoteSession(
      AREA,
      "host-1",
      "free",
      undefined,
      "seeker",
      "medium",
      {},
      "imperial",
      undefined,
      { mode: "castleSiege", hostCastleSiegeRole: "teamA" },
    );

    expect(initSessionRoleGates).toHaveBeenCalledOnce();
    expect(initSessionRoleGates).toHaveBeenCalledWith(session.id);
    expect(session.memberRoles).toEqual({ "host-1": "observer" });
    expect(session.roleGates).toEqual({
      version: 1,
      leaders: { teamA: "host-1" },
    });
    expect(updateDoc).not.toHaveBeenCalled();
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it("stamps teamB leader when host picks teamB outside emulator", async () => {
    const session = await createRemoteSession(
      AREA,
      "host-2",
      "free",
      undefined,
      "seeker",
      "medium",
      {},
      "imperial",
      undefined,
      { mode: "castleSiege", hostCastleSiegeRole: "teamB" },
    );

    expect(session.roleGates).toEqual({
      version: 1,
      leaders: { teamB: "host-2" },
    });
  });

  it("keeps classic create free of castleSiege fields", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(true);

    const session = await createRemoteSession(AREA, "host-1");

    expect(session.mode).toBeUndefined();
    expect(session.castleSiegeRoles).toBeUndefined();
    expect(session.memberRoles).toEqual({ "host-1": "seeker" });

    const [, payload] = batchSet.mock.calls[0] ?? [];
    expect(payload).not.toHaveProperty("mode");
    expect(payload).not.toHaveProperty("castleSiegeRoles");
    expect(payload).not.toHaveProperty("seriesLength");
    expect(payload).not.toHaveProperty("gameIndex");
    expect(payload).not.toHaveProperty("score");
    expect(payload).not.toHaveProperty("setupMode");

    const [, codePayload] = batchSet.mock.calls[1] ?? [];
    expect(codePayload).not.toHaveProperty("mode");
    expect(codePayload).not.toHaveProperty("seriesLength");
    expect(codePayload).not.toHaveProperty("castleSiegeRoles");
  });

  it("creates the host's heal proof after the session batch commits", async () => {
    clientEnvUsesFirebaseEmulator.mockReturnValue(true);

    const session = await createRemoteSession(AREA, "host-1");

    expect(ensureMemberProof).toHaveBeenCalledWith(session.id, "host-1");
    expect(batchCommit.mock.invocationCallOrder[0]).toBeLessThan(
      ensureMemberProof.mock.invocationCallOrder[0],
    );
  });

  it("creates the castleSiege observer host's heal proof outside emulator", async () => {
    const session = await createRemoteSession(
      AREA,
      "host-1",
      "free",
      undefined,
      "seeker",
      "medium",
      {},
      "imperial",
      undefined,
      { mode: "castleSiege" },
    );

    expect(session.memberRoles).toEqual({ "host-1": "observer" });
    expect(ensureMemberProof).toHaveBeenCalledWith(session.id, "host-1");
    expect(initSessionRoleGates.mock.invocationCallOrder[0]).toBeLessThan(
      ensureMemberProof.mock.invocationCallOrder[0],
    );
  });

  it("creates no heal proof when role gate setup fails and the create rolls back", async () => {
    initSessionRoleGates.mockRejectedValue(new Error("internal"));

    await expect(createRemoteSession(AREA, "host-1")).rejects.toThrow(
      "Couldn't set up role codes for this session. Try creating again.",
    );

    expect(ensureMemberProof).not.toHaveBeenCalled();
  });
});
