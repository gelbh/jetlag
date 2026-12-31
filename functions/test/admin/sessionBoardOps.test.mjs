import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { HttpsError } from "firebase-functions/v2/https";
import { moderateSession } from "../../admin/moderateSession.mjs";
import {
  computeThermometerAnswerFromHide,
  parseThermometerEndpoints,
  runSessionBoardOps,
  summarizeAnnotation,
} from "../../admin/sessionBoardOps.mjs";

const SESSION_ID = "session-1";
const ADMIN_UID = "mod-1";
const BULK_IDS_MESSAGE = "annotationIds must contain 1 to 20 ids.";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function geometryDigest(geometryJson) {
  return createHash("sha256")
    .update(typeof geometryJson === "string" ? geometryJson : "")
    .digest("hex");
}

function assertNoUndefined(value, path = "doc") {
  if (value === undefined) throw new Error(`undefined at ${path}`);
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) assertNoUndefined(child, `${path}.${key}`);
  }
}

function createBoardDb(annotations, options = {}) {
  const docs = new Map(Object.entries(annotations).map(([id, data]) => [id, clone(data)]));
  const adminOps = [];
  let writeCount = 0;
  let adminOpsQueryGets = 0;
  const opIds = [];
  let opSeq = 0;
  let sessionData = { sessionResetAt: options.sessionResetAt };
  if (Object.hasOwn(options, "adminOpsSeq")) {
    sessionData.adminOpsSeq = options.adminOpsSeq;
  }

  function annotationDoc(id) {
    return {
      id,
      async get() {
        if (!docs.has(id)) {
          return { id, exists: false, data: () => undefined };
        }
        return { id, exists: true, data: () => clone(docs.get(id)) };
      },
      async update(patch) {
        writeCount += 1;
        const current = docs.get(id);
        if (!current) {
          throw new Error(`write to missing annotation ${id}`);
        }
        docs.set(id, { ...current, ...clone(patch) });
      },
    };
  }

  function adminOpDoc(id = `op-${++opSeq}`) {
    return {
      id,
      async get() {
        const index = opIds.indexOf(id);
        return index < 0
          ? { id, exists: false, data: () => undefined }
          : { id, exists: true, data: () => clone(adminOps[index]) };
      },
      async set(data) {
        if (options.adminOpsThrows) throw new Error("adminOps write failed");
        opIds.push(id);
        adminOps.push(clone(data));
      },
      async update(patch) {
        const index = opIds.indexOf(id);
        if (index < 0) throw new Error(`update of missing adminOps ${id}`);
        adminOps[index] = { ...adminOps[index], ...clone(patch) };
      },
    };
  }

  function adminOpsQuery(filter = () => true, desc = false, max = Infinity) {
    return {
      doc: adminOpDoc,
      where(field, op, value) {
        if (op === ">=") {
          return adminOpsQuery((row) => row[field] >= value, desc, max);
        }
        if (op === ">") {
          return adminOpsQuery((row) => row[field] > value, desc, max);
        }
        assert.fail(`unsupported where op ${op}`);
      },
      async add(data) {
        const ref = adminOpDoc();
        await ref.set(data);
        return ref;
      },
      orderBy(_field, direction) {
        return adminOpsQuery(filter, direction === "desc", max);
      },
      limit(count) {
        return adminOpsQuery(filter, desc, count);
      },
      async get() {
        adminOpsQueryGets += 1;
        const rows = adminOps
          .map((data, index) => ({ id: opIds[index], data }))
          .filter((row) => filter(row.data))
          .sort((a, b) => (desc ? -1 : 1) * a.data.at.localeCompare(b.data.at))
          .slice(0, max);
        return { docs: rows.map((row) => ({ id: row.id, data: () => clone(row.data) })) };
      },
    };
  }

  return {
    writeCount: () => writeCount,
    annotations: () => clone(Object.fromEntries(docs)),
    adminOps: () => clone(adminOps),
    adminOpIds: () => [...opIds],
    adminOpsQueryGets: () => adminOpsQueryGets,
    patchAnnotation: (id, patch) => docs.set(id, { ...docs.get(id), ...patch }),
    dropAnnotation: (id) => docs.delete(id),
    async getAll(...refs) {
      assert.ok(refs.length > 0, "getAll needs refs");
      return Promise.all(refs.map(async (ref) => ({ ...(await ref.get()), id: ref.id })));
    },
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push(() => ref.update(patch));
        },
        async commit() {
          for (const op of ops) {
            await op();
          }
        },
      };
    },
    async runTransaction(fn) {
      const pending = [];
      const tx = {
        async get(target) {
          if (pending.length > 0)
            throw new Error("Firestore transactions require all reads before writes");
          return target.get();
        },
        update(ref, patch) {
          assertNoUndefined(patch);
          pending.push(() => ref.update(patch));
        },
        set(ref, data) {
          assertNoUndefined(data);
          pending.push(() => ref.set(data));
        },
      };
      const result = await fn(tx);
      if (options.adminOpsThrows && pending.length > 0) throw new Error("adminOps write failed");
      for (const write of pending) await write();
      return result;
    },
    collection(name) {
      if (name !== "sessions") {
        throw new Error(`unexpected collection ${name}`);
      }
      return {
        doc(sessionId) {
          return {
            async get() {
              return {
                exists: sessionId === SESSION_ID,
                data: () => clone(sessionData),
              };
            },
            async update(patch) {
              sessionData = { ...sessionData, ...clone(patch) };
            },
            collection(sub) {
              if (sub === "annotations") {
                return {
                  doc(id) {
                    return annotationDoc(id);
                  },
                  where(field, _op, value) {
                    return {
                      async get() {
                        if (typeof options.onActiveAnnotationSweep === "function") {
                          await options.onActiveAnnotationSweep();
                        }
                        const matched = [...docs.entries()].filter(
                          ([, data]) => data[field] === value,
                        );
                        return {
                          empty: matched.length === 0,
                          docs: matched.map(([id]) => ({
                            ref: annotationDoc(id),
                          })),
                        };
                      },
                    };
                  },
                  async get() {
                    return {
                      docs: [...docs.entries()].map(([id, data]) => ({
                        id,
                        data: () => clone(data),
                      })),
                    };
                  },
                };
              }
              if (sub === "pendingQuestions") {
                return {
                  where() {
                    return {
                      async get() {
                        return { empty: true, docs: [] };
                      },
                    };
                  },
                };
              }
              if (sub === "hidingZones") {
                const zones = options.hidingZones ?? [];
                return {
                  async get() {
                    return {
                      docs: zones.map((data, index) => ({
                        id: `zone-${index}`,
                        data: () => clone(data),
                      })),
                    };
                  },
                };
              }
              if (sub === "adminOps") {
                return adminOpsQuery();
              }
              throw new Error(`unexpected subcollection ${sub}`);
            },
          };
        },
      };
    },
  };
}

