import { Button } from "@mantine/core";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { type ModerationAction, useModerationConfirm } from "./useModerationConfirm";

function Harness({
  run,
  sessionCode = "ABCD",
}: {
  run: (action: ModerationAction) => Promise<void>;
  sessionCode?: string | null;
}) {
  const { request, confirm } = useModerationConfirm({ sessionCode, run });
  return (
    <>
      <Button onClick={() => request("end")}>Force end</Button>
      <Button onClick={() => request("resetBoard")}>Reset board</Button>
      <Button onClick={() => request("cleanupCode")}>Cleanup code</Button>
      {confirm}
    </>
  );
}

describe("useModerationConfirm", () => {
  it.each([
    ["Force end", "Start end game", "end"],
    ["Reset board", "Reset board for ABCD", "resetBoard"],
  ] as const)("%s runs only after confirm", async (open, confirmLabel, action) => {
    const run = vi.fn().mockResolvedValue(undefined);
    renderWithAppUi(<Harness run={run} />);
    fireEvent.click(screen.getByRole("button", { name: open }));
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: confirmLabel }));
    await waitFor(() => expect(run).toHaveBeenCalledWith(action));
  });

  it("Cleanup code stays disabled until session code is typed", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    renderWithAppUi(<Harness run={run} />);
    fireEvent.click(screen.getByRole("button", { name: "Cleanup code" }));
    const confirm = await screen.findByRole("button", { name: "End and retire ABCD" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type session code"), { target: { value: "ABCD" } });
    expect(confirm).not.toBeDisabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(run).toHaveBeenCalledWith("cleanupCode"));
  });

  it("Cleanup without session code requires CLEANUP", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    renderWithAppUi(<Harness run={run} sessionCode={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Cleanup code" }));
    const confirm = await screen.findByRole("button", { name: "End and retire this session" });
    expect(confirm).toBeDisabled();
    expect(screen.getByLabelText("Type CLEANUP")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Type CLEANUP"), { target: { value: "CLEANUP" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(run).toHaveBeenCalledWith("cleanupCode"));
  });

  it("Cancel runs nothing", async () => {
    const run = vi.fn();
    renderWithAppUi(<Harness run={run} />);
    fireEvent.click(screen.getByRole("button", { name: "Force end" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(run).not.toHaveBeenCalled();
  });

  it("shows the failure inside the modal", async () => {
    const run = vi.fn().mockRejectedValue(new Error("Moderation failed."));
    renderWithAppUi(<Harness run={run} />);
    fireEvent.click(screen.getByRole("button", { name: "Force end" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start end game" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Moderation failed.");
  });
});
