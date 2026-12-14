import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { LogPanel } from "./LogPanel";

describe("LogPanel", () => {
  it("exposes Session log as an AdminRegion h2 heading", () => {
    renderWithAppUi(<LogPanel events={[]} annotations={[]} />);

    expect(screen.getByRole("heading", { level: 2, name: "Session log" })).toBeInTheDocument();
    expect(screen.getByText("No activity yet.")).toBeInTheDocument();
  });
});
