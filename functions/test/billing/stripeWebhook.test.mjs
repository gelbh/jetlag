import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FieldValue } from "firebase-admin/firestore";
import Stripe from "stripe";
import { handleStripeWebhook } from "../../billing/stripeWebhook.mjs";

const WEBHOOK_SECRET = "whsec_test_secret";

function mockResponse() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

/**
 * @param {Record<string, Record<string, unknown>>} [initialData]
 */
function applyWebhookMockWrite(documents, writes, path, data, options) {
  writes.push({ path, data });
  if (options?.merge && documents[path]) {
    const merged = { ...documents[path] };
    for (const [key, value] of Object.entries(data)) {
      if (value === FieldValue.delete()) {
        delete merged[key];
      } else {
        merged[key] = value;
      }
    }
    documents[path] = merged;
  } else {
    const next = { ...(options?.merge ? documents[path] : {}), ...data };
    for (const [key, value] of Object.entries(next)) {
      if (value === FieldValue.delete()) {
        delete next[key];
      }
    }
    documents[path] = next;
  }
}

function createWebhookMockDb(initialData = {}) {
  /** @type {Record<string, Record<string, unknown>>} */
  const documents = { ...initialData };
  /** @type {Array<{ path: string; data: Record<string, unknown> }>} */
  const writes = [];

  const db = {
    collection(name) {
      return {
        doc(id) {
          const path = `${name}/${id}`;
          return {
            id,
            path,
            async get() {
              const data = documents[path];
              return {
                exists: data !== undefined,
                data: () => data,
              };
            },
            set(data, options) {
              applyWebhookMockWrite(documents, writes, path, data, options);
              return Promise.resolve();
            },
            create(data) {
              if (documents[path] !== undefined) {
                const error = new Error("Already exists");
                error.code = 6;
                return Promise.reject(error);
              }
              applyWebhookMockWrite(documents, writes, path, data);
              return Promise.resolve();
            },
            delete() {
              delete documents[path];
              return Promise.resolve();
            },
          };
        },
        where(field, op, value) {
          assert.equal(op, "==");
          const chain = {
            limit() {
              return chain;
            },
            async get() {
              const docs = Object.entries(documents)
                .filter(([path, data]) => {
                  if (!path.startsWith(`${name}/`)) {
                    return false;
                  }
                  return data?.[field] === value;
                })
                .map(([path, data]) => {
                  const id = path.slice(name.length + 1);
                  return {
                    id,
                    data: () => data,
                  };
                });
              return {
                empty: docs.length === 0,
                docs,
              };
            },
          };
          return chain;
        },
      };
    },
    async runTransaction(callback) {
      const transaction = {
        async get(ref) {
          const path = ref.path;
          const data = documents[path];
          return {
            exists: data !== undefined,
            data: () => data,
          };
        },
        set(ref, data, options) {
          applyWebhookMockWrite(documents, writes, ref.path, data, options);
        },
      };
      return callback(transaction);
    },
    writes,
    documents,
  };

  return db;
}

/**
 * @param {{ id: string; type: string; object: Record<string, unknown> }} params
 */
