import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergeColocatedDuplicateStops } from "./build-gtfs-static-graph.mjs";

function bundleWith(stops, stopRouteIds) {
  return {
    metroId: "leipzig",
    feedOnestopId: "gtfs-de-free",
    builtAt: "2026-12-29T22:06:09.599Z",
    stops,
    routes: [],
    stopRouteIds,
  };
}

describe("mergeColocatedDuplicateStops", () => {
  it("merges a Hauptbahnhof-style pair and unions routes onto the stop with more routes", () => {
    const merged = mergeColocatedDuplicateStops(
      bundleWith(
        [
          {
            id: "e0p6",
            name: "Hauptbahnhof (Tram/Bus), Leipzig",
            lat: 51.34396,
            lng: 12.38033,
          },
          {
            id: "7pfz",
            name: "Leipzig, Hauptbahnhof (Tram/Bus)",
            lat: 51.34396,
            lng: 12.38034,
          },
        ],
        {
          e0p6: ["3sy", "5oz"],
          "7pfz": ["2g", "33r", "4fk"],
        },
      ),
    );

    assert.deepEqual(
      merged.stops.map((stop) => stop.id),
      ["7pfz"],
    );
    assert.equal(merged.stops[0].name, "Leipzig, Hauptbahnhof (Tram/Bus)");
    assert.deepEqual([...merged.stopRouteIds["7pfz"]].sort(), ["2g", "33r", "3sy", "4fk", "5oz"]);
    assert.equal(merged.stopRouteIds.e0p6, undefined);
  });

  it("does not merge Querfurt-style numbered bays that sit on the same coordinates", () => {
    const merged = mergeColocatedDuplicateStops(
      bundleWith(
        [
          {
            id: "9j7v",
            name: "Querfurt, ZOB Bst. 1",
            lat: 51.382862,
            lng: 11.597427,
          },
          {
            id: "5kyx",
            name: "Querfurt, ZOB Bst. 2",
            lat: 51.382862,
            lng: 11.597427,
          },
          {
            id: "6i7x",
            name: "Querfurt, ZOB Bst. 3",
            lat: 51.382862,
            lng: 11.597427,
          },
        ],
        {
          "9j7v": ["q1"],
          "5kyx": ["q2"],
          "6i7x": ["q3"],
        },
      ),
    );

    assert.deepEqual(merged.stops.map((stop) => stop.id).sort(), ["5kyx", "6i7x", "9j7v"]);
    assert.deepEqual(merged.stopRouteIds["9j7v"], ["q1"]);
    assert.deepEqual(merged.stopRouteIds["5kyx"], ["q2"]);
    assert.deepEqual(merged.stopRouteIds["6i7x"], ["q3"]);
  });

  it("does not merge stops that have a parentStationId", () => {
    const merged = mergeColocatedDuplicateStops(
      bundleWith(
        [
          {
            id: "parent-a",
            name: "Hauptbahnhof (Tram/Bus), Leipzig",
            lat: 51.34396,
            lng: 12.38033,
            parentStationId: "station-1",
          },
          {
            id: "parent-b",
            name: "Leipzig, Hauptbahnhof (Tram/Bus)",
            lat: 51.34396,
            lng: 12.38034,
            parentStationId: "station-1",
          },
        ],
        {
          "parent-a": ["3sy"],
          "parent-b": ["2g", "33r"],
        },
      ),
    );

    assert.deepEqual(merged.stops.map((stop) => stop.id).sort(), ["parent-a", "parent-b"]);
    assert.deepEqual(merged.stopRouteIds["parent-a"], ["3sy"]);
    assert.deepEqual(merged.stopRouteIds["parent-b"], ["2g", "33r"]);
  });
});
