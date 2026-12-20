import { act, renderHook, waitFor } from "@testing-library/react";
import type { Feature, LineString } from "geojson";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MEASURING_ALL_PLACES_SOFT_CAP } from "@/domain/geometry/measuring/measuringPlaceBudget";
import { ANALYTICS_EVENTS, track } from "@/services/core/analytics/analytics";
import {
  OverpassSplitBudgetExceededError,
  overpassErrorMessage,
} from "@/services/core/overpass/overpassClient";
import type { LoadTask } from "@/services/core/progress/loadTask";
import { registerMapLibreMap } from "@/services/geo/maplibre/mapLibreMapRegistry";
import { resolveCoastlineContextFromCache } from "@/services/geo/overpass/coastline";
import { fetchMeasuringPlacesInArea } from "@/services/geo/overpass/measuringPlaces";
import { useMapStore } from "@/state/mapStore";
import { createTestPinAnnotation } from "@/test/fixtures/sessions";
import {
  fetchMeasuringCoastlineContext,
  fetchMeasuringLinearContext,
} from "../measuringToolResolvers";
import { useMeasuringAnchorLoaders } from "./useMeasuringAnchorLoaders";
import { useMeasuringDraftState } from "./useMeasuringDraftState";

vi.mock("@/services/geo/overpass/measuringPlaces", () => ({
  fetchMeasuringPlacesInArea: vi.fn(),
  measuringPlaceNotFoundMessage: () => "No places",
}));

vi.mock("@/services/geo/overpass/coastline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/geo/overpass/coastline")>();
  return {
    ...actual,
    resolveCoastlineContextFromCache: vi.fn(),
  };
});

vi.mock("../measuringToolResolvers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../measuringToolResolvers")>();
  return {
    ...actual,
    fetchMeasuringCoastlineContext: vi.fn(),
    fetchMeasuringLinearContext: vi.fn(),
  };
});

vi.mock("@/services/core/analytics/analytics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/core/analytics/analytics")>();
  return { ...actual, track: vi.fn() };
});

const fetchMock = vi.mocked(fetchMeasuringPlacesInArea);
const trackMock = vi.mocked(track);
const resolveCoastlineCacheMock = vi.mocked(resolveCoastlineContextFromCache);
const fetchCoastlineMock = vi.mocked(fetchMeasuringCoastlineContext);
const fetchLinearMock = vi.mocked(fetchMeasuringLinearContext);

const dublinishArea = {
  type: "Polygon",
  coordinates: [
    [
      [-6.4, 53.3],
      [-6.2, 53.3],
      [-6.2, 53.4],
      [-6.4, 53.4],
      [-6.4, 53.3],
    ],
  ],
} as const;

const packCoastSegment: Feature<LineString> = {
  type: "Feature",
  properties: {},
  geometry: {
    type: "LineString",
    coordinates: [
      [-6.38, 53.32],
      [-6.3, 53.33],
    ],
  },
};

describe("useMeasuringAnchorLoaders tile preview", () => {
  beforeEach(() => {
    useMapStore.setState({ mapStyle: "standard" });
    fetchMock.mockReset();
    resolveCoastlineCacheMock.mockReset();
    fetchCoastlineMock.mockReset();
    registerMapLibreMap({
      getStyle: () => ({
        sources: { openmaptiles: {} },
        layers: [],
      }),
      querySourceFeatures: () => [
        {
          type: "Feature",
          id: 9,
          properties: { name: "Tile Museum", class: "museum" },
          geometry: { type: "Point", coordinates: [-0.1, 51.5] },
        },
      ],
    } as never);
  });

  it("shows tile provisional places then upgrades to confirmed", async () => {
    let resolveConfirm!: (
      places: Array<{
        id: string;
        name: string;
        point: [number, number];
      }>,
    ) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    const gameArea = {
      type: "Polygon",
      coordinates: [
        [
          [-0.2, 51.4],
          [-0.2, 51.6],
          [0, 51.6],
          [0, 51.4],
          [-0.2, 51.4],
        ],
      ],
    } as const;

    const { result } = renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: gameArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });

    let loadPromise!: Promise<void>;
    act(() => {
      loadPromise = result.current.loaders.loadAllPlacesAt([51.5, -0.1], "museum");
    });

    await waitFor(() => {
      expect(result.current.draft.measuringPlaces[0]?.name).toBe("Tile Museum");
      expect(result.current.draft.measuringPlaces[0]?.confirmStatus).toBe("provisional");
    });

    await act(async () => {
      resolveConfirm([
        {
          id: "osm:confirmed",
          name: "Confirmed Museum",
          point: [51.501, -0.1],
        },
      ]);
      await loadPromise;
    });

    expect(result.current.draft.measuringPlaces[0]?.name).toBe("Confirmed Museum");
    expect(result.current.draft.measuringPlaces[0]?.confirmStatus !== "provisional").toBe(true);
  });
});

