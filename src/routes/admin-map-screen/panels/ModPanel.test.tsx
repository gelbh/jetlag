import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { ModPanel } from "./ModPanel";

const listMock = vi.fn();
const opsMock = vi.fn();
const undoMock = vi.fn();
const historyMock = vi.fn();

vi.mock("@/services/admin/adminBoardOps", () => ({
  adminListBoardAnnotations: (...args: unknown[]) => listMock(...args),
  adminSessionBoardOps: (...args: unknown[]) => opsMock(...args),
  adminUndoSessionOp: (...args: unknown[]) => undoMock(...args),
}));

vi.mock("@/services/admin/adminSessionOps", () => ({
  adminListSessionOps: (...args: unknown[]) => historyMock(...args),
}));

vi.mock("@/services/admin/adminSessionNotices", () => ({
  adminPublishSessionNotice: vi.fn(),
}));

function renderMod(pendingBoardOp: Parameters<typeof ModPanel>[0]["pendingBoardOp"] = null) {
  const onBoardPreview = vi.fn();
  const onClearBoardPreview = vi.fn();
  const onModerationAction = vi.fn();
  const view = renderWithAppUi(
    <ModPanel
      sessionId="session-1"
      liveAnnotations={[]}
      hidingZones={[]}
      pendingBoardOp={pendingBoardOp}
      onBoardPreview={onBoardPreview}
      onClearBoardPreview={onClearBoardPreview}
      noticeDraft={null}
      onNoticeDraftChange={vi.fn()}
      moderationBusy={false}
      onModerationAction={onModerationAction}
    />,
  );
  return { ...view, onBoardPreview, onClearBoardPreview, onModerationAction };
}

describe("ModPanel", () => {
  beforeEach(() => {
    listMock.mockReset();
    opsMock.mockReset();
    undoMock.mockReset();
    historyMock.mockReset();
    historyMock.mockResolvedValue([]);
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
    ]);
    opsMock.mockResolvedValue({ ok: true, annotationId: "a1", status: "deleted" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps danger actions hidden until disclosed", async () => {
    renderMod();
    await screen.findByText("inside");
    expect(screen.queryByRole("button", { name: "Force end" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show danger zone" }));
    expect(screen.getByRole("button", { name: "Force end" })).toBeInTheDocument();
  });

  it("shows commit shelf only when board preview is pending", async () => {
    const { rerender, onClearBoardPreview } = renderMod(null);
    await screen.findByText("inside");
    expect(screen.queryByTestId("mod-commit-shelf")).not.toBeInTheDocument();

    rerender(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={{ action: "softDeleteAnnotation", annotationId: "a1" }}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={onClearBoardPreview}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
      />,
    );

    const shelf = screen.getByTestId("mod-commit-shelf");
    expect(shelf).toBeInTheDocument();
    fireEvent.click(within(shelf).getByRole("button", { name: "Cancel" }));
    expect(onClearBoardPreview).toHaveBeenCalled();
  });

  it("shows receipt after board Execute and clears on next preview", async () => {
    const { rerender, onClearBoardPreview } = renderMod({
      action: "softDeleteAnnotation",
      annotationId: "a1",
    });
    await screen.findByTestId("mod-commit-shelf");
    fireEvent.click(screen.getByTestId("admin-board-execute"));
    fireEvent.click(await screen.findByRole("button", { name: "Soft-delete" }));
    expect(await screen.findByTestId("mod-receipt")).toHaveTextContent("softDeleteAnnotation · a1");
    expect(onClearBoardPreview).toHaveBeenCalled();
    await waitFor(() => expect(historyMock).toHaveBeenCalledTimes(2));

    rerender(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={null}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={vi.fn()}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mod-receipt")).toBeInTheDocument();

    rerender(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={{ action: "restoreAnnotation", annotationId: "a1" }}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={vi.fn()}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mod-receipt")).not.toBeInTheDocument();
  });

  it("clears receipt after eight seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderMod({ action: "softDeleteAnnotation", annotationId: "a1" });
    await screen.findByTestId("mod-commit-shelf");
    fireEvent.click(screen.getByTestId("admin-board-execute"));
    fireEvent.click(await screen.findByRole("button", { name: "Soft-delete" }));
    expect(await screen.findByTestId("mod-receipt")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    await waitFor(() => expect(screen.queryByTestId("mod-receipt")).not.toBeInTheDocument());
  });

  it("restarts the receipt timer when the same summary pulses again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { rerender } = renderWithAppUi(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={null}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={vi.fn()}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
        moderationReceipt={{ text: "moderate · resetBoard", key: 1 }}
      />,
    );
    expect(await screen.findByTestId("mod-receipt")).toHaveTextContent("moderate · resetBoard");
    rerender(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={null}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={vi.fn()}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
        moderationReceipt={null}
      />,
    );
    expect(screen.getByTestId("mod-receipt")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    rerender(
      <ModPanel
        sessionId="session-1"
        liveAnnotations={[]}
        hidingZones={[]}
        pendingBoardOp={null}
        onBoardPreview={vi.fn()}
        onClearBoardPreview={vi.fn()}
        noticeDraft={null}
        onNoticeDraftChange={vi.fn()}
        moderationBusy={false}
        onModerationAction={vi.fn()}
        moderationReceipt={{ text: "moderate · resetBoard", key: 2 }}
      />,
    );
    expect(screen.getByTestId("mod-receipt")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByTestId("mod-receipt")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await waitFor(() => expect(screen.queryByTestId("mod-receipt")).not.toBeInTheDocument());
  });

  it("shows only the history shelf for a pending undo and refreshes both lists after it", async () => {
    undoMock.mockResolvedValue({ ok: true, opId: "op-1", annotationIds: ["a1"] });
    const { onClearBoardPreview } = renderMod({
      action: "undoSessionOp",
      opId: "op-1",
      annotationIds: ["a1"],
      before: [{ id: "a1", status: "active", thermometerAnswer: null, hotterTowards: null }],
    });
    await screen.findByText("inside");
    const shelves = screen.getAllByTestId("mod-commit-shelf");
    expect(shelves).toHaveLength(1);
    expect(screen.getByTestId("admin-ops-history")).toContainElement(shelves[0]);
    fireEvent.click(screen.getByTestId("admin-board-execute"));
    fireEvent.click(await screen.findByRole("button", { name: "Undo action" }));
    expect(await screen.findByTestId("mod-receipt")).toHaveTextContent("Undid board action");
    expect(onClearBoardPreview).toHaveBeenCalled();
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(historyMock).toHaveBeenCalledTimes(2));
  });
});
