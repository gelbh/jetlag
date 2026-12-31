import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { GtfsBundleManifest, GtfsStaticBundle } from "./gtfsBundle";
import {
  filterGtfsStopsForGameArea,
  gtfsStopsShareStationOrRoute,
  resolveTransitLineMatch,
} from "./gtfsRouteGraph";

const ROOT = resolve(import.meta.dirname, "../../..");
const GTFS_DIR = resolve(ROOT, "public/geo/gtfs");

function loadProductionBundle(metroId: string): GtfsStaticBundle | null {
  const path = resolve(GTFS_DIR, `${metroId}.json`);
  try {
    return JSON.parse(readFileSync(path, "utf8")) as GtfsStaticBundle;
  } catch {
    return null;
  }
}

function shippedGtfsMetroIds(): string[] {
  return readdirSync(GTFS_DIR)
    .filter((name) => name.endsWith(".json") && name !== "manifest.json")
    .map((name) => name.replace(/\.json$/, ""))
    .sort();
}

function loadManifest(): GtfsBundleManifest {
  return JSON.parse(readFileSync(resolve(GTFS_DIR, "manifest.json"), "utf8")) as GtfsBundleManifest;
}

const MIDTOWN_NYC = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-74.01, 40.74],
      [-73.97, 40.74],
      [-73.97, 40.77],
      [-74.01, 40.77],
      [-74.01, 40.74],
    ],
  ],
};

const CENTRAL_LONDON = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-0.15, 51.5],
      [-0.1, 51.5],
      [-0.1, 51.54],
      [-0.15, 51.54],
      [-0.15, 51.5],
    ],
  ],
};

const CENTRAL_PORTLAND_MAINE = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-70.28, 43.64],
      [-70.24, 43.64],
      [-70.24, 43.67],
      [-70.28, 43.67],
      [-70.28, 43.64],
    ],
  ],
};

const CENTRAL_PRINCE_RUPERT = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-130.34, 54.3],
      [-130.3, 54.3],
      [-130.3, 54.33],
      [-130.34, 54.33],
      [-130.34, 54.3],
    ],
  ],
};

const CENTRAL_PARIS = {
  type: "Polygon" as const,
  coordinates: [
    [
      [2.33, 48.84],
      [2.38, 48.84],
      [2.38, 48.87],
      [2.33, 48.87],
      [2.33, 48.84],
    ],
  ],
};

const MARNE_LA_VALLEE_PLAY = {
  type: "Polygon" as const,
  coordinates: [
    [
      [2.76, 48.85],
      [2.8, 48.85],
      [2.8, 48.88],
      [2.76, 48.88],
      [2.76, 48.85],
    ],
  ],
};

const SAINT_GERMAIN_PLAY = {
  type: "Polygon" as const,
  coordinates: [
    [
      [2.05, 48.88],
      [2.1, 48.88],
      [2.1, 48.91],
      [2.05, 48.91],
      [2.05, 48.88],
    ],
  ],
};