describe("useMeasuringAnchorLoaders coastline pack seed", () => {
  beforeEach(() => {
    resolveCoastlineCacheMock.mockReset();
    fetchCoastlineMock.mockReset();
  });

  it("seeds draft coastline segments from pack before Overpass enrich lands", async () => {
    resolveCoastlineCacheMock.mockReturnValue(null);
    fetchCoastlineMock.mockResolvedValue({
      ok: true,
      coastPoint: [53.33, -6.34],
      distanceMeters: 1_200,
      segments: [packCoastSegment],
    });

    const { result } = renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
        sessionRules: { regionPackId: "dublin" } as never,
      });
      return { draft, loaders };
    });

    act(() => {
      result.current.draft.setMeasuringSubject("coastline");
      result.current.draft.setMeasuringOptionChosen(true);
    });

    await act(async () => {
      await result.current.loaders.loadMeasuringCoastlineAt([53.35, -6.26]);
    });

    expect(result.current.draft.measuringCoastSegments).toEqual([packCoastSegment]);
    expect(result.current.draft.measuringLoading).toBe(false);
  });

  it("clears stale coastline geometry as soon as re-resolve starts", async () => {
    resolveCoastlineCacheMock.mockReturnValue(null);
    let resolveFetch!: (value: {
      ok: true;
      coastPoint: [number, number];
      distanceMeters: number;
      segments: Feature<LineString>[];
    }) => void;
    fetchCoastlineMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { result } = renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
        sessionRules: { regionPackId: "dublin" } as never,
      });
      return { draft, loaders };
    });

    act(() => {
      result.current.draft.setMeasuringSubject("coastline");
      result.current.draft.setMeasuringOptionChosen(true);
      result.current.draft.setMeasuringTargetPoint([53.33, -6.34]);
      result.current.draft.setMeasuringDistanceMeters(1_200);
      result.current.draft.setMeasuringCoastSegments([packCoastSegment]);
    });

    let loadPromise!: Promise<void>;
    act(() => {
      loadPromise = result.current.loaders.loadMeasuringCoastlineAt([53.35, -6.26]);
    });

    expect(result.current.draft.measuringLoading).toBe(true);
    expect(result.current.draft.measuringTargetPoint).toBeNull();
    expect(result.current.draft.measuringDistanceMeters).toBeNull();
    expect(result.current.draft.measuringCoastSegments).toEqual([]);

    await act(async () => {
      resolveFetch({
        ok: true,
        coastPoint: [53.34, -6.3],
        distanceMeters: 800,
        segments: [packCoastSegment],
      });
      await loadPromise;
    });

    expect(result.current.draft.measuringLoading).toBe(false);
    expect(result.current.draft.measuringCoastSegments).toEqual([packCoastSegment]);
  });
});

