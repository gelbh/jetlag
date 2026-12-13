import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "../../../test/renderWithAppUi";
import { MeasuringRefineMapChip } from "./MeasuringRefineMapChip";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }));
});

describe("MeasuringRefineMapChip", () => {
  it.each([
    {
      name: "default measuring copy",
      props: { visible: true },
      title: "Refining measure",
      body: "Adding detail to the shaded area…",
    },
    {
      name: "catalog hydrate copy",
      props: {
        visible: true,
        title: "Loading places",
        body: "Adding remaining areas to the map…",
      },
      title: "Loading places",
      body: "Adding remaining areas to the map…",
    },
  ])("shows $name without Survey float chrome", ({ props, title, body }) => {
    renderWithAppUi(<MeasuringRefineMapChip {...props} />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(body)).toBeTruthy();
    const chip = screen.getByTestId("measuring-refine-chip");
    expect(chip).toBeInTheDocument();
    expect(chip.className).not.toMatch(/map-float-alert/);
  });

  it("hides when not refining", () => {
    const { container } = renderWithAppUi(<MeasuringRefineMapChip visible={false} />);
    expect(container.querySelector("[role='status']")).toBeNull();
  });
});
