import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminWorld } from "../shared/AdminWorld";
import { ModCommitShelf } from "./ModCommitShelf";

describe("ModCommitShelf", () => {
  it("disables Execute when executeDisabled", () => {
    const onExecute = vi.fn();
    renderWithAppUi(
      <AdminWorld>
        <ModCommitShelf
          statusText="Preview - not saved"
          onExecute={onExecute}
          onCancel={vi.fn()}
          executeDisabled
        />
      </AdminWorld>,
    );
    expect(screen.getByTestId("admin-board-execute")).toBeDisabled();
    fireEvent.click(screen.getByTestId("admin-board-execute"));
    expect(onExecute).not.toHaveBeenCalled();
  });

  it("calls Execute and Cancel handlers", () => {
    const onExecute = vi.fn();
    const onCancel = vi.fn();
    renderWithAppUi(
      <AdminWorld>
        <ModCommitShelf
          statusText="Preview - not saved"
          onExecute={onExecute}
          onCancel={onCancel}
        />
      </AdminWorld>,
    );
    fireEvent.click(screen.getByTestId("admin-board-execute"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onExecute).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