describe("useMeasuringAnchorLoaders linear empty", () => {
  beforeEach(() => {
    fetchLinearMock.mockReset();
  });

  it("marks kind unavailable and reopens catalog when linear resolve is empty", async () => {
    fetchLinearMock.mockResolvedValue({
      ok: false,
      message: "No high speed train line found in this play area.",
    });

    const { result } = renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });

    act(() => {
      result.current.draft.setMeasuringSubject("location");
      result.current.draft.setMeasuringLocationCategory("high_speed_rail_line");
      result.current.draft.setMeasuringOptionChosen(true);
      result.current.draft.setMeasuringSeekerPoint([53.35, -6.26]);
    });

    await act(async () => {
      await result.current.loaders.loadMeasuringLinearAt([53.35, -6.26]);
    });

    expect(result.current.draft.unavailableMeasuringFromKinds.has("high_speed_rail_line")).toBe(
      true,
    );
    expect(result.current.draft.catalogNotice).toBe(
      "No high speed train line found in this play area.",
    );
    expect(result.current.draft.measuringOptionChosen).toBe(false);
    expect(result.current.draft.measuringSeekerPoint).toBeNull();
    expect(result.current.draft.measuringLoading).toBe(false);
  });
});

describe("useMeasuringAnchorLoaders POI pins", () => {
  beforeEach(() => {
    useMapStore.setState({ mapStyle: "standard" });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue([]);
    registerMapLibreMap({
      getStyle: () => ({ sources: { openmaptiles: {} }, layers: [] }),
      querySourceFeatures: () => [],
    } as never);
  });

  it("offers a tagged pin only for its own category", async () => {
    const zooPin = createTestPinAnnotation({
      id: "pin-zoo",
      geometry: {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [-6.3, 53.35] },
      },
      metadata: { createdAt: "2026-01-01T00:00:00.000Z", label: "Pop-up zoo", poiCategory: "zoo" },
    });

    const { result } = renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        annotations: [zooPin],
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "zoo");
    });
    expect(result.current.draft.measuringPlaces).toEqual([
      { id: "pin-zoo", name: "Pop-up zoo", point: [53.35, -6.3] },
    ]);

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "museum");
    });
    expect(result.current.draft.measuringPlaces.map((place) => place.id)).not.toContain("pin-zoo");
  });
});

describe("useMeasuringAnchorLoaders cancel", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    // Hangs until the task's signal aborts, like a slow Overpass search.
    fetchMock.mockImplementation(
      (_area, _category, _custom, _pack, options) =>
        new Promise((_resolve, reject) => {
          options?.task?.signal.addEventListener("abort", () =>
            reject(new DOMException("Cancelled.", "AbortError")),
          );
        }),
    );
  });

  function renderLoaders() {
    return renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });
  }

  it("returns to the catalog with no error when the user cancels", async () => {
    const { result } = renderLoaders();
    act(() => {
      result.current.draft.setMeasuringOptionChosen(true);
      result.current.draft.setMeasuringSeekerPoint([53.34, -6.3]);
    });
    let load!: Promise<void>;
    act(() => {
      load = result.current.loaders.loadAllPlacesAt([53.34, -6.3], "commercial_airport");
    });
    await waitFor(() => expect(result.current.draft.measuringLoadTask).not.toBeNull());

    await act(async () => {
      result.current.draft.measuringLoadTask?.cancel();
      await load;
    });

    expect(result.current.draft.measuringLoading).toBe(false);
    expect(result.current.draft.measuringOptionChosen).toBe(false);
    expect(result.current.draft.measuringSeekerPoint).toBeNull();
    expect(result.current.draft.measuringError).toBeNull();
  });

  it("does not reopen the catalog when a newer search supersedes the old one", async () => {
    const { result } = renderLoaders();
    act(() => {
      result.current.draft.setMeasuringOptionChosen(true);
    });
    let first!: Promise<void>;
    act(() => {
      first = result.current.loaders.loadAllPlacesAt([53.34, -6.3], "commercial_airport");
    });
    await waitFor(() => expect(result.current.draft.measuringLoadTask).not.toBeNull());
    const firstTask = result.current.draft.measuringLoadTask;

    await act(async () => {
      void result.current.loaders.loadAllPlacesAt([53.35, -6.31], "commercial_airport");
      await first;
    });

    expect(firstTask?.signal.aborted).toBe(true);
    expect(result.current.draft.measuringOptionChosen).toBe(true);
    expect(result.current.draft.measuringLoading).toBe(true);
  });
});

