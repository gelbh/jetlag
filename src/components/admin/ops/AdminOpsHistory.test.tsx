import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminOpsHistory } from "./AdminOpsHistory";

const listMock = vi.fn();

vi.mock("@/services/admin/adminSessionOps", () => ({
  adminListSessionOps: (...args: unknown[]) => listMock(...args),
}));

describe("AdminOpsHistory", () => {
  beforeEach(() => {
    listMock.mockReset();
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
});
