import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IncidentDiagnostics, IncidentRecord } from "@/domain/incident/incidentTypes";
import { POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY } from "@/domain/incident/posthogAlertTriagePrompt";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import type { NeedsYouRow } from "../table/needsYouRows";
import { NeedsYouBulkBar, NeedsYouCopyTriageButton } from "./NeedsYouBulkBar";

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

describe("NeedsYouCopyTriageButton", () => {
  it("copies the triage prompt for visible open PostHog alerts", async () => {
    const copyFn = vi.fn().mockResolvedValue(true);
    const incident = posthogIncident("posthog-1");
    renderWithAppUi(<NeedsYouCopyTriageButton rows={[rowFor(incident)]} copyFn={copyFn} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy agent triage prompt" }));
    await waitFor(() => expect(copyFn).toHaveBeenCalled());
    expect(String(copyFn.mock.calls[0]?.[0])).toContain("posthog-1");
    expect(String(copyFn.mock.calls[0]?.[0])).toContain("boom");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Copy agent triage prompt" })).toHaveTextContent(
        "Copied",
      ),
    );
  });

  it("disables copy when there are no visible open PostHog alerts", () => {
    renderWithAppUi(<NeedsYouCopyTriageButton rows={[]} copyFn={async () => true} />);
    expect(screen.getByRole("button", { name: "Copy agent triage prompt" })).toBeDisabled();
  });
});

describe("NeedsYouBulkBar", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders nothing until a PostHog selection exists", () => {
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogIncident("posthog-1"))]}
        selectedKeys={new Set()}
        onSelectionChange={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Suppress…" })).toBeNull();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("counts only PostHog rows in the selection label", () => {
    const posthogA = posthogIncident("posthog-a");
    const player = playerIncident("player-1");
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA), rowFor(player)]}
        selectedKeys={new Set([`incident:${posthogA.id}`, `incident:${player.id}`])}
        onSelectionChange={() => {}}
      />,
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();
  });

  it("bulk suppress updates only PostHog incidents and keeps failed keys selected", async () => {
    const updateStatusFn = vi
      .fn()
      .mockResolvedValueOnce({ status: "dismissed" })
      .mockRejectedValueOnce(new Error("nope"));
    const posthogA = posthogIncident("posthog-a");
    const posthogB = posthogIncident("posthog-b");
    const player = playerIncident("player-1");
    const onSelectionChange = vi.fn();
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA), rowFor(posthogB), rowFor(player)]}
        selectedKeys={
          new Set([`incident:${posthogA.id}`, `incident:${posthogB.id}`, `incident:${player.id}`])
        }
        onSelectionChange={onSelectionChange}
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
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(["incident:posthog-b"]));
  });

  it("ignores closed PostHog rows in the actionable selection", () => {
    const closed = posthogIncident("posthog-closed");
    const closedRow = { ...rowFor(closed), open: false };
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[closedRow]}
        selectedKeys={new Set([closedRow.key])}
        onSelectionChange={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Suppress…" })).toBeNull();
  });

  it("hides bulk actions when selection has no PostHog incidents", () => {
    renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(playerIncident("player-1"))]}
        selectedKeys={new Set(["incident:player-1"])}
        onSelectionChange={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Suppress…" })).toBeNull();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("hides bulk actions for preload-only selection", () => {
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
        onSelectionChange={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Suppress…" })).toBeNull();
  });

  it("clears a pending confirm when the selection disappears", async () => {
    const posthogA = posthogIncident("posthog-a");
    const selected = new Set([`incident:${posthogA.id}`]);
    const { rerender } = renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA)]}
        selectedKeys={selected}
        onSelectionChange={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    expect(await screen.findByRole("button", { name: "Suppress" })).toBeInTheDocument();
    rerender(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA)]}
        selectedKeys={new Set()}
        onSelectionChange={() => {}}
      />,
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Suppress" })).toBeNull());
    rerender(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA)]}
        selectedKeys={selected}
        onSelectionChange={() => {}}
      />,
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Suppress" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    expect(await screen.findByRole("button", { name: "Suppress" })).toBeInTheDocument();
  });

  it("ignores selection updates from an unmounted bulk operation", async () => {
    let resolveUpdate: (value: { status: "dismissed" }) => void = () => {};
    const updateStatusFn = vi.fn(
      () =>
        new Promise<{ status: "dismissed" }>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    const onSelectionChange = vi.fn();
    const posthogA = posthogIncident("posthog-a");
    const { unmount } = renderWithAppUi(
      <NeedsYouBulkBar
        rows={[rowFor(posthogA)]}
        selectedKeys={new Set([`incident:${posthogA.id}`])}
        onSelectionChange={onSelectionChange}
        updateStatusFn={updateStatusFn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Suppress…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Suppress" }));
    await waitFor(() => expect(updateStatusFn).toHaveBeenCalled());
    unmount();
    resolveUpdate({ status: "dismissed" });
    await Promise.resolve();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("exposes the empty prompt constant for callers", () => {
    expect(POSTHOG_ALERT_TRIAGE_PROMPT_EMPTY).toMatch(/No open/);
  });
});
