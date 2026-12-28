import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deserializeMatchingFeatures,
  pickNearestMatchingFeature,
  serializeMatchingFeatures,
} from "@/domain/geo/matchingAdapters";
import type { GameArea } from "@/domain/map/annotations";
import {
  reconcileLockedMatchingNearest,
  shouldApplyMatchingAnchorPhase,
} from "@/hooks/tools/matching/resolveMatchingAnchor";
import { DUBLIN_CITY_GAME_AREA, DUBLIN_COUNTY_GAME_AREA } from "@/test/fixtures/dublinGameArea";
import * as overpassClient from "../../core/overpass/overpassClient";
import { ABANDON_GRACE_MS, clearGeographicFeatureCacheForTests } from "../cache";
import { formatOverpassBboxFromGameArea } from "../overpass/queryHelpers";
import { clearBundledPoiCacheForTests } from "../overpass/regionPackPoi";
import {
  fetchMatchingFeaturesInArea,
  findNearestMatchingFeature,
  matchingFeatureCountLabel,
  matchingNullAnswerMessage,
  parseMatchingFeatures,
  pickMatchingFeatureForAnchor,
} from "./index";
import { buildStationNameLengthFeatures } from "./specialized";

const sampleGameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [-0.2, 51.4],
      [-0.1, 51.4],
      [-0.1, 51.5],
      [-0.2, 51.5],
      [-0.2, 51.4],
    ],
  ],
};

const DUBLIN_AIRPORT_PACK_POI = {
  id: "Q178021",
  name: "Dublin Airport",
  lat: 53.421388888,
  lng: -6.27,
};

function stubDublinAirportPackFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/geo/dublin/poi/commercial_airport.json") {
        return {
          ok: true,
          json: async () => ({
            category: "commercial_airport",
            source: "wikidata",
            places: [DUBLIN_AIRPORT_PACK_POI],
          }),
        };
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    }),
  );
}

