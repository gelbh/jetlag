import { describe, expect, it, vi } from "vitest";
import { LOCAL_THERMOMETER_WALK_ID } from "@/domain/questions";
import { completeThermometerWalkStep } from "./completeThermometerWalk";

describe("completeThermometerWalkStep", () => {
  it("clears shared mapError when a local walk completes", async () => {
    const patchConfig = vi.fn();
    const setMapError = vi.fn();

    await completeThermometerWalkStep({
      endPoint: [53.36, -6.25],
      thermoA: [53.35, -6.26],
      walkingQuestionId: LOCAL_THERMOMETER_WALK_ID,
      distanceMeters: 1609,
      distanceUnit: "imperial",
      cardDraw: 2,
      cardKeep: 1,
      patchConfig,
      setMapError,
      onRemoteSuccess: vi.fn(),
    });

    expect(patchConfig).toHaveBeenCalledWith({
      thermoB: [53.36, -6.25],
      localWalkingQuestionId: null,
      panelError: null,
    });
    expect(setMapError).toHaveBeenCalledWith(null);
  });
});
