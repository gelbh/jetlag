import assert from "node:assert/strict";
import test from "node:test";
import { HttpsError } from "firebase-functions/v2/https";
import {
  INIT_ALREADY_INITIALIZED,
  INIT_NOT_HOST,
  initSessionRoleGatesHandler,
} from "../../session/initSessionRoleGates.mjs";

function buildMockDb({ sessionData, secretsExists = false }) {
  const sessionRef = { id: "sess-1", path: "sessions/sess-1" };
  const secretsRef = { id: "sess-1", path: "sessionRoleSecrets/sess-1" };
  let roleGatesWritten = null;
  let secretsWritten = null;
  let codeStamp = null;

  return {
    get roleGatesWritten() {
      return roleGatesWritten;
    },
    get secretsWritten() {
      return secretsWritten;
    },
    get codeStamp() {
      return codeStamp;
    },
    collection: (name) => {
      if (name === "sessions") {
        return { doc: () => sessionRef };
      }
      if (name === "sessionRoleSecrets") {
        return { doc: () => secretsRef };
      }
      if (name === "sessionCodes") {
        return {
          doc: (code) => ({
            set: async (payload, options) => {
              codeStamp = { code, payload, options };
            },
          }),
        };
      }
      throw new Error(`unexpected ${name}`);
    },
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => {
          if (ref === secretsRef) {
            return {
              exists: secretsExists,
              data: () => ({}),
            };
          }
          return {
            exists: true,
            data: () => sessionData,
          };
        },
        update: (_ref, payload) => {
          roleGatesWritten = payload.roleGates;
        },
        set: (_ref, payload) => {
          secretsWritten = payload;
        },
      };
      await fn(tx);
    },
  };
}

test("classic seeker host initializes role gates and secrets", async () => {
  const sessionData = {
    hostUid: "host-1",
    code: "WXYZ",
    memberRoles: { "host-1": "seeker" },
  };
  const db = buildMockDb({ sessionData });

  const result = await initSessionRoleGatesHandler(db, "host-1", "sess-1");

  assert.equal(typeof result.observerPasscode, "string");
  assert.equal(typeof result.rolePasscode, "string");
  assert.deepEqual(db.roleGatesWritten, {
    version: 1,
    leaders: { seeker: "host-1" },
  });
  assert.ok(db.secretsWritten?.observer?.code);
  assert.ok(db.secretsWritten?.seeker?.code);
  assert.equal(db.codeStamp, null);
});

test("classic observer host is rejected", async () => {
  const sessionData = {
    hostUid: "host-1",
    memberRoles: { "host-1": "observer" },
  };
  const db = buildMockDb({ sessionData });

  await assert.rejects(
    () => initSessionRoleGatesHandler(db, "host-1", "sess-1"),
    (error) =>
      error instanceof HttpsError &&
      error.code === "failed-precondition" &&
      error.message === "Host player role must be seeker or hider.",
  );
});

test("castleSiege teamA host mints seat secrets and team leader", async () => {
  const sessionData = {
    hostUid: "host-1",
    code: "ABCD",
    mode: "castleSiege",
    seriesLength: 3,
    memberRoles: { "host-1": "observer" },
    castleSiegeRoles: { "host-1": "teamA" },
  };
  const db = buildMockDb({ sessionData });

  const result = await initSessionRoleGatesHandler(db, "host-1", "sess-1");

  assert.equal(typeof result.observerPasscode, "string");
  assert.equal(typeof result.rolePasscode, "string");
  assert.notEqual(result.rolePasscode, result.observerPasscode);
  assert.equal(result.rolePasscode, db.secretsWritten?.teamA?.code);
  assert.deepEqual(db.roleGatesWritten, {
    version: 1,
    leaders: { teamA: "host-1" },
  });
  assert.ok(db.secretsWritten?.teamA?.code);
  assert.ok(db.secretsWritten?.teamB?.code);
  assert.ok(db.secretsWritten?.referee?.code);
  assert.ok(db.secretsWritten?.observer?.code);
  assert.equal(db.secretsWritten?.seeker, undefined);
  assert.equal(db.secretsWritten?.hider, undefined);
  assert.deepEqual(db.codeStamp, {
    code: "ABCD",
    payload: { mode: "castleSiege", seriesLength: 3 },
    options: { merge: true },
  });
});

test("castleSiege seeker classic host is rejected", async () => {
  const sessionData = {
    hostUid: "host-1",
    mode: "castleSiege",
    memberRoles: { "host-1": "seeker" },
    castleSiegeRoles: { "host-1": "teamA" },
  };
  const db = buildMockDb({ sessionData });

  await assert.rejects(
    () => initSessionRoleGatesHandler(db, "host-1", "sess-1"),
    (error) =>
      error instanceof HttpsError &&
      error.code === "failed-precondition" &&
      error.message === "Castle Siege host classic role must be observer.",
  );
});

test("castleSiege teamB host returns teamB passcode and leader", async () => {
  const sessionData = {
    hostUid: "host-1",
    mode: "castleSiege",
    memberRoles: { "host-1": "observer" },
    castleSiegeRoles: { "host-1": "teamB" },
  };
  const db = buildMockDb({ sessionData });

  const result = await initSessionRoleGatesHandler(db, "host-1", "sess-1");

  assert.equal(result.rolePasscode, db.secretsWritten?.teamB?.code);
  assert.deepEqual(db.roleGatesWritten, {
    version: 1,
    leaders: { teamB: "host-1" },
  });
});

test("non-host cannot initialize", async () => {
  const sessionData = {
    hostUid: "host-1",
    memberRoles: { "host-1": "seeker" },
  };
  const db = buildMockDb({ sessionData });

  await assert.rejects(
    () => initSessionRoleGatesHandler(db, "other", "sess-1"),
    (error) => error instanceof Error && error.message === INIT_NOT_HOST,
  );
});

test("already initialized secrets are rejected", async () => {
  const sessionData = {
    hostUid: "host-1",
    memberRoles: { "host-1": "seeker" },
  };
  const db = buildMockDb({ sessionData, secretsExists: true });

  await assert.rejects(
    () => initSessionRoleGatesHandler(db, "host-1", "sess-1"),
    (error) => error instanceof Error && error.message === INIT_ALREADY_INITIALIZED,
  );
});