describe("production GTFS bundles", () => {
  it("manifest lists every shipped metro with a resolvable bundlePath", () => {
    const manifest = loadManifest();
    const byId = new Map(manifest.metros.map((entry) => [entry.id, entry]));

    for (const metroId of shippedGtfsMetroIds()) {
      const entry = byId.get(metroId);
      expect(entry, `manifest missing metro ${metroId}`).toBeDefined();
      expect(entry!.bundlePath).toMatch(/^\/geo\/gtfs\/.+\.json$/);

      const onDisk = resolve(ROOT, `public${entry!.bundlePath}`);
      expect(existsSync(onDisk), `bundlePath missing on disk: ${entry!.bundlePath}`).toBe(true);

      const bundle = JSON.parse(readFileSync(onDisk, "utf8")) as GtfsStaticBundle;
      expect(bundle.metroId).toBe(metroId);
      expect(entry!.feedOnestopId).toBe(bundle.feedOnestopId);
      expect(entry!.builtAt).toBe(bundle.builtAt);
      expect(entry!.stopCount).toBe(bundle.stops.length);
      expect(entry!.routeCount).toBe(bundle.routes.length);
    }

    // Cheap loadGtfsBundle-resolution smoke: dublin must be findable like the runtime loader.
    expect(byId.get("dublin")?.bundlePath).toBe("/geo/gtfs/dublin.json");
  });

  it("NYC midtown play area uses full subway stop inventory", async () => {
    const bundle = loadProductionBundle("nyc");
    expect(bundle).not.toBeNull();
    expect(bundle!.stops.length).toBeGreaterThan(5000);
    expect(bundle!.feedOnestopId).toBe("mta-nyc-subway-bus-merged");

    const stops = filterGtfsStopsForGameArea(bundle!, MIDTOWN_NYC);
    expect(stops.length).toBeGreaterThan(20);

    const penn = stops.find((stop) => stop.name === "34 St-Penn Station");
    const times = stops.find((stop) => stop.name === "Times Sq-42 St");
    expect(penn).toBeDefined();
    expect(times).toBeDefined();
    expect(gtfsStopsShareStationOrRoute(penn!.id, times!.id, bundle!)).toBe(true);

    const match = await resolveTransitLineMatch(
      [40.7504, -73.991],
      [40.7553, -73.9875],
      bundle!,
      MIDTOWN_NYC,
    );
    expect(match).toBe(true);
  });

  it("London central play area uses full TfL stop inventory", async () => {
    const bundle = loadProductionBundle("london");
    expect(bundle).not.toBeNull();
    expect(bundle!.stops.length).toBeGreaterThan(100);

    const stops = filterGtfsStopsForGameArea(bundle!, CENTRAL_LONDON);
    expect(stops.length).toBeGreaterThan(10);

    const kingsCross = stops.find((stop) => stop.name.includes("King's Cross St. Pancras"));
    const euston = stops.find((stop) => stop.name === "Euston Underground Station");
    expect(kingsCross).toBeDefined();
    expect(euston).toBeDefined();
  });

  it("Portland Maine central play area uses full GP Metro stop inventory", async () => {
    const bundle = loadProductionBundle("portland-maine");
    expect(bundle).not.toBeNull();
    expect(bundle!.stops.length).toBeGreaterThan(100);

    const stops = filterGtfsStopsForGameArea(bundle!, CENTRAL_PORTLAND_MAINE);
    expect(stops.length).toBeGreaterThan(5);

    const elm = stops.find((stop) => stop.name.includes("ELM ST"));
    expect(elm).toBeDefined();
  });

  it("Prince Rupert bundle loads BC Transit production stops", async () => {
    const bundle = loadProductionBundle("prince-rupert");
    expect(bundle).not.toBeNull();
    expect(bundle!.stops.length).toBeGreaterThanOrEqual(50);

    const stops = filterGtfsStopsForGameArea(bundle!, CENTRAL_PRINCE_RUPERT);
    expect(stops.length).toBeGreaterThanOrEqual(5);

    const civicCentre = stops.find((stop) => stop.name === "Civic Centre Complex");
    expect(civicCentre).toBeDefined();
  });

  it("Dublin production bundle covers TFI bus + Luas + rail density", () => {
    const bundle = loadProductionBundle("dublin");
    expect(bundle).not.toBeNull();
    expect(bundle!.stops.length).toBeGreaterThan(2000);
    expect(bundle!.routes.length).toBeGreaterThan(50);
    expect(bundle!.feedOnestopId).toBe("tfi-dublin-merged");

    const oconnell = bundle!.stops.find((stop) => /O'?Connell/i.test(stop.name));
    expect(oconnell).toBeDefined();
    const luasStop = bundle!.stops.find((stop) => /luas/i.test(stop.name));
    expect(luasStop).toBeDefined();
  });

  it("Paris central play area ships metro and rail stops only", () => {
    const bundle = loadProductionBundle("paris");
    expect(bundle).not.toBeNull();
    expect(bundle!.routes.every((r) => r.mode === "metro" || r.mode === "rail")).toBe(true);
    expect(bundle!.routes.some((r) => r.mode === "metro")).toBe(true);
    expect(bundle!.routes.some((r) => r.mode === "rail")).toBe(true);
    expect(bundle!.routes.some((r) => r.mode === "bus")).toBe(false);
    expect(bundle!.routes.some((r) => r.shortName === "TER")).toBe(false);
    expect(bundle!.routes.some((r) => r.shortName === "B")).toBe(true);

    const stops = filterGtfsStopsForGameArea(bundle!, CENTRAL_PARIS);
    expect(stops.length).toBeGreaterThan(20);
  });

  it("Paris IDF suburb play areas retain metro or rail stops after clip", () => {
    const bundle = loadProductionBundle("paris");
    expect(bundle).not.toBeNull();
    expect(bundle!.routes.every((r) => r.mode === "metro" || r.mode === "rail")).toBe(true);
    expect(filterGtfsStopsForGameArea(bundle!, MARNE_LA_VALLEE_PLAY).length).toBeGreaterThan(0);
    expect(filterGtfsStopsForGameArea(bundle!, SAINT_GERMAIN_PLAY).length).toBeGreaterThan(0);
  });

  it("lists southampton in the production GTFS manifest and bundle loads", async () => {
    const manifest = JSON.parse(
      readFileSync(resolve(ROOT, "public/geo/gtfs/manifest.json"), "utf8"),
    );
    const entry = manifest.metros.find((m: { id: string }) => m.id === "southampton");
    expect(entry).toBeDefined();
    expect(entry.bundlePath).toBe("/geo/gtfs/southampton.json");
    const bundle = JSON.parse(
      readFileSync(resolve(ROOT, "public/geo/gtfs/southampton.json"), "utf8"),
    );
    expect(bundle.metroId).toBe("southampton");
    expect(bundle.stops.length).toBeGreaterThan(0);
    expect(bundle.routes.length).toBeGreaterThan(0);
  });

  it("lists sydney in the production GTFS manifest and bundle loads", async () => {
    const manifest = JSON.parse(
      readFileSync(resolve(ROOT, "public/geo/gtfs/manifest.json"), "utf8"),
    );
    const entry = manifest.metros.find((m: { id: string }) => m.id === "sydney");
    expect(entry).toBeDefined();
    expect(entry.bundlePath).toBe("/geo/gtfs/sydney.json");
    const bundle = JSON.parse(readFileSync(resolve(ROOT, "public/geo/gtfs/sydney.json"), "utf8"));
    expect(bundle.metroId).toBe("sydney");
    expect(bundle.stops.length).toBeGreaterThan(0);
    expect(bundle.routes.length).toBeGreaterThan(0);
  });

  it("Leipzig bundle ships tram, rail, and bus stops in Leipzig and Halle", () => {
    const bundle = loadProductionBundle("leipzig");
    expect(bundle).not.toBeNull();
    const modes = new Set(bundle!.routes.map((route) => route.mode));
    expect(modes.has("tram")).toBe(true);
    expect(modes.has("rail")).toBe(true);
    expect(modes.has("bus")).toBe(true);

    const served = (south: number, west: number, north: number, east: number) =>
      filterGtfsStopsForGameArea(bundle!, {
        type: "Polygon",
        coordinates: [
          [
            [west, south],
            [east, south],
            [east, north],
            [west, north],
            [west, south],
          ],
        ],
      }).filter((stop) => (bundle!.stopRouteIds[stop.id]?.length ?? 0) > 0);

    expect(served(51.32, 12.35, 51.36, 12.41).length).toBeGreaterThan(20);
    expect(served(51.46, 11.94, 51.5, 12.0).length).toBeGreaterThan(20);
  });

  it("Leipzig Hauptbahnhof tram/bus duplicates share a station or route", () => {
    const bundle = loadProductionBundle("leipzig");
    expect(bundle).not.toBeNull();

    const tramBus = bundle!.stops.filter(
      (stop) =>
        stop.name === "Hauptbahnhof (Tram/Bus), Leipzig" ||
        stop.name === "Leipzig, Hauptbahnhof (Tram/Bus)",
    );
    expect(tramBus.length).toBeGreaterThan(0);

    if (tramBus.length === 1) {
      const routes = bundle!.stopRouteIds[tramBus[0]!.id] ?? [];
      expect(routes).toEqual(expect.arrayContaining(["3sy", "5oz", "2g", "33r"]));
      return;
    }

    expect(tramBus).toHaveLength(2);
    expect(gtfsStopsShareStationOrRoute(tramBus[0]!.id, tramBus[1]!.id, bundle!)).toBe(true);
  });
});
