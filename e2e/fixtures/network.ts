import { type BrowserContext, type Page, type Route } from "@playwright/test";
import { isMapTileHostname } from "../../src/domain/map/basemap/mapTileHosts";
import { type OverpassFixtureProfile, resolveOverpassResponse } from "./overpass/resolver";

const OVERPASS_API_HOSTS = new Set(["overpass-api.de", "maps.mail.ru", "overpass.kumi.systems"]);

const TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export interface BlockExternalAssetsOptions {
  overpassProfile?: OverpassFixtureProfile;
}

function extractOverpassQuery(postData: string): string {
  try {
    const params = new URLSearchParams(postData);
    const data = params.get("data");
    if (data) {
      return decodeURIComponent(data);
    }
  } catch {
    /* malformed querystring; use raw body */
  }

  return postData;
}

function isOverpassRequest(hostname: string, pathname: string): boolean {
  return OVERPASS_API_HOSTS.has(hostname) || pathname.includes("/interpreter");
}

function isLocalAppRequest(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "127.0.0.1" || hostname === "localhost";
  } catch {
    return false;
  }
}

function isMapTileHost(hostname: string): boolean {
  return isMapTileHostname(hostname);
}

/**
 * E2E runs auth/firestore/storage only, not the functions emulator.
 * Current clients queue Move pause/resume as `sessions/{id}/intents` docs
 * (rules-checked by the Firestore emulator); the `processSessionIntent` trigger
 * never runs here, so specs assert the Move flow, not a server-side timer pause.
 * This stub only covers the legacy `controlSessionTimerForMove` callable so a
 * stray call cannot hang on :5001.
 */
async function fulfillMoveTimerCallableIfMatched(route: Route, parsed: URL): Promise<boolean> {
  const isFunctionsEmulator =
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && parsed.port === "5001";
  if (!isFunctionsEmulator || !parsed.pathname.includes("controlSessionTimerForMove")) {
    return false;
  }

  let action: "pause" | "resume" = "pause";
  try {
    const body = JSON.parse(route.request().postData() ?? "{}") as {
      data?: { action?: string };
    };
    if (body.data?.action === "resume") {
      action = "resume";
    }
  } catch {
    // Default to pause when the body is missing or malformed.
  }

  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      result: { ok: true, action, noop: true },
    }),
  });
  return true;
}

export async function blockExternalAssets(page: Page, options: BlockExternalAssetsOptions = {}) {
  const overpassProfile = options.overpassProfile ?? "default";
  // Context, not page: `page.route` never sees fetches a service worker answers
  // itself (tile CacheFirst routes), which matters once a project allows SWs.
  // Page-level routes in specs still run first and can `fallback()` to this.
  await page.context().route("**/*", async (route) => {
    const url = route.request().url();

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      await route.continue();
      return;
    }

    if (await fulfillMoveTimerCallableIfMatched(route, parsed)) {
      return;
    }

    // Hiding-zone Search is GTFS-first. Stub local bundles so smoke stays on the
    // deterministic "Dublin Central" names used by Overpass fixtures / specs.
    if (isLocalAppRequest(url) && parsed.pathname.startsWith("/geo/gtfs/")) {
      if (parsed.pathname.endsWith("/manifest.json")) {
        await route.continue();
        return;
      }
      const metroId = parsed.pathname.replace(/^\/geo\/gtfs\//, "").replace(/\.json$/, "");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          metroId,
          feedOnestopId: "e2e-stub",
          builtAt: "2026-01-01T00:00:00.000Z",
          stops: [
            { id: "e2e-dublin-central", name: "Dublin Central", lat: 53.35, lng: -6.26 },
            { id: "e2e-north", name: "North Station", lat: 53.38, lng: -6.3 },
            { id: "e2e-south", name: "South Halt", lat: 53.32, lng: -6.22 },
          ],
          routes: [],
          stopRouteIds: {},
        }),
      });
      return;
    }

    if (isLocalAppRequest(url)) {
      await route.continue();
      return;
    }

    const { hostname, pathname } = parsed;

    if (hostname === "nominatim.openstreetmap.org" && pathname.includes("/search")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            place_id: 1,
            display_name: "Dublin, Ireland",
            lat: "53.35",
            lon: "-6.26",
            boundingbox: ["53.27", "53.42", "-6.45", "-6.08"],
          },
        ]),
      });
      return;
    }

    if (isMapTileHost(hostname)) {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: TILE_PNG,
      });
      return;
    }

    if (
      isOverpassRequest(hostname, pathname) ||
      url.includes("overpass") ||
      pathname.includes("interpreter")
    ) {
      const postData = route.request().postData() ?? "";
      const queryFromPost = postData ? extractOverpassQuery(postData) : "";
      const queryFromUrl = parsed.searchParams.get("data") ?? "";
      const query = queryFromPost || decodeURIComponent(queryFromUrl);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: resolveOverpassResponse(query, overpassProfile),
      });
      return;
    }

    await route.continue();
  });
}

/**
 * Chromium `setOffline` also drops Firestore's already-open WebChannel to the
 * emulator: writes stay un-acked until `goOnline` (question-offline proves it),
 * so no `page.route` abort on the emulator host is needed.
 */
export async function goOffline(context: BrowserContext): Promise<void> {
  await context.setOffline(true);
}

export async function goOnline(context: BrowserContext): Promise<void> {
  await context.setOffline(false);
}

export interface LieFiOptions {
  latencyMs: number;
  kbps: number;
}

/**
 * Chromium-only (CDP). Slow-but-"online" link: `navigator.onLine` stays true.
 * Returns a reset that clears the throttle on the same DevTools session
 * (conditions are per session) and detaches it.
 */
export async function emulateLieFi(
  page: Page,
  opts: LieFiOptions = { latencyMs: 2_000, kbps: 20 },
): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  const bytesPerSecond = (opts.kbps * 1024) / 8;
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: opts.latencyMs,
    downloadThroughput: bytesPerSecond,
    uploadThroughput: bytesPerSecond,
  });
  return async () => {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await cdp.detach();
  };
}
