import { afterEach, describe, expect, it, vi } from "vitest";
import { expandBoundingBox } from "@/domain/geometry/gameArea/gameAreaBounds";
import * as overpassClient from "../../core/overpass/overpassClient";
import { ABANDON_GRACE_MS, clearGeographicFeatureCacheForTests } from "../cache";
import { formatOverpassBbox } from "./query";
import { clearBundledPoiCacheForTests } from "./regionPackPoi";
import {
  buildTentacleOverpassQuery,
  fetchTentaclePois,
  nearestTentaclePoi,
  parseTentaclePois,
  tentacleCategoryForTags,
} from "./tentacleOverpass";

describe("tentacle overpass", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearBundledPoiCacheForTests();
    await clearGeographicFeatureCacheForTests();
  });

  it("builds a query for the selected category only", () => {
    const center: [number, number] = [51.5, -0.12];
    const radiusMeters = 1609.344;
    const query = buildTentacleOverpassQuery(center, radiusMeters, "museum");
    const bbox = formatOverpassBbox(
      expandBoundingBox(
        { south: center[0], north: center[0], west: center[1], east: center[1] },
        radiusMeters,
      ),
    );

    expect(query).toContain("tourism=museum");
    expect(query).toContain("amenity=museum");
    expect(query).not.toContain("amenity=library");
    expect(query).not.toContain("around:");
    expect(query).toContain(`(${bbox})`);
    expect(query).toMatch(/out center\s*;/);
    expect(query).not.toContain("out center 40");
  });

  it("builds metro queries without around", () => {
    const query = buildTentacleOverpassQuery([51.5, -0.12], 1609.344, "metro_line");

    expect(query).not.toContain("around:");
    expect(query).toContain('route"~"subway|light_rail|tram|monorail"');
    expect(query).toMatch(/out center\s*;/);
    expect(query).not.toContain("out center 40");
  });

  it("drops unnamed or disused venues and assigns the selected category", () => {
    const pois = parseTentaclePois(
      [
        {
          id: 1,
          tags: { tourism: "museum", name: "City Museum" },
          lat: 51.5,
          lon: -0.12,
        },
        {
          id: 2,
          tags: { amenity: "library", name: "Central Library" },
          lat: 51.51,
          lon: -0.11,
        },
        {
          id: 3,
          tags: { amenity: "cinema" },
          lat: 51.52,
          lon: -0.1,
        },
        {
          id: 4,
          tags: { amenity: "hospital", name: "Old Hospital", disused: "yes" },
          lat: 51.53,
          lon: -0.09,
        },
      ],
      "museum",
    );

    expect(pois).toEqual([
      {
        id: "1",
        name: "City Museum",
        lat: 51.5,
        lng: -0.12,
        category: "museum",
      },
    ]);
  });

  it("parses primary tags.wikidata into wikidataId", () => {
    const pois = parseTentaclePois(
      [
        {
          id: 766370217,
          tags: {
            tourism: "museum",
            name: "Aeroporto di Lugano-Agno",
            wikidata: "Q661389",
          },
          lat: 51.5,
          lon: -0.12,
        },
        {
          id: 2,
          tags: { tourism: "museum", name: "No Wiki Museum", wikidata: " Q999 " },
          lat: 51.51,
          lon: -0.11,
        },
        {
          id: 3,
          tags: {
            tourism: "museum",
            name: "Invalid Wiki Museum",
            "brand:wikidata": "Q1",
            wikidata: "P123",
          },
          lat: 51.52,
          lon: -0.1,
        },
      ],
      "museum",
    );

    expect(pois).toEqual([
      {
        id: "766370217",
        name: "Aeroporto di Lugano-Agno",
        lat: 51.5,
        lng: -0.12,
        category: "museum",
        wikidataId: "Q661389",
      },
      {
        id: "2",
        name: "No Wiki Museum",
        lat: 51.51,
        lng: -0.11,
        category: "museum",
        wikidataId: "Q999",
      },
      {
        id: "3",
        name: "Invalid Wiki Museum",
        lat: 51.52,
        lng: -0.1,
        category: "museum",
      },
    ]);
    expect(pois[2]?.wikidataId).toBeUndefined();
  });

  it("deduplicates repeated elements by id", () => {
    const pois = parseTentaclePois(
      [
        {
          id: 10,
          tags: { tourism: "museum", name: "Dup Museum" },
          lat: 51.5,
          lon: -0.12,
        },
        {
          id: 10,
          tags: { tourism: "museum", name: "Dup Museum" },
          lat: 51.5,
          lon: -0.12,
        },
      ],
      "museum",
    );

    expect(pois).toHaveLength(1);
  });

  it("resolves the nearest POI to a point with tie-break order", () => {
    const pois = parseTentaclePois(
      [
        {
          id: 1,
          tags: { tourism: "museum", name: "Near Museum" },
          lat: 51.5005,
          lon: -0.12,
        },
        {
          id: 2,
          tags: { tourism: "museum", name: "Far Museum" },
          lat: 51.6,
          lon: -0.12,
        },
      ],
      "museum",
    );

    const answer = nearestTentaclePoi([51.5, -0.12], pois);

    expect(answer?.poiId).toBe("1");
  });

  it("returns null when no candidates exist", () => {
    expect(nearestTentaclePoi([51.5, -0.12], [])).toBeNull();
  });

  it("drops Overpass pois farther than the search radius", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 1,
          tags: { tourism: "museum", name: "Near" },
          lat: 51.5,
          lon: -0.12,
        },
        {
          id: 2,
          tags: { tourism: "museum", name: "Far" },
          lat: 51.6,
          lon: -0.12,
        },
      ],
    });

    const pois = await fetchTentaclePois([51.5, -0.12], 200, "museum");

    expect(pois.map((poi) => poi.name)).toEqual(["Near"]);
  });

  it("fetches and parses tentacle POIs from Overpass", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 5,
          tags: { amenity: "hospital", name: "General Hospital" },
          lat: 51.5,
          lon: -0.12,
        },
      ],
    });

    const pois = await fetchTentaclePois([51.5, -0.12], 1609.344, "hospital");

    expect(pois).toEqual([
      {
        id: "5",
        name: "General Hospital",
        lat: 51.5,
        lng: -0.12,
        category: "hospital",
      },
    ]);
  });

  it("maps amenity=museum tags to the museum category", () => {
    expect(tentacleCategoryForTags({ amenity: "museum", name: "Science Museum" }, "museum")).toBe(
      "museum",
    );
  });

  it("resolves from the bundle without awaiting slow Overpass when onEnrich is set", async () => {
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
                  lat: 51.5,
                  lng: -0.12,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const pois = await fetchTentaclePois([51.5, -0.12], 1609.344, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    expect(pois).toEqual([
      {
        id: "Q6373",
        name: "British Museum",
        lat: 51.5,
        lng: -0.12,
        category: "museum",
      },
    ]);
    expect(enrich).not.toHaveBeenCalled();

    await overpassStarted;
    resolveOverpass?.({
      elements: [
        {
          id: 42,
          tags: { tourism: "museum", name: "Science Museum" },
          lat: 51.501,
          lon: -0.121,
        },
      ],
    });

    await vi.waitFor(() => {
      expect(enrich).toHaveBeenCalledTimes(1);
    });

    const enriched = enrich.mock.calls[0]?.[0] ?? [];
    expect(enriched.map((poi: { name: string }) => poi.name)).toEqual([
      "Science Museum",
      "British Museum",
    ]);
  });

  it("forwards options.signal into enrich Overpass when createEnrichTask is absent", async () => {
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
                  lat: 51.5,
                  lng: -0.12,
                },
              ],
            }),
          };
        }
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );

    const enrich = vi.fn();
    const pois = await fetchTentaclePois([51.5, -0.12], 1609.344, "museum", {
      regionPackId: "london",
      onEnrich: enrich,
      signal: controller.signal,
      priority: "background",
    });

    expect(pois).toHaveLength(1);
    await overpassStarted;
    expect(overpassSignal).toBeInstanceOf(AbortSignal);
    expect(overpassSignal?.aborted).toBe(false);

    // getOrFetchCached aborts the owned flight only after abandon grace.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    controller.abort();
    await vi.advanceTimersByTimeAsync(ABANDON_GRACE_MS);
    expect(overpassSignal?.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("awaits Overpass when the tentacle bundle is empty", async () => {
    const queryOverpass = vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 8,
          tags: { amenity: "hospital", name: "Live Hospital" },
          lat: 51.5,
          lon: -0.12,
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
    const pois = await fetchTentaclePois([51.5, -0.12], 1609.344, "hospital", {
      regionPackId: "london",
      onEnrich: enrich,
    });

    expect(queryOverpass).toHaveBeenCalled();
    expect(enrich).not.toHaveBeenCalled();
    expect(pois).toEqual([
      {
        id: "8",
        name: "Live Hospital",
        lat: 51.5,
        lng: -0.12,
        category: "hospital",
      },
    ]);
  });

  it("splits a too-expensive tentacle bbox into child bboxes", async () => {
    const queryOverpass = vi
      .spyOn(overpassClient, "queryOverpass")
      .mockRejectedValueOnce(new overpassClient.OverpassQueryTooExpensiveError())
      .mockResolvedValue({
        elements: [
          {
            id: 1,
            tags: { tourism: "museum", name: "City Museum" },
            lat: 51.5,
            lon: -0.12,
          },
        ],
      });

    const pois = await fetchTentaclePois([51.5, -0.12], 24_140, "museum");

    expect(queryOverpass.mock.calls.length).toBeGreaterThan(1);
    expect(pois).toHaveLength(1);
  });

  it("does not split OverpassUnavailableError for tentacle", async () => {
    const queryOverpass = vi
      .spyOn(overpassClient, "queryOverpass")
      .mockRejectedValue(new overpassClient.OverpassUnavailableError());

    await expect(fetchTentaclePois([51.5, -0.12], 24_140, "museum")).rejects.toBeInstanceOf(
      overpassClient.OverpassUnavailableError,
    );
    expect(queryOverpass).toHaveBeenCalledTimes(1);
  });
});