function activeAnnotation(label) {
  return {
    type: "thermometer",
    status: "active",
    metadata: { createdAt: "2026-11-07T17:00:00.000Z", label },
  };
}

function deletedAnnotation(label) {
  return {
    type: "radar",
    status: "deleted",
    metadata: {
      createdAt: "2026-11-07T17:00:00.000Z",
      label,
      opsDeletedAt: "2026-11-07T18:00:00.000Z",
      opsDeletedByUid: "mod-earlier",
    },
  };
}

function assertBoardError(error, code, message) {
  assert.ok(error instanceof HttpsError);
  assert.equal(error.code, code);
  assert.equal(error.message, message);
  return true;
}

async function runBulk(db, action, annotationIds) {
  return runSessionBoardOps(db, SESSION_ID, action, "", ADMIN_UID, annotationIds);
}

describe("sessionBoardOps pure helpers", () => {
  it("computes colder when hide is closer to A than B", () => {
    const result = computeThermometerAnswerFromHide(
      { lng: -73.99, lat: 40.738 },
      { lng: -73.985, lat: 40.744 },
      { lng: -73.982, lat: 40.724 },
    );
    assert.equal(result.answer, "colder");
    assert.equal(result.hotterTowards, "a");
    assert.ok(result.distanceToB > result.distanceToA);
  });

  it("computes hotter when hide is closer to B than A", () => {
    const result = computeThermometerAnswerFromHide(
      { lng: -73.99, lat: 40.738 },
      { lng: -73.985, lat: 40.744 },
      { lng: -73.984, lat: 40.745 },
    );
    assert.equal(result.answer, "hotter");
    assert.equal(result.hotterTowards, "b");
  });

  it("parses Feature LineString endpoints", () => {
    const endpoints = parseThermometerEndpoints(
      JSON.stringify({
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-73.99, 40.738],
            [-73.985, 40.744],
          ],
        },
      }),
    );
    assert.deepEqual(endpoints, {
      pointA: { lng: -73.99, lat: 40.738 },
      pointB: { lng: -73.985, lat: 40.744 },
    });
  });

  it("returns null for invalid thermometer geometry", () => {
    assert.equal(parseThermometerEndpoints("{}"), null);
    assert.equal(parseThermometerEndpoints("not-json"), null);
  });

  it("summarizes thermometer and radar annotations", () => {
    assert.deepEqual(
      summarizeAnnotation("t1", {
        type: "thermometer",
        status: "active",
        metadata: {
          createdAt: "2026-11-07T17:00:00.000Z",
          thermometerAnswer: "colder",
          hotterTowards: "a",
        },
      }),
      {
        id: "t1",
        type: "thermometer",
        status: "active",
        createdAt: "2026-11-07T17:00:00.000Z",
        answerSummary: "colder",
        hotterTowards: "a",
        radiusMeters: null,
      },
    );
    assert.equal(
      summarizeAnnotation("r1", {
        type: "radar",
        status: "active",
        metadata: { inside: true, radiusMeters: 1609.344 },
      }).answerSummary,
      "inside",
    );
  });
});

