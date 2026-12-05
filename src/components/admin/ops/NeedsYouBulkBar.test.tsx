import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { IncidentDiagnostics, IncidentRecord } from "@/domain/incident/incidentTypes";
import { POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY } from "@/domain/incident/posthogAlertTriagePrompt";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import type { NeedsYouRow } from "../table/needsYouRows";
import { NeedsYouBulkBar } from "./NeedsYouBulkBar";

function diagnostics(): IncidentDiagnostics {
  return {
    appVersion: "unknown",
    route: "posthog",
    sessionId: null,
    sessionCode: null,
    playerRole: null,
    uid: null,
    userAgent: "",
    platform: "web",
    online: true,
    visibilityState: "n/a",
    lastClientErrors: [],
    recentOps: [],
    reportedAt: "2026-12-01T00:00:00.000Z",
  };
}

function posthogIncident(id: string): IncidentRecord {
  return {
    id,
    status: "open",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    sessionId: null,
    sessionCode: null,
    reporterUid: null,
    reporterRole: null,
    playerNote: "PostHog alert: TypeError",
    diagnostics: diagnostics(),
    adminPrompt: "## Incident report",
    posthogIssue: { id: `issue-${id}`, name: "TypeError", url: null, description: "boom" },
  };
}

function playerIncident(id: string): IncidentRecord {
  return {
    ...posthogIncident(id),
    posthogIssue: undefined,
    playerNote: "Map froze",
  };
}

function rowFor(incident: IncidentRecord, kind: NeedsYouRow["kind"] = "incident"): NeedsYouRow {
  return {
    key: `${kind}:${incident.id}`,
    kind,
    code: null,
    summary: incident.playerNote ?? "note",
    status: { tone: "mispunch", label: "New" },
    open: true,
    reporterRole: null,
    updatedAt: incident.updatedAt,
    createdAt: incident.createdAt,
    agent: null,
    appVersion: null,
    platform: null,
    incident: kind === "incident" ? incident : undefined,
  };
}

describe("NeedsYouBulkBar", () => {
  it("copies the triage prompt for open PostHog alerts", async () => {
    const copyFn = vi.fn().mockResolvedValue(true);
    const incident = posthogIncident("posthog-1");
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(incident)]}
        selectedKeys={new Set()}
        incidents={[incident]}
        onSelectionClear={() => {}}
        copyFn={copyFn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy agent triage prompt" }));
    await waitFor(() => expect(copyFn).toHaveBeenCalled());
    expect(String(copyFn.mock.calls[0]?.[0])).toContain("posthog-1");
    expect(String(copyFn.mock.calls[0]?.[0])).toContain("boom");
  });

  it("disables copy when there are no open PostHog alerts", () => {
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[]}
        selectedKeys={new Set()}
        incidents={[]}
        onSelectionClear={() => {}}
        copyFn={async () => true}
      />,
    );
    expect(screen.getByRole("button", { name: "Copy agent triage prompt" })).toBeDisabled();
  });

  it("bulk suppress updates only PostHog incidents and continues after a failure", async () => {
    const updateStatusFn = vi
      .fn()
      .mockResolvedValueOnce({ status: "dismissed" })
      .mockRejectedValueOnce(new Error("nope"));
    const posthogA = posthogIncident("posthog-a");
    const posthogB = posthogIncident("posthog-b");
    const player = playerIncident("player-1");
    const clear = vi.fn();
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA), rowFor(posthogB), rowFor(player)]}
        selectedKeys={
          new Set([`incident:${posthogA.id}`, `incident:${posthogB.id}`, `incident:${player.id}`])
        }
        incidents={[posthogA, posthogB, player]}
        onSelectionClear={clear}
        updateStatusFn={updateStatusFn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    const confirm = await screen.findByRole("button", { name: "Suppress" });
    fireEvent.click(confirm);
    await waitFor(() => expect(updateStatusFn).toHaveBeenCalledTimes(2));
    expect(updateStatusFn).toHaveBeenCalledWith("posthog-a", "dismissed");
    expect(updateStatusFn).toHaveBeenCalledWith("posthog-b", "dismissed");
    expect(updateStatusFn).not.toHaveBeenCalledWith("player-1", expect.anything());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("1 updated, 1 failed"));
    expect(clear).toHaveBeenCalled();
  });

  it("toasts when selection has no PostHog incidents", () => {
    const updateStatusFn = vi.fn();
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(playerIncident("player-1"))]}
        selectedKeys={new Set(["incident:player-1"])}
        incidents={[playerIncident("player-1")]}
        onSelectionClear={() => {}}
        updateStatusFn={updateStatusFn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    expect(updateStatusFn).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one PostHog alert");
  });

  it("skips preload rows in bulk", () => {
    const updateStatusFn = vi.fn();
    const incident = posthogIncident("posthog-1");
    const preloadRow: NeedsYouRow = {
      key: "preload:req-1",
      kind: "preload",
      code: null,
      summary: "Sydney",
      status: { tone: "mispunch", label: "Open" },
      open: true,
      reporterRole: null,
      updatedAt: incident.updatedAt,
      createdAt: incident.createdAt,
      agent: null,
      appVersion: null,
      platform: null,
    };
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[preloadRow]}
        selectedKeys={new Set(["preload:req-1"])}
        incidents={[incident]}
        onSelectionClear={() => {}}
        updateStatusFn={updateStatusFn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    expect(updateStatusFn).not.toHaveBeenCalled();
  });

  it("exposes the empty prompt constant for callers", () => {
    expect(POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY).toMatch(/No open/);
  });
});
