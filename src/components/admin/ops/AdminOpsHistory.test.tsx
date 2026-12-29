import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnnotationRecord } from "@/domain/map/annotations";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminOpsHistory } from "./AdminOpsHistory";

const listMock = vi.fn();
const undoMock = vi.fn();

vi.mock("@/services/admin/adminSessionOps", () => ({
  adminListSessionOps: (...args: unknown[]) => listMock(...args),
}));

vi.mock("@/services/admin/adminBoardOps", () => ({
  adminUndoSessionOp: (...args: unknown[]) => undoMock(...args),
}));

const live = {
  id: "a1",
  sessionId: "session-1",
  type: "pin",
  status: "deleted",
  geometry: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 0] } },
  metadata: { createdAt: "2026-12-14T15:00:00.000Z" },
} as AnnotationRecord;

const before = [
  { id: "a1", status: "active" as const, thermometerAnswer: null, hotterTowards: null },
];
const boardOp = {
  id: "op-1",
  kind: "board",
  action: "softDeleteAnnotation",
  at: "2026-12-14T15:04:00.000Z",
  byUid: "admin",
  annotationIds: ["a1"],
  before,
  after: [{ ...before[0], status: "deleted" }],
  undoState: "available",
};
const pendingUndo = {
  action: "undoSessionOp" as const,
  opId: "op-1",
  annotationIds: ["a1"],
  before,
};

describe("AdminOpsHistory", () => {
  beforeEach(() => {
    listMock.mockReset();
    undoMock.mockReset();
    listMock.mockResolvedValue([]);
  });

  it("shows an empty state when no interventions are logged", async () => {
    renderWithAppUi(<AdminOpsHistory sessionId="session-1" />);

    expect(await screen.findByText("No interventions logged yet.")).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledWith("session-1");
  });

  it("lists time, action, target, and a short actor id without undo", async () => {
    listMock.mockResolvedValue([
      {
        id: "op-1",
        kind: "notice",
        action: "publish",
        at: "2026-12-14T15:04:00.000Z",
        byUid: "abcdefghijklmnop",
        summary: "Pause play",
      },
    ]);

    renderWithAppUi(<AdminOpsHistory sessionId="session-1" />);

    expect(await screen.findByText("Published notice")).toBeInTheDocument();
    expect(screen.getByText("Pause play")).toBeInTheDocument();
    expect(screen.getByText("abcdefgh")).toBeInTheDocument();
    expect(screen.getByRole("time")).toHaveAttribute("datetime", "2026-12-14T15:04:00.000Z");
    expect(screen.queryByRole("button", { name: /undo/i })).not.toBeInTheDocument();
  });

  it("clears prior session rows when sessionId changes", async () => {
    listMock.mockImplementation((sessionId: string) => {
      if (sessionId === "session-1") {
        return Promise.resolve([
          {
            id: "op-old",
            kind: "notice",
            action: "publish",
            at: "2026-12-14T15:04:00.000Z",
            byUid: "abcdefghijklmnop",
            summary: "Old session notice",
          },
        ]);
      }
      return new Promise(() => {});
    });

    const view = renderWithAppUi(<AdminOpsHistory sessionId="session-1" />);
    expect(await screen.findByText("Old session notice")).toBeInTheDocument();

    view.rerender(<AdminOpsHistory sessionId="session-2" />);

    await waitFor(() => {
      expect(screen.queryByText("Old session notice")).not.toBeInTheDocument();
    });
    expect(listMock).toHaveBeenCalledWith("session-2");
  });

  it("stages an undo preview without writing", async () => {
    listMock.mockResolvedValue([boardOp]);
    const onPreview = vi.fn();
    renderWithAppUi(
      <AdminOpsHistory sessionId="session-1" liveAnnotations={[live]} onPreview={onPreview} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(onPreview).toHaveBeenCalledWith(pendingUndo);
    expect(undoMock).not.toHaveBeenCalled();
  });

  it("disables Undo with a reason when stale or not on the map", async () => {
    listMock.mockResolvedValue([
      {
        ...boardOp,
        undoState: "stale",
        undoBlockedReason: "Annotation a1 changed after this action.",
      },
      { ...boardOp, id: "op-2", annotationIds: ["zz"], before: [{ ...before[0], id: "zz" }] },
    ]);
    renderWithAppUi(
      <AdminOpsHistory sessionId="session-1" liveAnnotations={[live]} onPreview={vi.fn()} />,
    );
    expect(await screen.findByText("Annotation a1 changed after this action.")).toBeInTheDocument();
    expect(screen.getByText("Not loaded on the map.")).toBeInTheDocument();
    for (const button of screen.getAllByRole("button", { name: "Undo" })) {
      expect(button).toBeDisabled();
    }
  });

  it("labels undone and undo rows without an Undo button", async () => {
    listMock.mockResolvedValue([
      { ...boardOp, undoState: "undone" },
      { ...boardOp, id: "op-2", action: "undo", undoOfOpId: "op-1", undoState: "none" },
    ]);
    renderWithAppUi(
      <AdminOpsHistory sessionId="session-1" liveAnnotations={[live]} onPreview={vi.fn()} />,
    );
    expect(await screen.findByText("Undone")).toBeInTheDocument();
    expect(screen.getByText("Undid")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("shows the server error when Execute is rejected", async () => {
    listMock.mockResolvedValue([boardOp]);
    undoMock.mockRejectedValueOnce(new Error("The board was reset after this action."));
    const onUndone = vi.fn();
    renderWithAppUi(
      <AdminOpsHistory
        sessionId="session-1"
        liveAnnotations={[live]}
        pendingUndo={pendingUndo}
        onPreview={vi.fn()}
        onClearPreview={vi.fn()}
        onUndone={onUndone}
      />,
    );
    fireEvent.click(await screen.findByTestId("admin-board-execute"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Undo action" }),
    );
    expect(await screen.findByText("The board was reset after this action.")).toBeInTheDocument();
    expect(onUndone).not.toHaveBeenCalled();
  });
});
