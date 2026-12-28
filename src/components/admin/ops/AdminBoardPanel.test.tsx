import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminBoardPanel } from "./AdminBoardPanel";

const listMock = vi.fn();
const opsMock = vi.fn();
const bulkMock = vi.fn();

vi.mock("@/services/admin/adminBoardOps", () => ({
  adminListBoardAnnotations: (...args: unknown[]) => listMock(...args),
  adminSessionBoardOps: (...args: unknown[]) => opsMock(...args),
  adminBulkSessionBoardOps: (...args: unknown[]) => bulkMock(...args),
}));

function summary(id: string, status: "active" | "deleted", type = "radar", answerSummary = id) {
  return {
    id,
    type,
    status,
    createdAt: null,
    answerSummary,
    hotterTowards: null,
    radiusMeters: type === "radar" ? 500 : null,
  };
}

describe("AdminBoardPanel", () => {
  beforeEach(() => {
    listMock.mockReset();
    opsMock.mockReset();
    bulkMock.mockReset();
    bulkMock.mockResolvedValue({ ok: true, annotationIds: [], status: "deleted" });
    listMock.mockResolvedValue([
      {
        id: "a1",
        type: "radar",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        answerSummary: "inside",
        hotterTowards: null,
        radiusMeters: 500,
      },
    ]);
  });

  it("disables Execute until Preview and Cancel clears preview", async () => {
    const onPreview = vi.fn();
    const onClearPreview = vi.fn();

    const { rerender } = renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[]}
        confirmedHide={null}
        pendingOp={null}
        onPreview={onPreview}
        onClearPreview={onClearPreview}
      />,
    );

    expect(screen.queryByTestId("admin-board-execute")).not.toBeInTheDocument();

    await screen.findByText("inside");
    fireEvent.click(screen.getByRole("button", { name: "Preview delete" }));
    expect(onPreview).toHaveBeenCalledWith({
      action: "softDeleteAnnotation",
      annotationId: "a1",
    });

    rerender(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[]}
        confirmedHide={null}
        pendingOp={{ action: "softDeleteAnnotation", annotationId: "a1" }}
        onPreview={onPreview}
        onClearPreview={onClearPreview}
      />,
    );

    expect(screen.getByTestId("admin-board-execute")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClearPreview).toHaveBeenCalled();
  });

  it("filters Active rows and hides deleted", async () => {
    listMock.mockResolvedValue([
      {
        id: "a1",
        type: "radar",
        status: "active",
        createdAt: null,
        answerSummary: "inside",
        hotterTowards: null,
        radiusMeters: 500,
      },
      {
        id: "a2",
        type: "radar",
        status: "deleted",
        createdAt: null,
        answerSummary: "outside",
        hotterTowards: null,
        radiusMeters: 500,
      },
    ]);
    renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[]}
        confirmedHide={null}
        pendingOp={null}
        onPreview={vi.fn()}
        onClearPreview={vi.fn()}
      />,
    );
    await screen.findByText("inside");
    expect(screen.getByText("outside")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Active"));
    expect(screen.getByText("inside")).toBeInTheDocument();
    expect(screen.queryByText("outside")).not.toBeInTheDocument();
  });

  it("disables recompute preview without confirmed hide", async () => {
    listMock.mockResolvedValue([
      {
        id: "t1",
        type: "thermometer",
        status: "active",
        createdAt: null,
        answerSummary: "hotter",
        hotterTowards: "b",
        radiusMeters: null,
      },
    ]);

    renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[
          {
            id: "t1",
            sessionId: "session-1",
            type: "thermometer",
            status: "active",
            geometry: {
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: [
                  [0, 0],
                  [1, 1],
                ],
              },
            },
            metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
          },
        ]}
        confirmedHide={null}
        pendingOp={null}
        onPreview={vi.fn()}
        onClearPreview={vi.fn()}
      />,
    );

    const button = await screen.findByRole("button", { name: "Preview recompute" });
    expect(button).toBeDisabled();
  });

  it("disables bulk delete when the selection mixes active and deleted", async () => {
    listMock.mockResolvedValue([
      summary("a1", "active", "radar", "inside"),
      summary("a2", "deleted", "radar", "outside"),
    ]);
    renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[]}
        confirmedHide={null}
        pendingOp={null}
        onPreview={vi.fn()}
        onClearPreview={vi.fn()}
      />,
    );
    await screen.findByText("inside");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select a2" }));
    expect(screen.getByRole("button", { name: "Preview delete 2" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Preview restore 2" })).toBeDisabled();
  });

  it("does not offer bulk recompute when rows are selected", async () => {
    listMock.mockResolvedValue([
      summary("t1", "active", "thermometer", "hotter"),
      summary("t2", "active", "thermometer", "colder"),
    ]);
    const onPreview = vi.fn();
    renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        liveAnnotations={[]}
        confirmedHide={{ lat: 53.34, lng: -6.27 }}
        pendingOp={null}
        onPreview={onPreview}
        onClearPreview={vi.fn()}
      />,
    );
    await screen.findByText("hotter");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select t1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select t2" }));
    const bar = screen.getByTestId("admin-board-bulk-bar");
    expect(within(bar).queryByRole("button", { name: /recompute/i })).not.toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Preview delete 2" }));
    expect(onPreview).toHaveBeenCalledWith({
      action: "softDeleteAnnotations",
      annotationIds: ["t1", "t2"],
    });
  });

  it("names the session code and count in the bulk execute confirm", async () => {
    bulkMock.mockResolvedValue({
      ok: true,
      annotationIds: ["a1", "a2", "a3"],
      status: "deleted",
    });
    const onClearPreview = vi.fn();
    renderWithAppUi(
      <AdminBoardPanel
        sessionId="session-1"
        sessionCode="ABCD"
        liveAnnotations={[]}
        confirmedHide={null}
        pendingOp={{ action: "softDeleteAnnotations", annotationIds: ["a1", "a2", "a3"] }}
        onPreview={vi.fn()}
        onClearPreview={onClearPreview}
      />,
    );

    fireEvent.click(await screen.findByTestId("admin-board-execute"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("ABCD");
    expect(dialog).toHaveTextContent("3");

    fireEvent.click(within(dialog).getByRole("button", { name: "Soft-delete" }));
    await waitFor(() => {
      expect(bulkMock).toHaveBeenCalledWith("session-1", "softDeleteAnnotations", [
        "a1",
        "a2",
        "a3",
      ]);
    });
    expect(opsMock).not.toHaveBeenCalled();
  });
});
