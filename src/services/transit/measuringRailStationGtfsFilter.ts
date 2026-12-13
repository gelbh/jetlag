import {
  TRANSIT_ROUTE_MODES,
  type TransitRouteMode,
  type TransitStationFilter,
} from "@/domain/map/transit";

const RAILISH_MODE_SET = new Set<TransitRouteMode>(["rail", "metro", "tram", "funicular"]);

const MEASURING_RAIL_STATION_MODES: readonly TransitRouteMode[] = TRANSIT_ROUTE_MODES.filter(
  (mode) => RAILISH_MODE_SET.has(mode),
);

export function measuringRailStationGtfsFilter(
  sessionFilter: TransitStationFilter,
): TransitStationFilter {
  if (sessionFilter === "all") {
    return [...MEASURING_RAIL_STATION_MODES];
  }
  const intersected = MEASURING_RAIL_STATION_MODES.filter((mode) => sessionFilter.includes(mode));
  if (intersected.length === 0) {
    return [...MEASURING_RAIL_STATION_MODES];
  }
  return intersected;
}