function signedWebhookRequest({ id, type, object }) {
  const payload = JSON.stringify({
    id,
    object: "event",
    type,
    data: { object },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return {
    method: "POST",
    headers: { "stripe-signature": signature },
    rawBody: Buffer.from(payload),
  };
}

describe("stripeWebhook", () => {
  it("rejects non-POST requests", async () => {
    const res = mockResponse();
    await handleStripeWebhook({}, "whsec_test", { method: "GET", headers: {} }, res);
    assert.equal(res.statusCode, 405);
  });

  it("rejects requests without a Stripe signature", async () => {
    const res = mockResponse();
    await handleStripeWebhook(
      {},
      "whsec_test",
      { method: "POST", headers: {}, rawBody: Buffer.from("{}") },
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body, "Missing Stripe signature");
  });

  it("returns 503 when webhook secret is missing", async () => {
    const res = mockResponse();
    await handleStripeWebhook(
      {},
      "",
      {
        method: "POST",
        headers: { "stripe-signature": "sig" },
        rawBody: Buffer.from("{}"),
      },
      res,
    );
    assert.equal(res.statusCode, 503);
  });

  it("returns 400 when signature verification fails", async () => {
    const res = mockResponse();
    await handleStripeWebhook(
      {},
      "whsec_test",
      {
        method: "POST",
        headers: { "stripe-signature": "invalid" },
        rawBody: Buffer.from("{}"),
      },
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body, "Webhook signature verification failed");
  });

  it("clears stripeCustomerId from metadata.firebaseUid on customer.deleted", async () => {
    const db = createWebhookMockDb({
      "users/host-1": {
        stripeCustomerId: "cus_deleted",
        subscription: { status: "active", plan: "monthly" },
      },
    });
    const res = mockResponse();

    await handleStripeWebhook(
      db,
      WEBHOOK_SECRET,
      signedWebhookRequest({
        id: "evt_customer_deleted_meta",
        type: "customer.deleted",
        object: {
          id: "cus_deleted",
          object: "customer",
          metadata: { firebaseUid: "host-1" },
        },
      }),
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { received: true });
    assert.equal(db.documents["users/host-1"]?.stripeCustomerId, undefined);
    assert.deepEqual(db.documents["users/host-1"]?.subscription, {
      status: "active",
      plan: "monthly",
    });
  });

  it("keeps newer stripeCustomerId when delayed customer.deleted targets an older id", async () => {
    const db = createWebhookMockDb({
      "users/host-1": {
        stripeCustomerId: "cus_new",
        subscription: { status: "active", plan: "monthly" },
      },
    });
    const res = mockResponse();

    await handleStripeWebhook(
      db,
      WEBHOOK_SECRET,
      signedWebhookRequest({
        id: "evt_customer_deleted_stale_meta",
        type: "customer.deleted",
        object: {
          id: "cus_old",
          object: "customer",
          metadata: { firebaseUid: "host-1" },
        },
      }),
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { received: true });
    assert.equal(db.documents["users/host-1"]?.stripeCustomerId, "cus_new");
    assert.deepEqual(db.documents["users/host-1"]?.subscription, {
      status: "active",
      plan: "monthly",
    });
    assert.equal(db.writes.filter((write) => write.path === "users/host-1").length, 0);
  });

  it("clears stripeCustomerId via Firestore query when metadata is absent", async () => {
    const db = createWebhookMockDb({
      "users/host-2": {
        stripeCustomerId: "cus_query_match",
        subscription: { status: "trialing", plan: "yearly" },
      },
    });
    const res = mockResponse();

    await handleStripeWebhook(
      db,
      WEBHOOK_SECRET,
      signedWebhookRequest({
        id: "evt_customer_deleted_query",
        type: "customer.deleted",
        object: {
          id: "cus_query_match",
          object: "customer",
          metadata: {},
        },
      }),
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { received: true });
    assert.equal(db.documents["users/host-2"]?.stripeCustomerId, undefined);
    assert.deepEqual(db.documents["users/host-2"]?.subscription, {
      status: "trialing",
      plan: "yearly",
    });
  });

  it("returns 200 when customer.deleted has no matching user", async () => {
    const db = createWebhookMockDb();
    const res = mockResponse();

    await handleStripeWebhook(
      db,
      WEBHOOK_SECRET,
      signedWebhookRequest({
        id: "evt_customer_deleted_orphan",
        type: "customer.deleted",
        object: {
          id: "cus_orphan",
          object: "customer",
          metadata: {},
        },
      }),
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { received: true });
    assert.equal(db.writes.filter((write) => write.path.startsWith("users/")).length, 0);
  });

  it("short-circuits duplicate customer.deleted events without a second write", async () => {
    const db = createWebhookMockDb({
      "users/host-1": {
        stripeCustomerId: "cus_deleted",
        subscription: { status: "active", plan: "monthly" },
      },
    });
    const request = signedWebhookRequest({
      id: "evt_customer_deleted_dup",
      type: "customer.deleted",
      object: {
        id: "cus_deleted",
        object: "customer",
        metadata: { firebaseUid: "host-1" },
      },
    });

    const first = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, first);
    assert.equal(first.statusCode, 200);
    assert.deepEqual(first.body, { received: true });
    assert.equal(db.documents["users/host-1"]?.stripeCustomerId, undefined);
    assert.ok(db.documents["stripeEvents/evt_customer_deleted_dup"]);

    const userWritesAfterFirst = db.writes.filter((write) => write.path === "users/host-1").length;

    const second = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, second);
    assert.equal(second.statusCode, 200);
    assert.deepEqual(second.body, { received: true, duplicate: true });
    assert.equal(
      db.writes.filter((write) => write.path === "users/host-1").length,
      userWritesAfterFirst,
    );
  });

  it("retries customer.deleted clear when the first attempt fails before mark", async () => {
    const db = createWebhookMockDb({
      "users/host-1": {
        stripeCustomerId: "cus_deleted",
      },
    });
    const request = signedWebhookRequest({
      id: "evt_customer_deleted_retry",
      type: "customer.deleted",
      object: {
        id: "cus_deleted",
        object: "customer",
        metadata: { firebaseUid: "host-1" },
      },
    });

    let attempts = 0;
    const originalRunTransaction = db.runTransaction.bind(db);
    db.runTransaction = async (callback) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("transient firestore failure");
      }
      return originalRunTransaction(callback);
    };

    const failed = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, failed);
    assert.equal(failed.statusCode, 500);
    assert.equal(db.documents["stripeEvents/evt_customer_deleted_retry"], undefined);
    assert.equal(db.documents["users/host-1"]?.stripeCustomerId, "cus_deleted");

    const retried = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, retried);
    assert.equal(retried.statusCode, 200);
    assert.deepEqual(retried.body, { received: true });
    assert.equal(db.documents["users/host-1"]?.stripeCustomerId, undefined);
    assert.ok(db.documents["stripeEvents/evt_customer_deleted_retry"]);
  });

  it("retries subscription.updated sync when the first attempt fails after claim", async () => {
    const db = createWebhookMockDb({
      "users/uid-sub": {
        stripeCustomerId: "cus_sub",
      },
    });
    const request = signedWebhookRequest({
      id: "evt_sub_updated_retry",
      type: "customer.subscription.updated",
      object: {
        id: "sub_retry",
        object: "subscription",
        customer: "cus_sub",
        status: "active",
        current_period_end: 1_700_000_000,
        metadata: { firebaseUid: "uid-sub", plan: "monthly" },
      },
    });

    let userSetAttempts = 0;
    const originalCollection = db.collection.bind(db);
    db.collection = (name) => {
      const collection = originalCollection(name);
      if (name !== "users") {
        return collection;
      }
      const originalDoc = collection.doc.bind(collection);
      collection.doc = (id) => {
        const ref = originalDoc(id);
        const originalSet = ref.set.bind(ref);
        ref.set = (data, options) => {
          userSetAttempts += 1;
          if (userSetAttempts === 1) {
            return Promise.reject(new Error("transient firestore failure"));
          }
          return originalSet(data, options);
        };
        return ref;
      };
      return collection;
    };

    const failed = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, failed);
    assert.equal(failed.statusCode, 500);
    assert.equal(db.documents["stripeEvents/evt_sub_updated_retry"], undefined);
    assert.equal(db.documents["users/uid-sub"]?.subscription, undefined);

    const retried = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, retried);
    assert.equal(retried.statusCode, 200);
    assert.deepEqual(retried.body, { received: true });
    assert.equal(db.documents["users/uid-sub"]?.subscription?.status, "active");
    assert.ok(db.documents["stripeEvents/evt_sub_updated_retry"]);
  });

  it("short-circuits duplicate subscription.updated without a second entitlements write", async () => {
    const db = createWebhookMockDb({
      "users/uid-sub": {
        stripeCustomerId: "cus_sub",
      },
    });
    const request = signedWebhookRequest({
      id: "evt_sub_updated_dup",
      type: "customer.subscription.updated",
      object: {
        id: "sub_dup",
        object: "subscription",
        customer: "cus_sub",
        status: "active",
        current_period_end: 1_700_000_000,
        metadata: { firebaseUid: "uid-sub", plan: "yearly" },
      },
    });

    const first = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, first);
    assert.equal(first.statusCode, 200);
    assert.deepEqual(first.body, { received: true });
    assert.equal(db.documents["users/uid-sub"]?.subscription?.plan, "yearly");
    assert.ok(db.documents["stripeEvents/evt_sub_updated_dup"]);

    const userWritesAfterFirst = db.writes.filter((write) => write.path === "users/uid-sub").length;

    const second = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, second);
    assert.equal(second.statusCode, 200);
    assert.deepEqual(second.body, { received: true, duplicate: true });
    assert.equal(
      db.writes.filter((write) => write.path === "users/uid-sub").length,
      userWritesAfterFirst,
    );
  });

  it("grants checkout credit pack once and short-circuits duplicate delivery", async () => {
    const db = createWebhookMockDb({
      "users/uid-pack": {
        stripeCustomerId: "cus_pack",
        premiumSessionCredits: 0,
      },
    });
    const request = signedWebhookRequest({
      id: "evt_checkout_pack_dup",
      type: "checkout.session.completed",
      object: {
        id: "cs_pack_dup",
        object: "checkout.session",
        mode: "payment",
        customer: "cus_pack",
        metadata: { firebaseUid: "uid-pack", productKey: "pack_1" },
      },
    });

    const first = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, first);
    assert.equal(first.statusCode, 200);
    assert.deepEqual(first.body, { received: true });
    assert.equal(db.documents["users/uid-pack"]?.premiumSessionCredits, 1);
    assert.ok(db.documents["stripeEvents/evt_checkout_pack_dup"]);

    const creditWritesAfterFirst = db.writes.filter(
      (write) =>
        write.path === "users/uid-pack" && Object.hasOwn(write.data, "premiumSessionCredits"),
    ).length;

    const second = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, second);
    assert.equal(second.statusCode, 200);
    assert.deepEqual(second.body, { received: true, duplicate: true });
    assert.equal(db.documents["users/uid-pack"]?.premiumSessionCredits, 1);
    assert.equal(
      db.writes.filter(
        (write) =>
          write.path === "users/uid-pack" && Object.hasOwn(write.data, "premiumSessionCredits"),
      ).length,
      creditWritesAfterFirst,
    );
  });

  it("retries checkout credit pack when the first attempt fails after claim", async () => {
    const db = createWebhookMockDb({
      "users/uid-pack-retry": {
        stripeCustomerId: "cus_pack_retry",
        premiumSessionCredits: 2,
      },
    });
    const request = signedWebhookRequest({
      id: "evt_checkout_pack_retry",
      type: "checkout.session.completed",
      object: {
        id: "cs_pack_retry",
        object: "checkout.session",
        mode: "payment",
        customer: "cus_pack_retry",
        metadata: { firebaseUid: "uid-pack-retry", productKey: "pack_1" },
      },
    });

    let txnAttempts = 0;
    const originalRunTransaction = db.runTransaction.bind(db);
    db.runTransaction = async (callback) => {
      txnAttempts += 1;
      if (txnAttempts === 1) {
        throw new Error("transient firestore failure");
      }
      return originalRunTransaction(callback);
    };

    const failed = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, failed);
    assert.equal(failed.statusCode, 500);
    assert.equal(db.documents["stripeEvents/evt_checkout_pack_retry"], undefined);
    assert.equal(db.documents["users/uid-pack-retry"]?.premiumSessionCredits, 2);

    const retried = mockResponse();
    await handleStripeWebhook(db, WEBHOOK_SECRET, request, retried);
    assert.equal(retried.statusCode, 200);
    assert.deepEqual(retried.body, { received: true });
    assert.equal(db.documents["users/uid-pack-retry"]?.premiumSessionCredits, 3);
    assert.ok(db.documents["stripeEvents/evt_checkout_pack_retry"]);
  });
});
