import { expose } from "comlink";
import {
  buildMultiPlaceNearRegionFromDisks,
  type MeasuringDiskUnionInput,
} from "./measuringDiskUnionCore";

function unionDisksNearRegion(input: MeasuringDiskUnionInput) {
  return buildMultiPlaceNearRegionFromDisks(
    input.places,
    input.distanceMeters,
    input.gameArea,
    true,
  );
}

expose({
  unionDisksNearRegion,
});