describe("sessionBoardOps bulk actions", () => {
  it("soft-deletes three active annotations with per-id delete metadata", async () => {
    const db = createBoardDb({
      a1: activeAnnotation("a1"),
      a2: activeAnnotation("a2"),
      a3: activeAnnotation("a3"),
    });

    const result = await runBulk(db, "softDeleteAnnotations", ["a1", "a2", "a3"]);

    assert.deepEqual(result, {
      ok: true,
      annotationIds: ["a1", "a2", "a3"],
      status: "deleted",
    });
    const stored = db.annotations();
    const stampedAt = stored.a1.metadata.opsDeletedAt;
    assert.match(stampedAt, /^\d{4}-\d{2}-\d{2}T/);
    for (const id of ["a1", "a2", "a3"]) {
      assert.equal(stored[id].status, "deleted");
      assert.equal(stored[id].updatedAt, stampedAt);
      assert.equal(stored[id].metadata.createdAt, "2026-11-07T17:00:00.000Z");
      assert.equal(stored[id].metadata.label, id);
      assert.equal(stored[id].metadata.opsDeletedAt, stampedAt);
      assert.equal(stored[id].metadata.opsDeletedByUid, ADMIN_UID);
    }
    assert.equal(db.writeCount(), 3);
  });

  it("restores deleted annotations with per-id restore metadata", async () => {
    const db = createBoardDb({
      b1: deletedAnnotation("b1"),
      b2: deletedAnnotation("b2"),
    });

    const result = await runBulk(db, "restoreAnnotations", ["b1", "b2"]);

    assert.deepEqual(result, {
      ok: true,
      annotationIds: ["b1", "b2"],
      status: "active",
    });
    const stored = db.annotations();
    const stampedAt = stored.b1.metadata.opsRestoredAt;
    assert.match(stampedAt, /^\d{4}-\d{2}-\d{2}T/);
    for (const id of ["b1", "b2"]) {
      assert.equal(stored[id].status, "active");
      assert.equal(stored[id].updatedAt, stampedAt);
      assert.equal(stored[id].metadata.opsDeletedAt, "2026-11-07T18:00:00.000Z");
      assert.equal(stored[id].metadata.opsDeletedByUid, "mod-earlier");
      assert.equal(stored[id].metadata.opsRestoredAt, stampedAt);
      assert.equal(stored[id].metadata.opsRestoredByUid, ADMIN_UID);
    }
    assert.equal(db.writeCount(), 2);
  });

  it("rejects more than 20 annotation ids", async () => {
    const db = createBoardDb({ a1: activeAnnotation("a1") });
    const annotationIds = Array.from({ length: 21 }, (_, index) => `id-${index}`);

    await assert.rejects(
      () => runBulk(db, "softDeleteAnnotations", annotationIds),
      (error) => assertBoardError(error, "invalid-argument", BULK_IDS_MESSAGE),
    );
    assert.equal(db.writeCount(), 0);
    assert.equal(db.annotations().a1.status, "active");
  });

  it("accepts exactly 20 annotation ids", async () => {
    const annotationIds = Array.from({ length: 20 }, (_, index) => `n${index}`);
    const db = createBoardDb(
      Object.fromEntries(annotationIds.map((id) => [id, activeAnnotation(id)])),
    );

    const result = await runBulk(db, "softDeleteAnnotations", annotationIds);

    assert.equal(result.ok, true);
    assert.equal(result.status, "deleted");
    assert.deepEqual(result.annotationIds, annotationIds);
    assert.equal(db.writeCount(), 20);
    assert.equal(db.annotations().n0.status, "deleted");
    assert.equal(db.annotations().n19.status, "deleted");
    assert.equal(db.annotations().n19.metadata.opsDeletedByUid, ADMIN_UID);
  });

  it("rejects an empty annotationIds list", async () => {
    const db = createBoardDb({ a1: activeAnnotation("a1") });

    await assert.rejects(
      () => runBulk(db, "restoreAnnotations", []),
      (error) => assertBoardError(error, "invalid-argument", BULK_IDS_MESSAGE),
    );
    assert.equal(db.writeCount(), 0);
    assert.equal(db.annotations().a1.status, "active");
  });

  it("rejects a missing annotation id without writing", async () => {
    const db = createBoardDb({
      a1: activeAnnotation("a1"),
      a2: activeAnnotation("a2"),
    });
    const before = db.annotations();

    await assert.rejects(
      () => runBulk(db, "softDeleteAnnotations", ["a1", "missing", "a2"]),
      (error) => assertBoardError(error, "not-found", "Annotation not found."),
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
  });

  it("rejects soft-delete when any id is already deleted without writing", async () => {
    const db = createBoardDb({
      a1: activeAnnotation("a1"),
      a2: deletedAnnotation("a2"),
      a3: activeAnnotation("a3"),
    });
    const before = db.annotations();

    await assert.rejects(
      () => runBulk(db, "softDeleteAnnotations", ["a1", "a2", "a3"]),
      (error) => assertBoardError(error, "failed-precondition", "Annotation is already deleted."),
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
  });

  it("rejects restore when any id is already active without writing", async () => {
    const db = createBoardDb({
      b1: deletedAnnotation("b1"),
      b2: activeAnnotation("b2"),
    });
    const before = db.annotations();

    await assert.rejects(
      () => runBulk(db, "restoreAnnotations", ["b1", "b2"]),
      (error) => assertBoardError(error, "failed-precondition", "Annotation is already active."),
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
  });

  it("rejects a blank annotation id", async () => {
    const db = createBoardDb({ a1: activeAnnotation("a1") });
    const before = db.annotations();

    await assert.rejects(
      () => runBulk(db, "softDeleteAnnotations", ["a1", ""]),
      (error) => assertBoardError(error, "invalid-argument", BULK_IDS_MESSAGE),
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
  });

  it("rejects a duplicate annotation id without writing", async () => {
    const db = createBoardDb({
      a1: activeAnnotation("a1"),
      a2: activeAnnotation("a2"),
    });
    const before = db.annotations();

    await assert.rejects(
      () => runBulk(db, "softDeleteAnnotations", ["a1", "a2", "a1"]),
      (error) => assertBoardError(error, "invalid-argument", "Duplicate annotation id."),
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
  });
});

describe("sessionBoardOps adminOps", () => {
  const thermometerLine = JSON.stringify({
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [
        [-73.99, 40.738],
        [-73.985, 40.744],
      ],
    },
  });

  function assertBoardOp(op, action, annotationIds) {
    assert.equal(op.kind, "board");
    assert.equal(op.action, action);
    assert.equal(op.byUid, ADMIN_UID);
    assert.match(op.at, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(op.annotationIds, annotationIds);
    assert.equal(op.noticeId, undefined);
    assert.equal(op.summary, undefined);
  }

  it("appends one adminOps doc after each successful board mutate", async () => {
    const db = createBoardDb(
      {
        active1: activeAnnotation("active1"),
        deleted1: deletedAnnotation("deleted1"),
        bulkActive: activeAnnotation("bulkActive"),
        bulkDeleted: deletedAnnotation("bulkDeleted"),
        thermo: {
          type: "thermometer",
          status: "active",
          geometryJson: thermometerLine,
          metadata: { createdAt: "2026-11-07T17:00:00.000Z" },
        },
      },
      {
        hidingZones: [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }],
      },
    );

    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "active1", ADMIN_UID);
    await runSessionBoardOps(db, SESSION_ID, "restoreAnnotation", "deleted1", ADMIN_UID);
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotations", "", ADMIN_UID, [
      "bulkActive",
    ]);
    await runSessionBoardOps(db, SESSION_ID, "restoreAnnotations", "", ADMIN_UID, ["bulkDeleted"]);
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "thermo", ADMIN_UID);

    const ops = db.adminOps();
    assert.equal(ops.length, 5);
    assertBoardOp(ops[0], "softDeleteAnnotation", ["active1"]);
    assertBoardOp(ops[1], "restoreAnnotation", ["deleted1"]);
    assertBoardOp(ops[2], "softDeleteAnnotations", ["bulkActive"]);
    assertBoardOp(ops[3], "restoreAnnotations", ["bulkDeleted"]);
    assertBoardOp(ops[4], "recomputeThermometerFromHide", ["thermo"]);
  });

  it("does not append adminOps for a list or a rejected mutate", async () => {
    const db = createBoardDb({
      active1: activeAnnotation("active1"),
      deleted1: deletedAnnotation("deleted1"),
    });

    await runSessionBoardOps(db, SESSION_ID, "listAnnotations", "", ADMIN_UID);
    await assert.rejects(
      () => runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "deleted1", ADMIN_UID),
      (error) => assertBoardError(error, "failed-precondition", "Annotation is already deleted."),
    );
    assert.equal(db.adminOps().length, 0);
    assert.equal(db.annotations().active1.status, "active");
  });

  it("records before and after state on each receipt", async () => {
    const db = createBoardDb(
      {
        thermo: {
          type: "thermometer",
          status: "deleted",
          geometryJson: thermometerLine,
          metadata: {},
        },
      },
      { hidingZones: [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }] },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "thermo", ADMIN_UID);
    const [op] = db.adminOps();
    assert.deepEqual(op.before, [
      {
        id: "thermo",
        status: "deleted",
        thermometerAnswer: null,
        hotterTowards: null,
        geometryDigest: geometryDigest(thermometerLine),
      },
    ]);
    assert.deepEqual(op.after, [
      {
        id: "thermo",
        status: "active",
        thermometerAnswer: "hotter",
        hotterTowards: "b",
        geometryDigest: geometryDigest(thermometerLine),
      },
    ]);
    assert.equal("geometryJson" in op.before[0], false);
    assert.equal("geometryJson" in op.after[0], false);
  });

  it("keeps a bulk receipt well under 1 MiB for 20 large geometries", async () => {
    const largeGeometry = "x".repeat(120_000);
    const annotationIds = Array.from({ length: 20 }, (_, index) => `g${index}`);
    const db = createBoardDb(
      Object.fromEntries(
        annotationIds.map((id) => [id, { ...activeAnnotation(id), geometryJson: largeGeometry }]),
      ),
    );

    await runBulk(db, "softDeleteAnnotations", annotationIds);

    const [receipt] = db.adminOps();
    const size = Buffer.byteLength(JSON.stringify(receipt), "utf8");
    assert.ok(size < 100_000, `receipt size ${size} is not well under 1 MiB`);
    for (const entry of [...receipt.before, ...receipt.after]) {
      assert.equal(entry.geometryDigest, geometryDigest(largeGeometry));
      assert.equal("geometryJson" in entry, false);
    }
  });

  it("records a missing status as active", async () => {
    const db = createBoardDb({ legacy: { type: "radar", metadata: {} } });
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "legacy", ADMIN_UID);
    assert.equal(db.adminOps()[0].before[0].status, "active");
  });

  it("leaves the annotation unchanged when the receipt cannot commit", async () => {
    const db = createBoardDb({ active1: activeAnnotation("active1") }, { adminOpsThrows: true });
    await assert.rejects(() =>
      runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "active1", ADMIN_UID),
    );
    assert.equal(db.annotations().active1.status, "active");
    assert.equal(db.adminOps().length, 0);
  });

  it("keeps single-id responses, stamps, and other metadata", async () => {
    const db = createBoardDb(
      {
        a: activeAnnotation("a"),
        t: {
          type: "thermometer",
          status: "active",
          geometryJson: thermometerLine,
          metadata: { label: "t" },
        },
      },
      { hidingZones: [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }] },
    );
    assert.deepEqual(
      await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID),
      { ok: true, annotationId: "a", status: "deleted" },
    );
    assert.equal(db.annotations().a.metadata.opsDeletedByUid, ADMIN_UID);
    assert.deepEqual(
      await runSessionBoardOps(db, SESSION_ID, "restoreAnnotation", "a", ADMIN_UID),
      { ok: true, annotationId: "a", status: "active" },
    );
    assert.equal(db.annotations().a.metadata.opsRestoredByUid, ADMIN_UID);
    assert.equal(db.annotations().a.metadata.label, "a");
    assert.deepEqual(
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID),
      {
        ok: true,
        annotationId: "t",
        status: "active",
        thermometerAnswer: "hotter",
        hotterTowards: "b",
      },
    );
    assert.equal(db.annotations().t.metadata.opsRecomputedByUid, ADMIN_UID);
    assert.equal(db.annotations().t.metadata.label, "t");
  });

  it("keeps single-id errors", async () => {
    const db = createBoardDb({
      a: activeAnnotation("a"),
      r: deletedAnnotation("r"),
      t: { type: "thermometer", status: "active", geometryJson: thermometerLine, metadata: {} },
    });
    const cases = [
      ["softDeleteAnnotation", "missing", "not-found", "Annotation not found."],
      ["restoreAnnotation", "a", "failed-precondition", "Annotation is already active."],
      [
        "recomputeThermometerFromHide",
        "r",
        "failed-precondition",
        "Annotation is not a thermometer.",
      ],
      [
        "recomputeThermometerFromHide",
        "a",
        "failed-precondition",
        "Thermometer geometry is invalid.",
      ],
      [
        "recomputeThermometerFromHide",
        "t",
        "failed-precondition",
        "No confirmed hiding zone center.",
      ],
    ];
    for (const [action, id, code, message] of cases) {
      await assert.rejects(
        () => runSessionBoardOps(db, SESSION_ID, action, id, ADMIN_UID),
        (error) => assertBoardError(error, code, message),
      );
    }
    assert.equal(db.writeCount(), 0);
  });
});

