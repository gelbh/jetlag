import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createTestSession } from "@/test/fixtures/sessions";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { OverviewPanel } from "./OverviewPanel";

describe("OverviewPanel", () => {
  it("exposes Live stats and Diagnostics as AdminRegion h2 headings", () => {
    renderWithAppUi(
      <OverviewPanel
        session={createTestSession({ id: "sess-1", code: "ABCD" })}
        syncStatusLabel="Synced"
        annotationCount={7}
        seekerCount={2}
        hiderCount={1}
        questionCount={0}
        messageCount={3}
        timerState={{ accumulatedMs: 0, runningSince: null }}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Live stats" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Diagnostics" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Annotations" })).toHaveTextContent("7");
    expect(screen.getByText("ABCD")).toBeInTheDocument();
  });
});
