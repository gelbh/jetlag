import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { OVERPASS_ENDPOINTS, overpassEndpointHost } from "../../proxies/overpassEndpoints.mjs";
import {
  clearOverpassHostCooldownsForTests,
  isOverpassHostCooled,
} from "../../proxies/overpassHostCooldown.mjs";
import {
  fetchOverpassWithFailover,
  isTimeoutLikeOverpassStatus,
  toOverpassUpstreamError,
} from "../../proxies/overpassProxyCore.mjs";

function abortError() {
  const error = new Error("This operation was aborted");
  error.name = "AbortError";
  return error;
}

function jsonResponse(status, body = "{}") {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("overpassFailover helpers", () => {
  it("maps AbortError to Overpass timed out.", () => {
    const mapped = toOverpassUpstreamError(abortError());
    assert.equal(mapped.message, "Overpass timed out.");
    assert.notEqual(mapped.name, "AbortError");
  });

  it("maps ConnectTimeout / EPIPE fetch-failed to Overpass timed out.", () => {
    const connectTimeout = new Error("Connect Timeout Error");
    connectTimeout.name = "ConnectTimeoutError";
    connectTimeout.code = "UND_ERR_CONNECT_TIMEOUT";
    const fetchFailedTimeout = new TypeError("fetch failed");
    fetchFailedTimeout.cause = connectTimeout;

    const mappedTimeout = toOverpassUpstreamError(fetchFailedTimeout);
    assert.equal(mappedTimeout.message, "Overpass timed out.");

    const epipe = new Error("connect EPIPE 203.0.113.10:443");
    epipe.code = "EPIPE";
    const fetchFailedEpipe = new TypeError("fetch failed");
    fetchFailedEpipe.cause = epipe;

    assert.equal(toOverpassUpstreamError(fetchFailedEpipe).message, "Overpass timed out.");
    assert.equal(toOverpassUpstreamError(connectTimeout).message, "Overpass timed out.");
  });

  it("does not remap unrelated fetch failed", () => {
    const cause = new Error("getaddrinfo ENOTFOUND overpass.example");
    cause.code = "ENOTFOUND";
    const fetchFailed = new TypeError("fetch failed");
    fetchFailed.cause = cause;
    const mapped = toOverpassUpstreamError(fetchFailed);
    assert.equal(mapped, fetchFailed);
    assert.equal(mapped.message, "fetch failed");
  });

  it("treats 500 as timeout-like alongside 429/502/503/504", () => {
    assert.equal(isTimeoutLikeOverpassStatus(500), true);
    assert.equal(isTimeoutLikeOverpassStatus(429), true);
    assert.equal(isTimeoutLikeOverpassStatus(400), false);
  });
});

describe("fetchOverpassWithFailover", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    mock.restoreAll();
    clearOverpassHostCooldownsForTests();
  });

  it("all endpoints AbortError → throws Overpass timed out.", async () => {
    const interpreterTargets = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterTargets.push(u);
      throw abortError();
    };

    await assert.rejects(
      () => fetchOverpassWithFailover("[out:json];out;"),
      (error) => {
        assert.equal(error.message, "Overpass timed out.");
        assert.notEqual(error.name, "AbortError");
        return true;
      },
    );
    assert.deepEqual(interpreterTargets, [...OVERPASS_ENDPOINTS]);
  });

  it("all endpoints 504 → throws Overpass unavailable.", async () => {
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      return jsonResponse(504);
    };

    await assert.rejects(
      () => fetchOverpassWithFailover("[out:json];out;"),
      (error) => {
        assert.equal(error.message, "Overpass unavailable.");
        return true;
      },
    );
  });

  it("all endpoints transport timeout → throws Overpass unavailable.", async () => {
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      const connectTimeout = new Error("Connect Timeout Error");
      connectTimeout.name = "ConnectTimeoutError";
      connectTimeout.code = "UND_ERR_CONNECT_TIMEOUT";
      const fetchFailed = new TypeError("fetch failed");
      fetchFailed.cause = connectTimeout;
      throw fetchFailed;
    };

    await assert.rejects(
      () => fetchOverpassWithFailover("[out:json];out;"),
      (error) => {
        assert.equal(error.message, "Overpass unavailable.");
        return true;
      },
    );
  });

  it("504 then aborts → throws Overpass unavailable.", async () => {
    let interpreterCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterCalls += 1;
      if (interpreterCalls === 1) {
        return jsonResponse(504);
      }
      throw abortError();
    };

    await assert.rejects(
      () => fetchOverpassWithFailover("[out:json];out;"),
      (error) => {
        assert.equal(error.message, "Overpass unavailable.");
        return true;
      },
    );
    assert.equal(interpreterCalls, OVERPASS_ENDPOINTS.length);
  });

  it("504 then 200 → success", async () => {
    let interpreterCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterCalls += 1;
      if (interpreterCalls === 1) {
        return jsonResponse(504);
      }
      return jsonResponse(200, '{"elements":[]}');
    };

    const response = await fetchOverpassWithFailover("[out:json];out;");
    assert.equal(response.status, 200);
    assert.equal(interpreterCalls, 2);
  });

  it("500 then 200 → success", async () => {
    let interpreterCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterCalls += 1;
      if (interpreterCalls === 1) {
        return jsonResponse(500);
      }
      return jsonResponse(200, '{"elements":[]}');
    };

    const response = await fetchOverpassWithFailover("[out:json];out;");
    assert.equal(response.status, 200);
    assert.equal(interpreterCalls, 2);
  });

  it("400 on all endpoints → Overpass query failed.", async () => {
    let interpreterCalls = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterCalls += 1;
      return jsonResponse(400);
    };

    await assert.rejects(
      () => fetchOverpassWithFailover("[out:json];out;"),
      (error) => {
        assert.equal(error.message, "Overpass query failed.");
        return true;
      },
    );
    assert.equal(interpreterCalls, OVERPASS_ENDPOINTS.length);
  });

  it("prefers endpoint whose /api/status reports free slots", async () => {
    const interpreterOrder = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/api/status") && u.includes("overpass-api.de")) {
        return new Response("Connected as: 1\nSlot available after: 12\n", {
          status: 200,
        });
      }
      if (u.includes("/api/status") && u.includes("private.coffee")) {
        return new Response("Connected as: 1\nSlot available after: 0\n", {
          status: 200,
        });
      }
      if (u.includes("/api/status")) {
        return new Response("Slot available after: 5\n", { status: 200 });
      }
      if (u.includes("/interpreter")) {
        interpreterOrder.push(u);
        if (u.includes("private.coffee")) {
          return jsonResponse(200, '{"elements":[]}');
        }
        return jsonResponse(429);
      }
      return jsonResponse(500);
    };

    const response = await fetchOverpassWithFailover("[out:json];out;");
    assert.equal(response.status, 200);
    assert.ok(interpreterOrder.length >= 1);
    assert.match(interpreterOrder[0], /private\.coffee/);
  });

  it("skips a host cooled by 429 without waiting 30s wall clock", async () => {
    const interpreterCalls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      if (u.includes("/interpreter")) {
        interpreterCalls.push(u);
        if (u.includes("overpass-api.de")) {
          return jsonResponse(429);
        }
        if (u.includes("private.coffee")) {
          return jsonResponse(200, '{"elements":[]}');
        }
        return jsonResponse(503);
      }
      return jsonResponse(500);
    };

    const response = await fetchOverpassWithFailover("[out:json];out;");
    assert.equal(response.status, 200);
    assert.equal(interpreterCalls.filter((u) => u.includes("overpass-api.de")).length, 1);
    assert.ok(interpreterCalls.some((u) => u.includes("private.coffee")));
    assert.equal(isOverpassHostCooled("overpass-api.de"), true);
  });

  it("records cooldown on 406 the same as 429", async () => {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      if (u.includes("overpass-api.de") && u.includes("/interpreter")) {
        return jsonResponse(406);
      }
      if (u.includes("/interpreter")) {
        return jsonResponse(200, '{"elements":[]}');
      }
      return jsonResponse(500);
    };

    await fetchOverpassWithFailover("[out:json];out;");
    assert.equal(isOverpassHostCooled(overpassEndpointHost(OVERPASS_ENDPOINTS[0])), true);
  });

  it("stops peer attempts when failover budget is exhausted", async () => {
    let interpreterCalls = 0;
    let clock = 1_000_000;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/api/status")) {
        return new Response("Slot available after: 0\n", { status: 200 });
      }
      interpreterCalls += 1;
      // Consume almost the whole remaining budget so the next peer is skipped.
      clock += 24_000;
      return jsonResponse(504);
    };

    await assert.rejects(
      () =>
        fetchOverpassWithFailover("[out:json];out;", {
          deadlineMs: clock + 25_000,
          now: () => clock,
        }),
      (error) => {
        assert.equal(error.message, "Overpass unavailable.");
        return true;
      },
    );
    assert.equal(interpreterCalls, 1);
    assert.ok(interpreterCalls < OVERPASS_ENDPOINTS.length);
  });
});