describe("useMeasuringAnchorLoaders cancel scope", () => {
  function renderLoaders() {
    return renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });
  }

  beforeEach(() => {
    fetchMock.mockReset();
    resolveCoastlineCacheMock.mockReset();
    resolveCoastlineCacheMock.mockReturnValue(null);
    fetchCoastlineMock.mockReset();
  });

  it("keeps the newer load's spinner when a different kind supersedes", async () => {
    fetchMock.mockImplementation(
      (_area, _category, _custom, _pack, options) =>
        new Promise((_resolve, reject) => {
          options?.task?.signal.addEventListener("abort", () =>
            reject(new DOMException("Superseded.", "AbortError")),
          );
        }),
    );
    // The coastline load never settles, so loading must stay true for it.
    fetchCoastlineMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderLoaders();

    let places!: Promise<void>;
    act(() => {
      places = result.current.loaders.loadAllPlacesAt([53.34, -6.3], "museum");
    });
    await waitFor(() => expect(result.current.draft.measuringLoadTask).not.toBeNull());

    await act(async () => {
      void result.current.loaders.loadMeasuringCoastlineAt([53.34, -6.3]);
      await places;
    });

    expect(result.current.draft.measuringLoading).toBe(true);
  });

  it("stops a background enrich when a newer load starts", async () => {
    let enrichSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(async (_area, _category, _custom, _pack, options) => {
      const enrich = options?.createEnrichTask?.();
      enrichSignal = enrich?.signal;
      return [{ id: "pack:1", name: "Bundled Museum", point: [53.34, -6.3] }];
    });
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "museum");
    });
    expect(enrichSignal?.aborted).toBe(false);

    act(() => {
      void result.current.loaders.loadAllPlacesAt([53.35, -6.31], "museum");
    });
    expect(enrichSignal?.aborted).toBe(true);
  });
});

