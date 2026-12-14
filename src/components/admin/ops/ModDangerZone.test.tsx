import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminWorld } from "../shared/AdminWorld";
import { ModDangerZone } from "./ModDangerZone";

describe("ModDangerZone", () => {
  it("hides actions until disclosed", () => {
    const onAction = vi.fn();
    renderWithAppUi(
      <AdminWorld>
        <ModDangerZone busy={false} onAction={onAction} />
      </AdminWorld>,
    );
    expect(screen.queryByRole("button", { name: "Force end" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show danger zone" }));
    expect(screen.getByRole("button", { name: "Hide danger zone" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: "Force end" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide danger zone" }));
    expect(screen.queryByRole("button", { name: "Force end" })).not.toBeInTheDocument();
  });

  it("forwards Force end", () => {
    const onAction = vi.fn();
    renderWithAppUi(
      <AdminWorld>
        <ModDangerZone busy={false} onAction={onAction} />
      </AdminWorld>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show danger zone" }));
    fireEvent.click(screen.getByRole("button", { name: "Force end" }));
    expect(onAction).toHaveBeenCalledWith("end");
  });
});
