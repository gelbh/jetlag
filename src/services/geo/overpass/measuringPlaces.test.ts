import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameArea } from "@/domain/map/annotations";
import * as overpassClient from "../../core/overpass/overpassClient";
import * as gtfsPlayAreaStations from "../../transit/gtfsPlayAreaStations";
import { clearGeographicFeatureCacheForTests } from "../cache";
import {
  fetchMeasuringPlacesInArea,
  findNearestMeasuringPlace,
  parseMeasuringPlaces,
} from "./measuringPlaces";
import { formatOverpassBboxFromGameArea } from "./queryHelpers";
import { clearBundledPoiCacheForTests } from "./regionPackPoi";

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

describe("measuring places", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearBundledPoiCacheForTests();
    await clearGeographicFeatureCacheForTests();
  });

  it("filters places to the play area and finds the nearest museum", async () => {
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
          lat: 51.2,
          lon: -0.5,
        },
      ],
    });

    const places = parseMeasuringPlaces(
      [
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
          lat: 51.2,
          lon: -0.5,
        },
      ],
      sampleGameArea,
    );

    expect(places).toHaveLength(2);

    const nearest = await findNearestMeasuringPlace([51.46, -0.15], sampleGameArea, "museum");

    expect(nearest?.name).toBe("Near Museum");
    expect(nearest?.distanceMeters).toBeGreaterThan(0);
  });

  it("drops unnamed or disused venues", () => {
    const places = parseMeasuringPlaces(
      [
        {
          id: 1,
          tags: { tourism: "zoo" },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: { name: "Closed Zoo", disused: "yes" },
          lat: 51.45,
          lon: -0.17,
        },
        {
          id: 3,
          tags: { name: "City Zoo" },
          lat: 51.45,
          lon: -0.18,
        },
      ],
      sampleGameArea,
    );

    expect(places).toEqual([
      {
        id: "3",
        name: "City Zoo",
        point: [51.45, -0.18],
      },
    ]);
  });

  it("parses primary tags.wikidata into wikidataId", () => {
    const places = parseMeasuringPlaces(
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
            name: "Brand Wiki Airport",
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
    );

    expect(places).toEqual([
      {
        id: "766370217",
        name: "Aeroporto di Lugano-Agno",
        point: [51.45, -0.16],
        wikidataId: "Q661389",
      },
      {
        id: "2",
        name: "No Wiki Airport",
        point: [51.45, -0.17],
      },
      {
        id: "3",
        name: "Brand Wiki Airport",
        point: [51.45, -0.18],
      },
    ]);
    expect(places[1]?.wikidataId).toBeUndefined();
    expect(places[2]?.wikidataId).toBeUndefined();
  });

  it("limits map snaps to venues within the search radius", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 1,
          tags: { name: "Far Museum" },
          lat: 51.42,
          lon: -0.19,
        },
      ],
    });

    const nearest = await findNearestMeasuringPlace([51.46, -0.15], sampleGameArea, "museum", {
      maxDistanceMeters: 500,
    });

    expect(nearest).toBeNull();
  });

  it("builds a valid commercial airport overpass query", async () => {
    vi.restoreAllMocks();
    const queryOverpass = vi
      .spyOn(overpassClient, "queryOverpass")
      .mockResolvedValue({ elements: [] });

    await fetchMeasuringPlacesInArea(sampleGameArea, "commercial_airport");

    const query = String(queryOverpass.mock.calls.at(-1)?.[0] ?? "");
    expect(query).toContain("[aeroway=aerodrome][iata]");
    expect(query).toContain("[aeroway=aerodrome][icao]");
    expect(query).not.toContain("aerodrome:type");
  });

  it("forwards options.signal into the Overpass load when no task drives the fetch", async () => {
    vi.restoreAllMocks();
    const controller = new AbortController();
    const queryOverpass = vi
      .spyOn(overpassClient, "queryOverpass")
      .mockImplementation(() => new Promise(() => {}));

    const pending = fetchMeasuringPlacesInArea(
      sampleGameArea,
      "commercial_airport",
      [],
      undefined,
      {
        priority: "background",
        signal: controller.signal,
      },
    );

    await vi.waitFor(() => {
      expect(queryOverpass).toHaveBeenCalled();
    });
    expect(queryOverpass.mock.calls.at(-1)?.[1]).toEqual(
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    controller.abort();
    await expect(pending).rejects.toSatisfy(
      (error: unknown) =>
        (error instanceof Error ||
          (typeof DOMException !== "undefined" && error instanceof DOMException)) &&
        /abort/i.test(String(error.name ?? error)),
    );
  });

  it("drops bus stops when rail_station GTFS filter is all", async () => {
    const fetchGtfs = vi
      .spyOn(gtfsPlayAreaStations, "fetchGtfsMeasuringStationsForPlayArea")
      .mockImplementation(async (_gameArea, query) => {
        const filter = query?.transitStationFilter ?? "all";
        const stations = [
          { id: "bus-1", name: "City Bus", mode: "bus" as const, point: [51.45, -0.16] as const },
          {
            id: "rail-1",
            name: "Central Rail",
            mode: "rail" as const,
            point: [51.451, -0.161] as const,
          },
        ];
        const kept =
          filter === "all" ? stations : stations.filter((station) => filter.includes(station.mode));
        return kept.map(({ id, name, point }) => ({ id, name, point: [...point] }));
      });

    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "rail_station", [], undefined, {
      transitMetroId: "dublin",
      transitStationFilter: "all",
    });

    expect(fetchGtfs).toHaveBeenCalledWith(
      sampleGameArea,
      expect.objectContaining({
        transitMetroId: "dublin",
        transitStationFilter: ["rail", "metro", "tram", "funicular"],
      }),
    );
    expect(places.map((place) => place.name)).toEqual(["Central Rail"]);
  });

  it("soft-caps a dense all-places fetch and reports the full total", async () => {
    const count = 500;
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        tags: { name: `Zoo ${index}` },
        lat: 51.41 + (index % 20) * 0.004,
        lon: -0.19 + Math.floor(index / 20) * 0.003,
      })),
    });
    const onBudget = vi.fn();

    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "zoo", [], undefined, {
      onBudget,
    });

    expect(places.length).toBeLessThanOrEqual(400);
    expect(places.length).toBeGreaterThan(0);
    expect(onBudget).toHaveBeenCalledWith({ total: count, subsampled: true });
  });

  it("reports the unsampled total when the fetch is under the soft cap", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [{ id: 1, tags: { name: "City Zoo" }, lat: 51.45, lon: -0.16 }],
    });
    const onBudget = vi.fn();

    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "zoo", [], undefined, {
      onBudget,
    });

    expect(places).toEqual([{ id: "1", name: "City Zoo", point: [51.45, -0.16] }]);
    expect(onBudget).toHaveBeenCalledWith({ total: 1, subsampled: false });
  });

  it("falls through to Overpass when GTFS measuring stations are empty", async () => {
    vi.spyOn(gtfsPlayAreaStations, "fetchGtfsMeasuringStationsForPlayArea").mockResolvedValue(null);
    const queryOverpass = vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 99,
          tags: { name: "Overpass Station", railway: "station" },
          lat: 51.45,
          lon: -0.16,
        },
      ],
    });

    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "rail_station", [], undefined, {
      transitMetroId: "sydney",
      transitStationFilter: ["tram"],
    });

    expect(queryOverpass).toHaveBeenCalled();
    expect(places.some((place) => place.name === "Overpass Station")).toBe(true);
  });

  it("includes named bodies of water and excludes pools and unnamed water", () => {
    const places = parseMeasuringPlaces(
      [
        {
          id: 1,
          tags: { name: "Serpentine", natural: "water" },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: { natural: "water" },
          lat: 51.45,
          lon: -0.17,
        },
        {
          id: 3,
          tags: { name: "Lido Pool", leisure: "swimming_pool" },
          lat: 51.45,
          lon: -0.18,
        },
        {
          id: 4,
          tags: { name: "Hyde Park Pond", water: "pond" },
          lat: 51.44,
          lon: -0.19,
        },
      ],
      sampleGameArea,
      "body_of_water",
    );

    expect(places).toEqual([
      {
        id: "1",
        name: "Serpentine",
        point: [51.45, -0.16],
      },
      {
        id: "4",
        name: "Hyde Park Pond",
        point: [51.44, -0.19],
      },
    ]);
  });

  it("finds the nearest named body of water", async () => {
    vi.spyOn(overpassClient, "queryOverpass").mockResolvedValue({
      elements: [
        {
          id: 1,
          tags: { name: "Near Lake", natural: "water" },
          lat: 51.45,
          lon: -0.16,
        },
        {
          id: 2,
          tags: { name: "Far Reservoir", landuse: "reservoir" },
          lat: 51.42,
          lon: -0.19,
        },
      ],
    });

    const nearest = await findNearestMeasuringPlace(
      [51.46, -0.15],
      sampleGameArea,
      "body_of_water",
    );

    expect(nearest?.name).toBe("Near Lake");
    expect(nearest?.distanceMeters).toBeGreaterThan(0);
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
    const placesPromise = fetchMeasuringPlacesInArea(sampleGameArea, "museum", [], "london", {
      onEnrich: enrich,
    });

    const places = await placesPromise;
    expect(places).toEqual([
      {
        id: "Q6373",
        name: "British Museum",
        point: [51.45, -0.16],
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
    expect(enriched.map((place: { name: string }) => place.name)).toEqual([
      "Science Museum",
      "British Museum",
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

    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "museum");
    expect(places.some((place) => place.name === "Near Museum")).toBe(true);
    expect(querySpy.mock.calls.length).toBeGreaterThan(1);
  });

  it("awaits Overpass when the bundle is empty or missing", async () => {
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
    const places = await fetchMeasuringPlacesInArea(sampleGameArea, "museum", [], "london", {
      onEnrich: enrich,
    });

    expect(queryOverpass).toHaveBeenCalled();
    expect(enrich).not.toHaveBeenCalled();
    expect(places).toEqual([
      {
        id: "7",
        name: "Live Museum",
        point: [51.45, -0.16],
      },
    ]);
  });
});
