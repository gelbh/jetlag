import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { MapPanel } from "./MapPanel";

const LAYER_VISIBILITY = {
  radar: true,
  thermometer: true,
  measuring: true,
  matching: true,
  zone: true,
  pin: true,
  draw: true,
  tentacle: true,
  transit: true,
} as const;

describe("MapPanel", () => {
  it("exposes Viewport Display Layers h2 headings and keeps control handlers", () => {
    const onLayerVisibilityChange = vi.fn();
    const onMapStyleChange = vi.fn();
    const onLowPowerModeChange = vi.fn();

    renderWithAppUi(
      <MapPanel
        mapViewport={null}
        layerVisibility={{ ...LAYER_VISIBILITY }}
        effectiveBasemapStyle="standard"
        lowPowerMode={false}
        onLayerVisibilityChange={onLayerVisibilityChange}
        onMapStyleChange={onMapStyleChange}
        onLowPowerModeChange={onLowPowerModeChange}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Viewport" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Display" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Layers" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Satellite" }));
    expect(onMapStyleChange).toHaveBeenCalledWith("satellite");

    fireEvent.click(screen.getByRole("switch", { name: "Low power mode" }));
    expect(onLowPowerModeChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("switch", { name: "Radar" }));
    expect(onLayerVisibilityChange).toHaveBeenCalledWith("radar", false);
  });
});