describe("matching features", () => {
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearBundledPoiCacheForTests();
    await clearGeographicFeatureCacheForTests();
  });

  it("loads museums inside the play area and picks the nearest", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 1,
          tags: { name: "Near Museum" },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: { name: "Far Museum" },
          lat: 51.42,
          lon: -0.19,
        },
        {
          id: 3,
          tags: { name: "Outside Museum" },
          lat: 50,
          lon: -1.5,
        },
      ],
    });

    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum");

    expect(features).toHaveLength(2);
    expect(features.every((feature) => feature.inPlayArea)).toBe(true);

    const nearest = await findNearestMatchingFeature([51.46, -0.15], sampleGameArea, "museum");

    expect(nearest?.name).toBe("Near Museum");
    expect(nearest?.distanceMeters).toBeGreaterThan(0);
  });

  it("adds tagged POI pins as point candidates", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [{ id: 1, tags: { name: "Far Museum" }, lat: 51.42, lon: -0.19 }],
    });

    const options = {
      poiPins: [{ id: "pin-1", name: "Pop-up museum", point: [51.46, -0.15] as [number, number] }],
    };
    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum", options);
    expect(features.map((feature) => feature.id)).toEqual(["1", "pin-1"]);

    const nearest = await findNearestMatchingFeature(
      [51.46, -0.15],
      sampleGameArea,
      "museum",
      options,
    );
    expect(nearest?.name).toBe("Pop-up museum");
  });

  it("appends POI pins to the pack result and the enrich result, skipping duplicate ids", async () => {
    let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
    vi.spyOn(overpassClient, "queryOverpass").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOverpass = resolve;
        }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          category: "museum",
          source: "wikidata",
          places: [{ id: "Q6373", name: "British Museum", lat: 51.45, lng: -0.16 }],
        }),
      })),
    );

    const enrich = vi.fn();
    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
      poiPins: [
        { id: "pin-1", name: "Pop-up museum", point: [51.46, -0.15] },
        { id: "Q6373", name: "Duplicate", point: [51.41, -0.11] },
      ],
    });
    expect(features.map((feature) => feature.id)).toEqual(["Q6373", "pin-1"]);

    await vi.waitFor(() => expect(resolveOverpass).toBeDefined());
    resolveOverpass?.({ elements: [] });
    await vi.waitFor(() => expect(enrich).toHaveBeenCalledTimes(1));
    expect(enrich.mock.calls[0]?.[0].map((feature: { id: string }) => feature.id)).toEqual([
      "Q6373",
      "pin-1",
    ]);
  });

  it("resolves from the pack without awaiting slow Overpass when onEnrich is set", async () => {
    let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
    const overpassStarted = new Promise<void>((resolveStarted) => {
      vi.spyOn(overpassClient, "queryOverpass").mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStarted();
            resolveOverpass = resolve;
          }),
      );
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/geo/london/poi/museum.json") {
          return {
            ok: true,
            json: async () => ({
              category: "museum",
              source: "wikidata",
              places: [
                {
                  id: "Q6373",
                  name: "British Museum",
                  lat: 51.45,
                  lng: -0.16,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const featuresPromise = fetchMatchingFeaturesInArea(sampleGameArea, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    const features = await featuresPromise;
    expect(features).toEqual([
      {
        id: "Q6373",
        name: "British Museum",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);
    expect(enrich).not.toHaveBeenCalled();

    await overpassStarted;
    resolveOverpass?.({
      elements: [
        {
          id: 99,
          tags: { name: "Science Museum", tourism: "museum" },
          lat: 51.44,
          lon: -0.17,
        },
      ],
    });

    await vi.waitFor(() => {
      expect(enrich).toHaveBeenCalledTimes(1);
    });

    const enriched = enrich.mock.calls[0]?.[0] ?? [];
    expect(enriched.map((feature: { name: string }) => feature.name)).toEqual([
      "Science Museum",
      "British Museum",
    ]);
  });

  it("forwards options.signal into enrich Overpass when createEnrichTask is absent", async () => {
    // Matching enrich goes through getOrFetchCached: queryOverpass sees the
    // owned flight signal, which aborts after abandon grace when the last waiter leaves.
    const controller = new AbortController();
    let overpassSignal: AbortSignal | undefined;
    const overpassStarted = new Promise<void>((resolveStarted) => {
      vi.spyOn(overpassClient, "queryOverpass").mockImplementation((_ql, load) => {
        overpassSignal = load?.signal;
        resolveStarted();
        return new Promise(() => {});
      });
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/geo/london/poi/museum.json") {
          return {
            ok: true,
            json: async () => ({
              category: "museum",
              source: "wikidata",
              places: [
                {
                  id: "Q6373",
                  name: "British Museum",
                  lat: 51.45,
                  lng: -0.16,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
      signal: controller.signal,
      priority: "background",
    });

    expect(features).toHaveLength(1);
    await overpassStarted;
    expect(overpassSignal).toBeInstanceOf(AbortSignal);
    expect(overpassSignal?.aborted).toBe(false);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    controller.abort();
    await vi.advanceTimersByTimeAsync(ABANDON_GRACE_MS);
    expect(overpassSignal?.aborted).toBe(true);
  });

  it("resolves zoo from the pack without awaiting slow Overpass when onEnrich is set", async () => {
    let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
    const overpassStarted = new Promise<void>((resolveStarted) => {
      vi.spyOn(overpassClient, "queryOverpass").mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStarted();
            resolveOverpass = resolve;
          }),
      );
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/geo/london/poi/zoo.json") {
          return {
            ok: true,
            json: async () => ({
              category: "zoo",
              source: "wikidata",
              places: [
                {
                  id: "Q1466594",
                  name: "London Zoo",
                  lat: 51.45,
                  lng: -0.16,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const featuresPromise = fetchMatchingFeaturesInArea(sampleGameArea, "zoo", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    const features = await featuresPromise;
    expect(features).toEqual([
      {
        id: "Q1466594",
        name: "London Zoo",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);
    expect(enrich).not.toHaveBeenCalled();

    await overpassStarted;
    resolveOverpass?.({
      elements: [
        {
          id: 99,
          tags: { name: "Chessington Zoo", tourism: "zoo" },
          lat: 51.44,
          lon: -0.17,
        },
      ],
    });

    await vi.waitFor(() => {
      expect(enrich).toHaveBeenCalledTimes(1);
    });

    const enriched = enrich.mock.calls[0]?.[0] ?? [];
    expect(enriched.map((feature: { name: string }) => feature.name)).toEqual([
      "Chessington Zoo",
      "London Zoo",
    ]);
  });

  it("dedupes Overpass twin by wikidataId against pack Q id on enrich", async () => {
    let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
    const overpassStarted = new Promise<void>((resolveStarted) => {
      vi.spyOn(overpassClient, "queryOverpass").mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveStarted();
            resolveOverpass = resolve;
          }),
      );
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/geo/london/poi/museum.json") {
          return {
            ok: true,
            json: async () => ({
              category: "museum",
              source: "wikidata",
              places: [
                {
                  id: "Q6373",
                  name: "British Museum",
                  lat: 51.45,
                  lng: -0.16,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    expect(features).toEqual([
      {
        id: "Q6373",
        name: "British Museum",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);

    await overpassStarted;
    resolveOverpass?.({
      elements: [
        {
          id: 99,
          tags: {
            name: "Museo Britannico",
            tourism: "museum",
            wikidata: "Q6373",
          },
          lat: 51.451,
          lon: -0.161,
        },
      ],
    });

    await vi.waitFor(() => {
      expect(enrich).toHaveBeenCalledTimes(1);
    });

    const enriched = enrich.mock.calls[0]?.[0] ?? [];
    expect(enriched).toEqual([
      {
        id: "Q6373",
        name: "British Museum",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);
  });

  it("splits the Overpass bbox when the full-area query is too expensive", async () => {
    const fullAreaBbox = formatOverpassBboxFromGameArea(sampleGameArea);
    const querySpy = vi
      .spyOn(overpassClient, "queryOverpass")
      .mockImplementation(async (ql: string) => {
        if (ql.includes(fullAreaBbox)) {
          throw new overpassClient.OverpassQueryTooExpensiveError();
        }
        return {
          elements: [{ id: 1, tags: { name: "Near Museum" }, lat: 51.45, lon: -0.16 }],
        };
      });

    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum");
    expect(features.some((feature) => feature.name === "Near Museum")).toBe(true);
    expect(querySpy.mock.calls.length).toBeGreaterThan(1);
  });

  it("awaits Overpass when the pack is empty or missing", async () => {
    const queryOverpass = vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 7,
          tags: { name: "Live Museum", tourism: "museum" },
          lat: 51.45,
          lon: -0.16,
        },
      ],
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({}),
      })),
    );

    const enrich = vi.fn();
    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    expect(queryOverpass).toHaveBeenCalled();
    expect(enrich).not.toHaveBeenCalled();
    expect(features).toEqual([
      {
        id: "7",
        name: "Live Museum",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);
  });

  it("ignores a stale enrich phase after a newer phase for the same request", () => {
    expect(shouldApplyMatchingAnchorPhase(-1, 0)).toBe(true);
    expect(shouldApplyMatchingAnchorPhase(0, 1)).toBe(true);
    expect(shouldApplyMatchingAnchorPhase(1, 0)).toBe(false);
    expect(shouldApplyMatchingAnchorPhase(1, 1)).toBe(true);
  });

  it("remaps locked nearest pack id to Overpass id after name-dedupe enrich", () => {
    const reconciled = reconcileLockedMatchingNearest(
      [
        {
          id: "99",
          name: "British Museum",
          point: [51.45, -0.16],
          inPlayArea: true,
        },
        {
          id: "100",
          name: "Science Museum",
          point: [51.44, -0.17],
          inPlayArea: true,
        },
      ],
      "Q6373",
      "British Museum",
    );

    expect(reconciled).toEqual({
      nearestFeatureId: "99",
      nearestFeatureName: "British Museum",
      nearestFeaturePoint: [51.45, -0.16],
    });
  });

  it("keeps locked nearest when enrich cannot remap the venue", () => {
    expect(
      reconcileLockedMatchingNearest(
        [
          {
            id: "100",
            name: "Science Museum",
            point: [51.44, -0.17],
            inPlayArea: true,
          },
        ],
        "Q6373",
        "British Museum",
      ),
    ).toBeNull();
  });

  it("does not remap locked nearest onto an outside same-name pin", () => {
    expect(
      reconcileLockedMatchingNearest(
        [
          {
            id: "outside",
            name: "City Zoo",
            point: [51.46, -0.16],
            inPlayArea: false,
          },
          {
            id: "inside",
            name: "City  Zoo",
            point: [51.45, -0.15],
            inPlayArea: true,
          },
        ],
        "pack-zoo",
        "City Zoo",
      ),
    ).toEqual({
      nearestFeatureId: "inside",
      nearestFeatureName: "City  Zoo",
      nearestFeaturePoint: [51.45, -0.15],
    });
  });

  it("accepts english fallback names when name is missing", () => {
    const features = parseMatchingFeatures(
      [
        {
          id: 4,
          tags: { tourism: "museum", "name:en": "City Museum" },
          lat: 51.45,
          lon: -0.16,
        },
      ],
      sampleGameArea,
      "museum",
    );

    expect(features).toEqual([
      {
        id: "4",
        name: "City Museum",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);
  });

  it("parses primary tags.wikidata into wikidataId", () => {
    const features = parseMatchingFeatures(
      [
        {
          id: 766370217,
          tags: {
            name: "Aeroporto di Lugano-Agno",
            wikidata: "Q661389",
            aeroway: "aerodrome",
            iata: "LUG",
          },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: { name: "No Wiki Airport", aeroway: "aerodrome", iata: "XXX" },
          lat: 51.45,
          lon: -0.17,
        },
        {
          id: 3,
          tags: {
            name: "Invalid Wiki Airport",
            aeroway: "aerodrome",
            iata: "YYY",
            "brand:wikidata": "Q1",
            wikidata: "not-a-qid",
          },
          lat: 51.45,
          lon: -0.18,
        },
      ],
      sampleGameArea,
      "commercial_airport",
    );

    expect(features).toEqual([
      {
        id: "766370217",
        name: "Aeroporto di Lugano-Agno",
        point: [51.45, -0.16],
        inPlayArea: true,
        wikidataId: "Q661389",
      },
      {
        id: "2",
        name: "No Wiki Airport",
        point: [51.45, -0.17],
        inPlayArea: true,
      },
      {
        id: "3",
        name: "Invalid Wiki Airport",
        point: [51.45, -0.18],
        inPlayArea: true,
      },
    ]);
    expect(features[1]?.wikidataId).toBeUndefined();
    expect(features[2]?.wikidataId).toBeUndefined();
  });

  it("excludes commercial airports outside the play area", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 10,
          tags: { name: "Dublin Airport", aeroway: "aerodrome", iata: "DUB" },
          lat: 53.421,
          lon: -6.27,
        },
      ],
    });

    const features = await fetchMatchingFeaturesInArea(DUBLIN_CITY_GAME_AREA, "commercial_airport");

    expect(features).toEqual([]);

    const nearest = await findNearestMatchingFeature(
      [53.35, -6.26],
      DUBLIN_CITY_GAME_AREA,
      "commercial_airport",
    );

    expect(nearest).toBeNull();
  });

  describe("dublin pack attach dual-phase", () => {
    const expectedDublinAirportFeature = {
      id: DUBLIN_AIRPORT_PACK_POI.id,
      name: DUBLIN_AIRPORT_PACK_POI.name,
      point: [DUBLIN_AIRPORT_PACK_POI.lat, DUBLIN_AIRPORT_PACK_POI.lng] as [number, number],
      inPlayArea: true,
    };

    beforeEach(() => {
      stubDublinAirportPackFetch();
    });

    it("county play area returns bundled DUB immediately", async () => {
      let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
      vi.spyOn(overpassClient, "queryOverpass").mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveOverpass = resolve;
          }),
      );

      const enrich = vi.fn();
      const features = await fetchMatchingFeaturesInArea(
        DUBLIN_COUNTY_GAME_AREA,
        "commercial_airport",
        { regionPackId: "dublin", onEnrich: enrich },
      );

      expect(features).toEqual([expectedDublinAirportFeature]);
      expect(enrich).not.toHaveBeenCalled();
      await vi.waitFor(() => {
        expect(resolveOverpass).toBeTypeOf("function");
      });
      resolveOverpass?.({ elements: [] });
      await vi.waitFor(() => {
        expect(enrich).toHaveBeenCalledTimes(1);
      });
    });

    it("city play area excludes DUB and awaits Overpass", async () => {
      const queryOverpass = vi
        .spyOn(overpassClient, "queryOverpass")
        .mockResolvedValue({ elements: [] });

      const enrich = vi.fn();
      const features = await fetchMatchingFeaturesInArea(
        DUBLIN_CITY_GAME_AREA,
        "commercial_airport",
        { regionPackId: "dublin", onEnrich: enrich },
      );

      expect(queryOverpass).toHaveBeenCalled();
      expect(features).toEqual([]);
      expect(enrich).not.toHaveBeenCalled();
    });

    it("enrich Overpass query bbox matches the play area", async () => {
      const expectedBbox = formatOverpassBboxFromGameArea(DUBLIN_COUNTY_GAME_AREA);
      let resolveOverpass: ((value: { elements: unknown[] }) => void) | undefined;
      const queryOverpass = vi
        .spyOn(overpassClient, "queryOverpass")
        .mockImplementation((query: string) => {
          expect(query).toContain(expectedBbox);
          return new Promise((resolve) => {
            resolveOverpass = resolve;
          });
        });

      const enrich = vi.fn();
      const features = await fetchMatchingFeaturesInArea(
        DUBLIN_COUNTY_GAME_AREA,
        "commercial_airport",
        { regionPackId: "dublin", onEnrich: enrich },
      );

      expect(features).toEqual([expectedDublinAirportFeature]);

      await vi.waitFor(() => {
        expect(queryOverpass).toHaveBeenCalled();
      });

      resolveOverpass?.({
        elements: [
          {
            id: 99,
            tags: {
              name: "Outside Airport",
              aeroway: "aerodrome",
              iata: "XXX",
            },
            lat: 54.5,
            lon: -7.5,
          },
          {
            id: 100,
            tags: {
              name: "Enrich Airport",
              aeroway: "aerodrome",
              iata: "ENR",
            },
            lat: 53.35,
            lon: -6.26,
          },
        ],
      });

      await vi.waitFor(() => {
        expect(enrich).toHaveBeenCalledTimes(1);
      });

      const enriched = enrich.mock.calls[0]?.[0] ?? [];
      expect(enriched.map((feature: { name: string }) => feature.name).sort()).toEqual([
        "Dublin Airport",
        "Enrich Airport",
      ]);
    });
  });

  it("builds feature count labels for play-area features", () => {
    expect(matchingFeatureCountLabel(3, 1, false, false)).toBe(
      "3 features (1 in play area, 2 nearby)",
    );
    expect(matchingFeatureCountLabel(2, 2, false, false)).toBe("2 features in play area");
  });

  it("describes null answers with category-specific guidance", () => {
    expect(matchingNullAnswerMessage("commercial_airport")).toContain("commercial airport");
    expect(matchingNullAnswerMessage("museum")).toContain("museum");
    expect(matchingNullAnswerMessage("landmass")).toContain("landmass");
  });

  it("drops unnamed venues and honorary consulates", () => {
    const features = parseMatchingFeatures(
      [
        {
          id: 1,
          tags: { tourism: "zoo" },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: {
            name: "Honorary Consulate",
            office: "diplomatic",
            diplomatic: "consulate",
          },
          lat: 51.45,
          lon: -0.17,
        },
        {
          id: 3,
          tags: {
            name: "US Consulate",
            office: "diplomatic",
            diplomatic: "consulate",
          },
          lat: 51.45,
          lon: -0.18,
        },
        {
          id: 4,
          tags: {
            name: "French Embassy",
            office: "diplomatic",
            diplomatic: "embassy",
          },
          lat: 51.45,
          lon: -0.19,
        },
      ],
      sampleGameArea,
      "foreign_consulate",
    );

    expect(features).toEqual([
      {
        id: "3",
        name: "US Consulate",
        point: [51.45, -0.18],
        inPlayArea: true,
      },
      {
        id: "4",
        name: "French Embassy",
        point: [51.45, -0.19],
        inPlayArea: true,
      },
    ]);
  });

  it("fetchMatchingFeaturesInArea drops honorary consulates via Matching Overpass parse", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 2,
          tags: {
            name: "Honorary Consulate",
            office: "diplomatic",
            diplomatic: "consulate",
          },
          lat: 51.45,
          lon: -0.17,
        },
        {
          id: 3,
          tags: {
            name: "US Consulate",
            office: "diplomatic",
            diplomatic: "consulate",
          },
          lat: 51.45,
          lon: -0.18,
        },
      ],
    });

    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "foreign_consulate");
    expect(features.map((feature) => feature.name)).toEqual(["US Consulate"]);
  });

  it("fetchMatchingFeaturesInArea drops miniature golf via Matching Overpass parse", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 1,
          tags: {
            name: "Mini Putt",
            leisure: "golf_course",
            miniature: "yes",
          },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: {
            name: "City Links",
            leisure: "golf_course",
          },
          lat: 51.45,
          lon: -0.17,
        },
      ],
    });

    const features = await fetchMatchingFeaturesInArea(sampleGameArea, "golf_course");
    expect(features.map((feature) => feature.name)).toEqual(["City Links"]);
  });

  it("breaks nearest-feature ties by feature id", () => {
    const nearest = pickNearestMatchingFeature(
      [51.45, -0.16],
      [
        {
          id: "b",
          name: "B",
          point: [51.45, -0.161],
        },
        {
          id: "a",
          name: "A",
          point: [51.45, -0.161],
        },
      ],
    );

    expect(nearest?.id).toBe("a");
  });

  it("picks in-play-area nearest and ignores closer outside features", () => {
    const nearest = pickMatchingFeatureForAnchor(
      [51.45, -0.16],
      [
        {
          id: "outside-close",
          name: "Outside",
          point: [51.4501, -0.1601],
          inPlayArea: false,
        },
        {
          id: "inside-far",
          name: "Inside",
          point: [51.451, -0.162],
          inPlayArea: true,
        },
      ],
      "zoo",
    );

    expect(nearest?.id).toBe("inside-far");
  });

  it("returns null for distance pick when no in-play-area features exist", () => {
    const nearest = pickMatchingFeatureForAnchor(
      [51.45, -0.16],
      [
        {
          id: "outside-only",
          name: "Outside",
          point: [51.4501, -0.1601],
          inPlayArea: false,
        },
      ],
      "zoo",
    );

    expect(nearest).toBeNull();
  });

  it("preserves inPlayArea through station name length aggregation", () => {
    const features = buildStationNameLengthFeatures([
      {
        id: "s1",
        name: "Central",
        point: [51.45, -0.16],
        inPlayArea: true,
      },
    ]);

    expect(features).toHaveLength(1);
    expect(features[0]?.inPlayArea).toBe(true);
  });

  it("round-trips serialized feature lists", () => {
    const features = [
      {
        id: "1",
        name: "City Zoo",
        point: [51.45, -0.18] as [number, number],
      },
    ];

    expect(deserializeMatchingFeatures(serializeMatchingFeatures(features))).toEqual(features);
  });
});
