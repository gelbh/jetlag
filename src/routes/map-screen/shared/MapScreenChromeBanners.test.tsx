import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "../../../test/renderWithAppUi";
import { MapScreenChromeBanners } from "./MapScreenChromeBanners";
import { selectMapRefineChip } from "./selectMapRefineChip";

vi.mock("../../../components/session/banners/FirestorePersistenceBanner", () => ({
  FirestorePersistenceBanner: () => <div>persistence-banner</div>,
}));

vi.mock("../../../components/incident/HotfixGraceChip", () => ({
  HotfixGraceChip: () => <div>hotspot-chip</div>,
}));

describe("MapScreenChromeBanners", () => {
  it("renders the shared status-stack chips", () => {
    renderWithAppUi(<MapScreenChromeBanners />);
    expect(screen.getByText("persistence-banner")).toBeInTheDocument();
    expect(screen.getByText("hotspot-chip")).toBeInTheDocument();
    expect(screen.queryByText("Refining measure")).not.toBeInTheDocument();
  });

  it("shows measuring refine copy when LOD is refining", () => {
    renderWithAppUi(
      <MapScreenChromeBanners
        refineChip={{
          visible: true,
          title: "Refining measure",
          body: "Adding detail to the shaded area…",
        }}
      />,
    );
    expect(screen.getByText("Refining measure")).toBeInTheDocument();
    expect(screen.getByText("Adding detail to the shaded area…")).toBeInTheDocument();
  });
});

describe("selectMapRefineChip", () => {
  it("prefers catalog hydrate copy over shade refine", () => {
    const chip = selectMapRefineChip({
      catalogHydrating: true,
      measuringActiveAndRefining: true,
      shadeRefining: true,
    });
    expect(chip.visible).toBe(true);
    expect(chip.title).toBe("Loading places");
  });

  it("uses refining-shade copy for tentacle LOD", () => {
    const chip = selectMapRefineChip({
      catalogHydrating: false,
      measuringActiveAndRefining: false,
      shadeRefining: true,
    });
    expect(chip.visible).toBe(true);
    expect(chip.title).toBe("Refining shade");
  });
});
