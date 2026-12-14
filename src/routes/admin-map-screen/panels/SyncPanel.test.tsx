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
});
