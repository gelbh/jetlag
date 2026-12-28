import { describe, expect, it } from "vitest";
import type { MapScreenController } from "../useMapScreenController";
import {
  getMapScreenRoleConfig,
  MAP_SCREEN_ROLE_CONFIGS,
  type MapScreenControllerCoreKey,
} from "./mapScreenRoleConfig";

describe("mapScreenRoleConfig", () => {
  it("types every core key as a MapScreenController property", () => {
    type CoreOnController = {
      [K in MapScreenControllerCoreKey]: MapScreenController[K];
    };
    const probe: CoreOnController | null = null;
    expect(probe).toBeNull();
  });

  it("maps each role to a distinct auth/notification profile", () => {
    expect(getMapScreenRoleConfig("seeker")).toMatchObject({
      authMode: "seeker-remote",
      notificationRole: "seeker",
      showQuestionTools: true,
    });
    expect(getMapScreenRoleConfig("hider")).toMatchObject({
      authMode: "hider-anonymous",
      notificationRole: "hider",
      showQuestionTools: false,
    });
    expect(getMapScreenRoleConfig("observer")).toMatchObject({
      authMode: "hider-anonymous",
      notificationRole: "observer",
    });
    expect(getMapScreenRoleConfig("admin")).toMatchObject({
      authMode: "admin-permanent",
      notificationRole: "admin",
      exitPath: "/admin",
    });
    expect(Object.keys(MAP_SCREEN_ROLE_CONFIGS).sort()).toEqual([
      "admin",
      "hider",
      "observer",
      "seeker",
    ]);
  });
});