describe("undoSessionOp", () => {
  const line = JSON.stringify({
    type: "LineString",
    coordinates: [
      [-73.99, 40.738],
      [-73.985, 40.744],
    ],
  });
  const hide = [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }];
  const undo = (db, opId) =>
    runSessionBoardOps(db, SESSION_ID, "undoSessionOp", "", ADMIN_UID, undefined, opId);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 2));

  it("restores status, marks the original, and writes one undo row", async () => {
    const db = createBoardDb({ a: activeAnnotation("a") });
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID);
    const [opId] = db.adminOpIds();
    assert.deepEqual(await undo(db, opId), { ok: true, opId, annotationIds: ["a"] });
    const a = db.annotations().a;
    assert.equal(a.status, "active");
    assert.equal(a.metadata.label, "a");
    assert.equal(a.metadata.opsUndoneByUid, ADMIN_UID);
    const [original, undoRow] = db.adminOps();
    assert.equal(original.undoneByUid, ADMIN_UID);
    assert.equal(undoRow.action, "undo");
    assert.equal(undoRow.undoOfOpId, opId);
    assert.deepEqual(undoRow.before, original.after);
    assert.deepEqual(undoRow.after, original.before);
    assert.match(undoRow.summary, /softDeleteAnnotation/);
    assert.equal(db.adminOps().length, 2);
  });

  it("removes thermometer fields that were absent before a recompute", async () => {
    const db = createBoardDb(
      { t: { type: "thermometer", status: "deleted", geometryJson: line, metadata: {} } },
      { hidingZones: hide },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    await undo(db, db.adminOpIds()[0]);
    const t = db.annotations().t;
    assert.equal(t.status, "deleted");
    assert.equal("thermometerAnswer" in t.metadata, false);
    assert.equal("hotterTowards" in t.metadata, false);
  });

  it("rejects a second undo and an undo of an undo", async () => {
    const db = createBoardDb({ a: activeAnnotation("a") });
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID);
    await undo(db, db.adminOpIds()[0]);
    for (const opId of db.adminOpIds()) {
      await assert.rejects(() => undo(db, opId), { code: "failed-precondition" });
    }
    assert.equal(db.adminOps().length, 2);
  });

  it("rejects invalid and unknown op ids", async () => {
    const db = createBoardDb({});
    await assert.rejects(() => undo(db, undefined), { code: "invalid-argument" });
    await assert.rejects(() => undo(db, "a/b"), { code: "invalid-argument" });
    await assert.rejects(() => undo(db, "nope"), { code: "not-found" });
  });

  it("rejects a changed or missing target without writing", async () => {
    const db = createBoardDb({ a: activeAnnotation("a"), b: activeAnnotation("b") });
    await runBulk(db, "softDeleteAnnotations", ["a", "b"]);
    db.patchAnnotation("b", { status: "active" });
    const writes = db.writeCount();
    await assert.rejects(() => undo(db, db.adminOpIds()[0]), { message: /b/ });
    db.dropAnnotation("b");
    await assert.rejects(() => undo(db, db.adminOpIds()[0]), { code: "failed-precondition" });
    assert.equal(db.writeCount(), writes);
  });

  it("rejects an op from before a reset", async () => {
    const db = createBoardDb(
      { a: activeAnnotation("a") },
      { sessionResetAt: "2999-01-01T00:00:00.000Z" },
    );
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID);
    await assert.rejects(() => undo(db, db.adminOpIds()[0]), { code: "failed-precondition" });
  });

  it("refuses undo of a board op committed after reset start and before completion", async () => {
    const startAt = "2026-12-31T15:00:00.000Z";
    const midAt = "2026-12-31T15:00:00.500Z";
    const completeAt = "2026-12-31T15:00:01.000Z";
    const RealDate = Date;
    let frozenAt = startAt;
    class FrozenDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(frozenAt);
        else super(...args);
      }
      static now() {
        return RealDate.parse(frozenAt);
      }
    }
    globalThis.Date = FrozenDate;
    try {
      let db;
      db = createBoardDb(
        { a: activeAnnotation("a") },
        {
          async onActiveAnnotationSweep() {
            frozenAt = midAt;
            await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID);
            frozenAt = completeAt;
          },
        },
      );
      await moderateSession(db, SESSION_ID, "resetBoard", ADMIN_UID);
      const boardIndex = db.adminOps().findIndex((op) => op.kind === "board");
      const boardOp = db.adminOps()[boardIndex];
      assert.equal(boardOp.at, midAt);
      assert.ok(boardOp.at > startAt);
      assert.ok(boardOp.at <= completeAt);
      const boardOpId = db.adminOpIds()[boardIndex];
      await assert.rejects(() => undo(db, boardOpId), { code: "failed-precondition" });
      assert.equal(db.annotations().a.status, "deleted");
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("blocks on a later op and frees the earlier one once that is undone", async () => {
    const db = createBoardDb(
      { t: { type: "thermometer", status: "active", geometryJson: line, metadata: {} } },
      { hidingZones: hide },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    await tick();
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    const [first, second] = db.adminOpIds();
    await assert.rejects(() => undo(db, first), { code: "failed-precondition" });
    await undo(db, second);
    await undo(db, first);
    assert.equal("thermometerAnswer" in db.annotations().t.metadata, false);
  });

  it("orders equal-timestamp recomputes by seq so undo of the newest succeeds", async () => {
    const frozenAt = "2026-12-31T15:00:00.000Z";
    const RealDate = Date;
    class FrozenDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(frozenAt);
        else super(...args);
      }
      static now() {
        return RealDate.parse(frozenAt);
      }
    }
    globalThis.Date = FrozenDate;
    try {
      const db = createBoardDb(
        { t: { type: "thermometer", status: "active", geometryJson: line, metadata: {} } },
        { hidingZones: hide },
      );
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      const [first, second] = db.adminOps();
      assert.equal(first.at, frozenAt);
      assert.equal(second.at, frozenAt);
      assert.equal(typeof first.seq, "number");
      assert.equal(typeof second.seq, "number");
      assert.ok(second.seq > first.seq);
      const [firstId, secondId] = db.adminOpIds();
      await assert.rejects(() => undo(db, firstId), { code: "failed-precondition" });
      await undo(db, secondId);
      const undoRow = db.adminOps().at(-1);
      assert.equal(undoRow.action, "undo");
      assert.equal(typeof undoRow.seq, "number");
      assert.ok(undoRow.seq > second.seq);
      await undo(db, firstId);
      assert.equal("thermometerAnswer" in db.annotations().t.metadata, false);
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("blocks undo of an earlier seq when the later receipt has an earlier at", async () => {
    const laterAt = "2026-12-31T16:00:00.000Z";
    const earlierAt = "2026-12-31T15:00:00.000Z";
    const RealDate = Date;
    let frozenAt = laterAt;
    class FrozenDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(frozenAt);
        else super(...args);
      }
      static now() {
        return RealDate.parse(frozenAt);
      }
    }
    globalThis.Date = FrozenDate;
    try {
      const db = createBoardDb(
        { t: { type: "thermometer", status: "active", geometryJson: line, metadata: {} } },
        { hidingZones: hide },
      );
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      frozenAt = earlierAt;
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      const [first, second] = db.adminOps();
      assert.equal(first.at, laterAt);
      assert.equal(second.at, earlierAt);
      assert.equal(typeof first.seq, "number");
      assert.equal(typeof second.seq, "number");
      assert.ok(second.seq > first.seq);
      const [firstId, secondId] = db.adminOpIds();
      await assert.rejects(() => undo(db, firstId), { code: "failed-precondition" });
      await undo(db, secondId);
      await undo(db, firstId);
      assert.equal("thermometerAnswer" in db.annotations().t.metadata, false);
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("rejects a board op when stored adminOpsSeq is 1e300 without writing", async () => {
    const db = createBoardDb({ a: activeAnnotation("a") }, { adminOpsSeq: 1e300 });
    const before = db.annotations();
    await assert.rejects(
      () => runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID),
      (error) => error instanceof HttpsError,
    );
    assert.equal(db.writeCount(), 0);
    assert.deepEqual(db.annotations(), before);
    assert.equal(db.adminOps().length, 0);
  });

  it("puts a restored annotation back to deleted", async () => {
    const db = createBoardDb({ r: deletedAnnotation("r") });
    await runSessionBoardOps(db, SESSION_ID, "restoreAnnotation", "r", ADMIN_UID);
    assert.equal(db.annotations().r.status, "active");
    await undo(db, db.adminOpIds()[0]);
    assert.equal(db.annotations().r.status, "deleted");
  });

  it("writes back earlier thermometer values after undoing a recompute", async () => {
    const db = createBoardDb(
      {
        t: {
          type: "thermometer",
          status: "active",
          geometryJson: line,
          metadata: { thermometerAnswer: "colder", hotterTowards: "a" },
        },
      },
      { hidingZones: hide },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    const recomputed = db.annotations().t;
    assert.equal(recomputed.metadata.thermometerAnswer, "hotter");
    assert.equal(recomputed.metadata.hotterTowards, "b");
    await undo(db, db.adminOpIds()[0]);
    const restored = db.annotations().t;
    assert.equal(restored.metadata.thermometerAnswer, "colder");
    assert.equal(restored.metadata.hotterTowards, "a");
  });

  it("rejects undo after geometry changes even when the thermometer answer stays the same", async () => {
    const db = createBoardDb(
      {
        t: {
          type: "thermometer",
          status: "active",
          geometryJson: line,
          metadata: { thermometerAnswer: "colder", hotterTowards: "a" },
        },
      },
      { hidingZones: hide },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    const recomputed = db.annotations().t;
    assert.equal(recomputed.metadata.thermometerAnswer, "hotter");
    const [op] = db.adminOps();
    assert.equal(op.before[0].geometryDigest, geometryDigest(line));
    assert.equal(op.after[0].geometryDigest, geometryDigest(line));
    assert.equal("geometryJson" in op.before[0], false);
    assert.equal("geometryJson" in op.after[0], false);
    assert.equal(JSON.stringify(op).includes(line), false);
    const movedLine = JSON.stringify({
      type: "LineString",
      coordinates: [
        [-73.991, 40.737],
        [-73.984, 40.745],
      ],
    });
    db.patchAnnotation("t", { geometryJson: movedLine });
    await assert.rejects(() => undo(db, db.adminOpIds()[0]), { code: "failed-precondition" });
    const live = db.annotations().t;
    assert.equal(live.metadata.thermometerAnswer, "hotter");
    assert.equal(live.geometryJson, movedLine);
  });
});

describe("listSessionOps undoState", () => {
  it("reports available, stale, and undone rows", async () => {
    const { listSessionOps } = await import("../../admin/listSessionOps.mjs");
    const db = createBoardDb({ a: activeAnnotation("a"), b: activeAnnotation("b") });
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "a", ADMIN_UID);
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "b", ADMIN_UID);
    const [aOp, bOp] = db.adminOpIds();
    db.patchAnnotation("b", { status: "active" });

    let byId = new Map((await listSessionOps(db, SESSION_ID)).ops.map((op) => [op.id, op]));
    assert.equal(byId.get(aOp).undoState, "available");
    assert.equal(byId.get(bOp).undoState, "stale");
    assert.match(byId.get(bOp).undoBlockedReason, /b/);

    await runSessionBoardOps(db, SESSION_ID, "undoSessionOp", "", ADMIN_UID, undefined, aOp);
    byId = new Map((await listSessionOps(db, SESSION_ID)).ops.map((op) => [op.id, op]));
    assert.equal(byId.get(aOp).undoState, "undone");
    assert.equal(byId.get(db.adminOpIds()[2]).undoState, "none");
  });

  it("marks a listed receipt stale when a higher-seq later receipt is off the page", async () => {
    const { listSessionOps } = await import("../../admin/listSessionOps.mjs");
    const laterAt = "2026-12-31T16:00:00.000Z";
    const earlierAt = "2026-12-31T15:00:00.000Z";
    const line = JSON.stringify({
      type: "LineString",
      coordinates: [
        [-73.99, 40.738],
        [-73.985, 40.744],
      ],
    });
    const hide = [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }];
    const RealDate = Date;
    let frozenAt = laterAt;
    class FrozenDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(frozenAt);
        else super(...args);
      }
      static now() {
        return RealDate.parse(frozenAt);
      }
    }
    globalThis.Date = FrozenDate;
    try {
      const db = createBoardDb(
        { t: { type: "thermometer", status: "active", geometryJson: line, metadata: {} } },
        { hidingZones: hide },
      );
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      frozenAt = earlierAt;
      await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
      const [first, second] = db.adminOps();
      assert.equal(first.at, laterAt);
      assert.equal(second.at, earlierAt);
      assert.ok(second.seq > first.seq);
      assert.deepEqual(first.after, second.after);
      const [firstId, secondId] = db.adminOpIds();
      const opsCol = db.collection("sessions").doc(SESSION_ID).collection("adminOps");
      for (let index = 0; index < 29; index += 1) {
        await opsCol.add({
          kind: "moderate",
          action: "notice",
          at: `2026-12-31T17:${String(index).padStart(2, "0")}:00.000Z`,
          byUid: ADMIN_UID,
        });
      }

      const listed = await listSessionOps(db, SESSION_ID);
      assert.equal(listed.ops.length, 30);
      assert.equal(
        listed.ops.some((op) => op.id === secondId),
        false,
      );
      const firstListed = listed.ops.find((op) => op.id === firstId);
      assert.equal(firstListed.undoState, "stale");
      await assert.rejects(
        () =>
          runSessionBoardOps(db, SESSION_ID, "undoSessionOp", "", ADMIN_UID, undefined, firstId),
        { code: "failed-precondition" },
      );
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("scores each undoable listed receipt after a shared later-op fetch", async () => {
    const { listSessionOps } = await import("../../admin/listSessionOps.mjs");
    const line = JSON.stringify({
      type: "LineString",
      coordinates: [
        [-73.99, 40.738],
        [-73.985, 40.744],
      ],
    });
    const hide = [{ status: "confirmed", center: { lat: 40.745, lng: -73.984 } }];
    const db = createBoardDb(
      {
        t: { type: "thermometer", status: "active", geometryJson: line, metadata: {} },
        b: activeAnnotation("b"),
      },
      { hidingZones: hide },
    );
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    await runSessionBoardOps(db, SESSION_ID, "recomputeThermometerFromHide", "t", ADMIN_UID);
    await runSessionBoardOps(db, SESSION_ID, "softDeleteAnnotation", "b", ADMIN_UID);
    const [firstRecomputeId, secondRecomputeId, deleteId] = db.adminOpIds();

    const queryGetsBeforeList = db.adminOpsQueryGets();
    const byId = new Map((await listSessionOps(db, SESSION_ID)).ops.map((op) => [op.id, op]));
    assert.equal(db.adminOpsQueryGets() - queryGetsBeforeList, 3);
    assert.equal(byId.get(firstRecomputeId).undoState, "stale");
    assert.match(byId.get(firstRecomputeId).undoBlockedReason, /t/);
    assert.equal(byId.get(secondRecomputeId).undoState, "available");
    assert.equal(byId.get(deleteId).undoState, "available");
  });
});
