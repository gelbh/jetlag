import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UndoBoardOpPreview } from "@/domain/admin/applyBoardOpPreview";
import type { AnnotationRecord } from "@/domain/map/annotations";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminOpsHistory } from "./AdminOpsHistory";

function renderHistory(overrides: Partial<ComponentProps<typeof AdminOpsHistory>> = {}) {
  const ui = (next: Partial<ComponentProps<typeof AdminOpsHistory>> = {}) => (
    <AdminOpsHistory
      sessionId="session-1"
      liveAnnotations={[]}
      pendingUndo={null}
      onPreview={vi.fn()}
      onClearPreview={vi.fn()}
      onUndone={vi.fn()}
      {...overrides}
      {...next}
    />
  );
  const view = renderWithAppUi(ui());
  const rerenderView = view.rerender;
  return {
    rerender: (next: Partial<ComponentProps<typeof AdminOpsHistory>> = {}) => {
      rerenderView(ui(next));
    },
  };
}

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
    renderHistory();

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

    renderHistory();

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

    const view = renderHistory();
    expect(await screen.findByText("Old session notice")).toBeInTheDocument();

    view.rerender({ sessionId: "session-2" });

    await waitFor(() => {
      expect(screen.queryByText("Old session notice")).not.toBeInTheDocument();
    });
    expect(listMock).toHaveBeenCalledWith("session-2");
  });

  it("stages an undo preview without writing", async () => {
    listMock.mockResolvedValue([boardOp]);
    const onPreview = vi.fn();
    renderHistory({ liveAnnotations: [live], onPreview });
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
    renderHistory({ liveAnnotations: [live] });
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
    renderHistory({ liveAnnotations: [live] });
    expect(await screen.findByText("Undone")).toBeInTheDocument();
    expect(screen.getByText("Undid")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("shows the server error when Execute is rejected", async () => {
    listMock.mockResolvedValue([boardOp]);
    undoMock.mockRejectedValueOnce(new Error("The board was reset after this action."));
    const onUndone = vi.fn();
    renderHistory({
      liveAnnotations: [live],
      pendingUndo,
      onUndone,
    });
    fireEvent.click(await screen.findByTestId("admin-board-execute"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Undo action" }),
    );
    expect(await screen.findByText("The board was reset after this action.")).toBeInTheDocument();
    expect(onUndone).not.toHaveBeenCalled();
  });

  it("renders the undo shelf inside the selected history row", async () => {
    const live2 = { ...live, id: "a2" };
    listMock.mockResolvedValue([
      boardOp,
      {
        ...boardOp,
        id: "op-2",
        annotationIds: ["a2"],
        before: [{ ...before[0], id: "a2" }],
        after: [{ ...before[0], id: "a2", status: "deleted" }],
      },
    ]);
    renderHistory({
      liveAnnotations: [live, live2],
      pendingUndo,
    });

    expect(await screen.findByText("a1")).toBeInTheDocument();
    expect(screen.getByText("a2")).toBeInTheDocument();
    const shelves = screen.getAllByTestId("mod-commit-shelf");
    expect(shelves).toHaveLength(1);

    const selectedRow = historyRowFor("a1");
    const otherRow = historyRowFor("a2");
    expect(selectedRow).toContainElement(shelves[0]);
    expect(otherRow).not.toContainElement(shelves[0]);
  });

  it("clears a pending undo preview when refresh lists a stale receipt", async () => {
    listMock.mockResolvedValue([boardOp]);
    const onClearPreview = vi.fn();

    function Harness() {
      const [pending, setPending] = useState<UndoBoardOpPreview | null>(null);
      return (
        <AdminOpsHistory
          sessionId="session-1"
          liveAnnotations={[live]}
          pendingUndo={pending}
          onPreview={setPending}
          onClearPreview={() => {
            onClearPreview();
            setPending(null);
          }}
          onUndone={vi.fn()}
        />
      );
    }

    renderWithAppUi(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByTestId("mod-commit-shelf")).toBeInTheDocument();
    expect(onClearPreview).not.toHaveBeenCalled();

    listMock.mockResolvedValue([
      {
        ...boardOp,
        undoState: "stale",
        undoBlockedReason: "Annotation a1 changed after this action.",
      },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh interventions" }));

    await waitFor(() => {
      expect(onClearPreview).toHaveBeenCalled();
    });
    expect(screen.queryByTestId("mod-commit-shelf")).not.toBeInTheDocument();
  });

  it("keeps undo confirmation closed after a stale preview auto-clears", async () => {
    const live2 = { ...live, id: "a2" };
    const boardOp2 = {
      ...boardOp,
      id: "op-2",
      annotationIds: ["a2"],
      before: [{ ...before[0], id: "a2" }],
      after: [{ ...before[0], id: "a2", status: "deleted" }],
    };
    listMock.mockResolvedValue([boardOp, boardOp2]);

    function Harness() {
      const [pending, setPending] = useState<UndoBoardOpPreview | null>(null);
      return (
        <AdminOpsHistory
          sessionId="session-1"
          liveAnnotations={[live, live2]}
          pendingUndo={pending}
          onPreview={setPending}
          onClearPreview={() => setPending(null)}
          onUndone={vi.fn()}
        />
      );
    }

    renderWithAppUi(<Harness />);
    expect(await screen.findByText("a1")).toBeInTheDocument();
    fireEvent.click(within(historyRowFor("a1")).getByRole("button", { name: "Undo" }));
    fireEvent.click(await screen.findByTestId("admin-board-execute"));
    expect(
      await screen.findByRole("dialog", { name: "Undo this board action?" }),
    ).toBeInTheDocument();

    listMock.mockResolvedValue([
      {
        ...boardOp,
        undoState: "stale",
        undoBlockedReason: "Annotation a1 changed after this action.",
      },
      boardOp2,
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh interventions" }));

    await waitFor(() => {
      expect(screen.queryByTestId("mod-commit-shelf")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    fireEvent.click(within(historyRowFor("a2")).getByRole("button", { name: "Undo" }));
    expect(await screen.findByTestId("mod-commit-shelf")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("admin-board-execute"));
    expect(
      await screen.findByRole("dialog", { name: "Undo this board action?" }),
    ).toBeInTheDocument();
  });
});

function historyRowFor(target: string): HTMLElement {
  let node: HTMLElement | null = screen.getByText(target);
  while (node) {
    if (node.parentElement?.style.overflow === "hidden") return node;
    node = node.parentElement;
  }
  throw new Error(`history row not found for ${target}`);
}
