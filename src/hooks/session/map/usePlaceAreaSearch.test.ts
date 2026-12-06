import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeocodedPlace } from "../../../services/geo/geocoding";
import { usePlaceAreaSearch } from "./usePlaceAreaSearch";

const searchPlaces = vi.hoisted(() => vi.fn());

vi.mock("../../../services/geo/geocoding", () => ({
  searchPlaces,
  searchPlacesSettled: async (query: string, options?: unknown) => {
    try {
      const places = (await searchPlaces(query, options)) as GeocodedPlace[];
      return { ok: true as const, places };
    } catch (nextError) {
      return {
        ok: false as const,
        message: nextError instanceof Error ? nextError.message : "Place search failed.",
      };
    }
  },
}));

vi.mock("../../../services/core/location/geolocation", () => ({
  queryGeolocationPermission: vi.fn(async () => "prompt" as const),
  getCurrentPosition: vi.fn(async () => {
    throw new Error("no gps");
  }),
  requestLocationAccess: vi.fn(async () => {
    throw new Error("no gps");
  }),
}));

function place(id: string, displayName: string, lat: number, lng: number): GeocodedPlace {
  return {
    id,
    displayName,
    center: [lat, lng],
    bounds: {
      south: lat - 0.1,
      west: lng - 0.1,
      north: lat + 0.1,
      east: lng + 0.1,
    },
    placeCategory: "city",
    approximateAreaSqMi: 10,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("usePlaceAreaSearch", () => {
  beforeEach(() => {
    searchPlaces.mockReset();
  });

  it("ignores stale search results when a newer search finishes first", async () => {
    const first = deferred<GeocodedPlace[]>();
    const second = deferred<GeocodedPlace[]>();
    searchPlaces
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const { result } = renderHook(() => usePlaceAreaSearch());

    act(() => {
      result.current.setLocationQuery("Dublin");
    });

    let firstSearch!: Promise<void>;
    act(() => {
      firstSearch = result.current.handleSearch();
    });

    act(() => {
      result.current.setLocationQuery("Cork");
    });

    let secondSearch!: Promise<void>;
    act(() => {
      secondSearch = result.current.handleSearch();
    });

    await act(async () => {
      second.resolve([place("cork", "Cork", 51.9, -8.5)]);
      await secondSearch;
    });

    await act(async () => {
      first.resolve([place("dublin", "Dublin", 53.35, -6.26)]);
      await firstSearch;
    });

    expect(result.current.selectedPlace?.id).toBe("cork");
    expect(result.current.searchLoading).toBe(false);
  });

  it("tracks each search with a load task and cancels a superseded one", async () => {
    const first = deferred<GeocodedPlace[]>();
    searchPlaces
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce([place("cork", "Cork", 51.9, -8.5)]);
    const { result } = renderHook(() => usePlaceAreaSearch());

    act(() => {
      result.current.setLocationQuery("Dublin");
    });
    let firstSearch!: Promise<void>;
    act(() => {
      firstSearch = result.current.handleSearch();
    });
    const firstTask = result.current.searchTask;
    expect(firstTask?.getSnapshot().status).toBe("running");
    expect(searchPlaces).toHaveBeenLastCalledWith(
      "Dublin",
      expect.objectContaining({ signal: firstTask?.signal, node: firstTask?.root }),
    );

    await act(async () => {
      await result.current.handleSearch();
    });
    expect(firstTask?.getSnapshot().status).toBe("cancelled");
    expect(result.current.searchTask?.getSnapshot().status).toBe("done");

    await act(async () => {
      first.resolve([]);
      await firstSearch;
    });
    expect(result.current.selectedPlace?.id).toBe("cork");
  });

  it("always applies the first ranked result and keeps extras for switching", async () => {
    const dublin = place("dublin", "Dublin", 53.35, -6.26);
    const cork = place("cork", "Cork", 51.9, -8.5);
    searchPlaces.mockResolvedValueOnce([dublin, cork]);
    const onPlaceApplied = vi.fn();
    const { result } = renderHook(() => usePlaceAreaSearch({ onPlaceApplied }));

    act(() => {
      result.current.setLocationQuery("Ireland");
    });
    await act(async () => {
      await result.current.handleSearch();
    });

    expect(result.current.selectedPlace?.id).toBe("dublin");
    expect(result.current.searchResults.map((item) => item.id)).toEqual(["dublin", "cork"]);
    expect(onPlaceApplied).toHaveBeenCalledWith(dublin);

    act(() => {
      result.current.applyPlace(cork);
    });

    expect(result.current.selectedPlace?.id).toBe("cork");
    expect(result.current.searchResults.map((item) => item.id)).toEqual(["dublin", "cork"]);
    expect(onPlaceApplied).toHaveBeenLastCalledWith(cork);
  });
});
