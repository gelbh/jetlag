import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { SyncPanel } from "./SyncPanel";

describe("SyncPanel", () => {
  it("exposes Sync as an AdminRegion h2 heading and keeps status rows", () => {
    renderWithAppUi(
      <SyncPanel status="synced" queuedWrites={2} lastSyncError={null} remoteUpdateNotice={null} />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Sync" })).toBeInTheDocument();
    expect(screen.getByText("synced")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("shows an offline status banner with queued write count", () => {
    renderWithAppUi(
      <SyncPanel
        status="offline"
        queuedWrites={3}
        lastSyncError={null}
        remoteUpdateNotice={null}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Offline · 3 queued");
    expect(screen.getByText("3")).toBeInTheDocument();
  });
});