describe("useMeasuringAnchorLoaders enrich send gate", () => {
  type FetchOptions = Parameters<typeof fetchMeasuringPlacesInArea>[4];
  const bundled = [
    { id: "pack:1", name: "Bundled Park", point: [53.34, -6.3] as [number, number] },
  ];
  const merged = [
    ...bundled,
    { id: "osm:2", name: "Overpass Park", point: [53.341, -6.301] as [number, number] },
  ];

  function renderLoaders() {
    return renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });
  }

  function mockBundledWithEnrich() {
    const calls: Array<{ options: FetchOptions; enrich: LoadTask | undefined }> = [];
    fetchMock.mockImplementation(async (_area, _category, _custom, _pack, options) => {
      calls.push({ options, enrich: options?.createEnrichTask?.() });
      return bundled;
    });
    return calls;
  }

  beforeEach(() => {
    fetchMock.mockReset();
    resolveCoastlineCacheMock.mockReset();
    fetchCoastlineMock.mockReset();
  });

  it("keeps the chosen target when enrich refreshes places after an answer", async () => {
    const preview = [
      { id: "preview-target", name: "Preview Park", point: [53.36, -6.3] as [number, number] },
    ];
    const calls: Array<{ options: FetchOptions; enrich: LoadTask | undefined }> = [];
    fetchMock.mockImplementation(async (_area, _category, _custom, _pack, options) => {
      calls.push({ options, enrich: options?.createEnrichTask?.() });
      return preview;
    });
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
    });
    const distance = result.current.draft.measuringDistanceMeters;
    const targetPoint = result.current.draft.measuringTargetPoint;

    act(() => {
      result.current.draft.setMeasuringAnswer("closer");
    });
    act(() => {
      calls[0]?.options?.onEnrich?.([
        { id: "closer-park", name: "Closer Park", point: [53.341, -6.3] },
      ]);
    });

    expect(result.current.draft.measuringPlaces.map((place) => place.id)).toContain(
      "preview-target",
    );
    expect(result.current.draft.measuringTargetPoint).toEqual(targetPoint);
    expect(result.current.draft.measuringDistanceMeters).toBe(distance);
  });

  it("holds send while the background enrich runs, then releases with the merged list", async () => {
    const calls = mockBundledWithEnrich();
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
    });
    expect(result.current.draft.measuringPlaces).toHaveLength(1);
    expect(result.current.draft.measuringLoading).toBe(true);
    expect(result.current.draft.measuringLoadTask).toBe(calls[0]?.enrich);

    act(() => {
      calls[0]?.enrich?.complete();
      calls[0]?.options?.onEnrich?.(merged);
    });
    expect(result.current.draft.measuringPlaces).toHaveLength(2);
    expect(result.current.draft.measuringLoading).toBe(false);
  });

  it("releases send when the background enrich fails", async () => {
    const calls = mockBundledWithEnrich();
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
    });
    expect(result.current.draft.measuringLoading).toBe(true);

    act(() => {
      calls[0]?.enrich?.fail(new Error("Overpass 504"));
    });
    expect(result.current.draft.measuringPlaces).toHaveLength(1);
    expect(result.current.draft.measuringLoading).toBe(false);
  });

  it("keeps the newer load's gate when a superseded enrich stops", async () => {
    const calls = mockBundledWithEnrich();
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
    });
    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.31], "park");
    });

    expect(calls[0]?.enrich?.getSnapshot().status).toBe("cancelled");
    expect(result.current.draft.measuringLoading).toBe(true);

    act(() => {
      calls[1]?.enrich?.fail(new Error("Overpass 504"));
    });
    expect(result.current.draft.measuringLoading).toBe(false);
  });

  it("releases send when the background enrich becomes overdue", async () => {
    vi.useFakeTimers();
    try {
      const calls = mockBundledWithEnrich();
      const { result } = renderLoaders();

      await act(async () => {
        await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
      });
      expect(result.current.draft.measuringLoading).toBe(true);

      const enrich = calls[0]?.enrich;
      expect(enrich).toBeTruthy();

      act(() => {
        enrich!
          .stage({
            kind: "fetch",
            label: "Searching map data",
            historyKey: "test:measuring-enrich-overdue",
            expectedMs: 4_000,
          })
          .start();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6_500);
      });

      expect(enrich!.getSnapshot().overdue).toBe(true);
      expect(result.current.draft.measuringLoading).toBe(false);
      expect(enrich!.getSnapshot().status).toBe("running");
      expect(result.current.draft.measuringLoadTask).toBe(enrich);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still merges places after an overdue send-gate release", async () => {
    vi.useFakeTimers();
    try {
      const calls = mockBundledWithEnrich();
      const { result } = renderLoaders();

      await act(async () => {
        await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
      });

      const enrich = calls[0]!.enrich!;
      act(() => {
        enrich
          .stage({
            kind: "fetch",
            label: "Searching map data",
            historyKey: "test:measuring-enrich-overdue-merge",
            expectedMs: 4_000,
          })
          .start();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6_500);
      });
      expect(result.current.draft.measuringLoading).toBe(false);
      expect(result.current.draft.measuringPlaces).toHaveLength(1);

      act(() => {
        enrich.complete();
        calls[0]!.options?.onEnrich?.(merged);
      });
      expect(result.current.draft.measuringPlaces).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

const PLACES_BUDGET_MESSAGE =
  "Places in the play area didn't load. Try again or pick another category.";

describe("useMeasuringAnchorLoaders split budget", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  function renderLoaders() {
    return renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });
  }

  it("maps a split-budget failure to the Places message and clears loading", async () => {
    fetchMock.mockRejectedValue(new OverpassSplitBudgetExceededError());
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.34, -6.3], "park");
    });

    expect(result.current.draft.measuringLoading).toBe(false);
    expect(result.current.draft.measuringError).toBe(PLACES_BUDGET_MESSAGE);
  });

  it("keeps the shared budget error message neutral", () => {
    expect(overpassErrorMessage(new OverpassSplitBudgetExceededError())).toBe(
      "Map data didn't load.",
    );
    expect(overpassErrorMessage(new OverpassSplitBudgetExceededError())).not.toBe(
      PLACES_BUDGET_MESSAGE,
    );
  });
});

