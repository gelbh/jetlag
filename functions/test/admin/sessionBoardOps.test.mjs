import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HttpsError } from "firebase-functions/v2/https";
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

function createBoardDb(annotations) {
  const docs = new Map(Object.entries(annotations).map(([id, data]) => [id, clone(data)]));
  let writeCount = 0;

  function annotationDoc(id) {
    return {
      async get() {
        if (!docs.has(id)) {
          return { exists: false, data: () => undefined };
        }
        return { exists: true, data: () => clone(docs.get(id)) };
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

  return {
    writeCount: () => writeCount,
    annotations: () => clone(Object.fromEntries(docs)),
    collection(name) {
      if (name !== "sessions") {
        throw new Error(`unexpected collection ${name}`);
      }
      return {
        doc(sessionId) {
          return {
            async get() {
              return { exists: sessionId === SESSION_ID };
            },
            collection(sub) {
              if (sub !== "annotations") {
                throw new Error(`unexpected subcollection ${sub}`);
              }
              return {
                doc(id) {
                  return annotationDoc(id);
                },
              };
            },
          };
        },
      };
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