describe("useMeasuringAnchorLoaders places telemetry", () => {
  beforeEach(() => {
    useMapStore.setState({ mapStyle: "standard" });
    fetchMock.mockReset();
    trackMock.mockReset();
  });

  function renderLoaders() {
    return renderHook(() => {
      const draft = useMeasuringDraftState([]);
      const loaders = useMeasuringAnchorLoaders({
        active: true,
        gameArea: dublinishArea as never,
        setMapError: vi.fn(),
        draft,
      });
      return { draft, loaders };
    });
  }

  it("reports the fetched total and whether it exceeds the soft cap", async () => {
    const total = MEASURING_ALL_PLACES_SOFT_CAP + 1000;
    fetchMock.mockImplementation(async (_area, _category, _custom, _pack, options) => {
      options?.onBudget?.({ total, subsampled: false });
      return [{ id: "osm:1", name: "Museum", point: [53.35, -6.3] }];
    });
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "museum");
    });

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.measuring_places_loaded, {
      category: "museum",
      total,
      subsampled: true,
      cap: MEASURING_ALL_PLACES_SOFT_CAP,
    });
  });

  it("reduces custom categories to their prefix and reports under-cap loads", async () => {
    fetchMock.mockResolvedValue([{ id: "osm:2", name: "Spot", point: [53.35, -6.3] }]);
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "custom:secret-id");
    });

    expect(trackMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.measuring_places_loaded, {
      category: "custom",
      total: 1,
      subsampled: false,
      cap: MEASURING_ALL_PLACES_SOFT_CAP,
    });
  });

  it("does not report a fetch superseded by a newer load", async () => {
    let resolveFirst!: (
      places: Array<{ id: string; name: string; point: [number, number] }>,
    ) => void;
    fetchMock
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce([{ id: "osm:3", name: "Newer", point: [53.35, -6.3] }]);
    const { result } = renderLoaders();

    let first!: Promise<void>;
    act(() => {
      first = result.current.loaders.loadAllPlacesAt([53.35, -6.3], "museum");
    });
    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "library");
    });
    await act(async () => {
      resolveFirst([{ id: "osm:4", name: "Stale", point: [53.35, -6.3] }]);
      await first;
    });

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith(
      ANALYTICS_EVENTS.measuring_places_loaded,
      expect.objectContaining({ category: "library" }),
    );
  });

  it("reports bundled loads once with the merged total after enrich", async () => {
    let options: Parameters<typeof fetchMeasuringPlacesInArea>[4];
    fetchMock.mockImplementation(async (_area, _category, _custom, _pack, fetchOptions) => {
      options = fetchOptions;
      fetchOptions?.createEnrichTask?.();
      fetchOptions?.onBudget?.({ total: 1, subsampled: false });
      return [{ id: "pack:1", name: "Bundled", point: [53.35, -6.3] }];
    });
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "museum");
    });
    expect(trackMock).not.toHaveBeenCalled();

    const mergedTotal = MEASURING_ALL_PLACES_SOFT_CAP + 1;
    act(() => {
      options?.onBudget?.({ total: mergedTotal, subsampled: false });
      options?.onEnrich?.([
        { id: "pack:1", name: "Bundled", point: [53.35, -6.3] },
        { id: "osm:9", name: "Merged", point: [53.351, -6.3] },
      ]);
    });

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.measuring_places_loaded, {
      category: "museum",
      total: mergedTotal,
      subsampled: true,
      cap: MEASURING_ALL_PLACES_SOFT_CAP,
    });
  });

  it("reports the bundle total when the background enrich fails", async () => {
    let enrich: LoadTask | undefined;
    fetchMock.mockImplementation(async (_area, _category, _custom, _pack, fetchOptions) => {
      enrich = fetchOptions?.createEnrichTask?.();
      fetchOptions?.onBudget?.({ total: 1, subsampled: false });
      return [{ id: "pack:1", name: "Bundled", point: [53.35, -6.3] }];
    });
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "museum");
    });
    act(() => {
      enrich?.fail(new Error("overpass down"));
    });

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith(ANALYTICS_EVENTS.measuring_places_loaded, {
      category: "museum",
      total: 1,
      subsampled: false,
      cap: MEASURING_ALL_PLACES_SOFT_CAP,
    });
  });

  it("does not report a failed fetch", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    const { result } = renderLoaders();

    await act(async () => {
      await result.current.loaders.loadAllPlacesAt([53.35, -6.3], "museum");
    });

    expect(trackMock).not.toHaveBeenCalled();
  });
});
