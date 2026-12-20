import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  OPS_NOTICE_TEMPLATE_ACTIVE_MAX,
  type OpsNoticeTemplateRecord,
} from "@/domain/session/opsNoticeTemplates";
import {
  adminArchiveOpsNoticeTemplate,
  adminListOpsNoticeTemplates,
  adminReorderOpsNoticeTemplates,
  adminUpsertOpsNoticeTemplate,
} from "@/services/admin/adminOpsNoticeTemplates";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminOpsNoticeTemplateManager } from "./AdminOpsNoticeTemplateManager";

vi.mock("@/services/admin/adminOpsNoticeTemplates", () => ({
  adminListOpsNoticeTemplates: vi.fn(),
  adminUpsertOpsNoticeTemplate: vi.fn(),
  adminArchiveOpsNoticeTemplate: vi.fn(),
  adminReorderOpsNoticeTemplates: vi.fn(),
}));

function record(id: string, sortOrder: number, overrides: Partial<OpsNoticeTemplateRecord> = {}) {
  return {
    id,
    label: id.toUpperCase(),
    text: `${id} text`,
    tone: "info",
    ttlSeconds: 30,
    active: true,
    sortOrder,
    updatedAt: "2026-01-01T00:00:00.000Z",
    updatedByUid: "admin-1",
    ...overrides,
  } satisfies OpsNoticeTemplateRecord;
}

function expand() {
  fireEvent.click(screen.getByRole("button", { name: "Manage templates" }));
}

describe("AdminOpsNoticeTemplateManager", () => {
  beforeEach(() => {
    vi.mocked(adminListOpsNoticeTemplates).mockReset();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockReset();
    vi.mocked(adminArchiveOpsNoticeTemplate).mockReset();
    vi.mocked(adminReorderOpsNoticeTemplates).mockReset();
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue([record("a", 0), record("b", 1)]);
  });

  it("is collapsed by default", () => {
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={vi.fn()} />);

    const toggle = screen.getByRole("button", { name: "Manage templates" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Managed templates" })).not.toBeInTheDocument();
    expect(adminListOpsNoticeTemplates).not.toHaveBeenCalled();
  });

  it("expands to list active templates and collapses with Hide", async () => {
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={vi.fn()} />);
    expand();

    const list = await screen.findByRole("list", { name: "Managed templates" });
    expect(within(list).getByText("A")).toBeInTheDocument();
    expect(within(list).getByText("B")).toBeInTheDocument();
    expect(adminListOpsNoticeTemplates).toHaveBeenCalledWith({ includeArchived: false });

    const hide = screen.getByRole("button", { name: "Hide" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(hide);
    expect(screen.queryByRole("list", { name: "Managed templates" })).not.toBeInTheDocument();
  });

  it("Add upserts a new template and refreshes", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockResolvedValue(record("c", 2));
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={onTemplatesChanged} />);
    expand();
    await screen.findByRole("list", { name: "Managed templates" });

    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Regroup" } });
    fireEvent.change(screen.getByLabelText("Template message"), {
      target: { value: "Regroup at the station." },
    });
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue([
      record("a", 0),
      record("b", 1),
      record("c", 2, { label: "Regroup" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));

    await waitFor(() => expect(onTemplatesChanged).toHaveBeenCalled());
    expect(adminUpsertOpsNoticeTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        label: "Regroup",
        text: "Regroup at the station.",
        tone: "info",
        ttlSeconds: 30,
      }),
    );
    const upsertId = vi.mocked(adminUpsertOpsNoticeTemplate).mock.calls[0][0].id;
    expect(["a", "b"]).not.toContain(upsertId);
    expect(await screen.findByText("Regroup")).toBeInTheDocument();
  });

  it("Edit upserts the existing id", async () => {
    vi.mocked(adminUpsertOpsNoticeTemplate).mockResolvedValue(record("a", 0, { label: "Alpha" }));
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={vi.fn()} />);
    expand();
    await screen.findByRole("list", { name: "Managed templates" });

    fireEvent.click(screen.getByRole("button", { name: "Edit A" }));
    expect(screen.getByLabelText("Template message")).toHaveValue("a text");
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));

    await waitFor(() =>
      expect(adminUpsertOpsNoticeTemplate).toHaveBeenCalledWith(
        expect.objectContaining({ id: "a", label: "Alpha", text: "a text" }),
      ),
    );
  });

  it("Archive confirms, then removes the row after refresh", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminArchiveOpsNoticeTemplate).mockResolvedValue(record("a", 0, { active: false }));
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={onTemplatesChanged} />);
    expand();
    const list = await screen.findByRole("list", { name: "Managed templates" });

    fireEvent.click(within(list).getByRole("button", { name: "Archive A" }));
    expect(adminArchiveOpsNoticeTemplate).not.toHaveBeenCalled();
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue([record("b", 1)]);
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));

    await waitFor(() => expect(adminArchiveOpsNoticeTemplate).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(within(list).queryByText("A")).not.toBeInTheDocument());
    expect(onTemplatesChanged).toHaveBeenCalled();
  });

  it("shows a rejected save and keeps the form", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockRejectedValue(
      new Error("Active template limit is 20."),
    );
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={onTemplatesChanged} />);
    expand();
    await screen.findByRole("list", { name: "Managed templates" });

    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Late" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Late." } });
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Active template limit is 20.");
    expect(screen.getByLabelText("Template label")).toHaveValue("Late");
    expect(screen.getByRole("button", { name: "Add template" })).toBeEnabled();
    expect(onTemplatesChanged).not.toHaveBeenCalled();
  });

  it("shows a list failure instead of loading", async () => {
    vi.mocked(adminListOpsNoticeTemplates).mockRejectedValue(new Error("offline"));
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={vi.fn()} />);
    expand();

    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    expect(screen.queryByText("Loading templates…")).not.toBeInTheDocument();
  });

  it("disables Add at the active template cap", async () => {
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue(
      Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX }, (_, i) => record(`t${i}`, i)),
    );
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={vi.fn()} />);
    expand();
    await screen.findByRole("list", { name: "Managed templates" });
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Extra" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Extra." } });

    expect(screen.getByRole("button", { name: "Add template" })).toBeDisabled();
  });

  it("reorders with up and down and sends the new id order", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue([
      record("a", 0),
      record("b", 1),
      record("c", 2),
    ]);
    vi.mocked(adminReorderOpsNoticeTemplates).mockResolvedValue({ ok: true });
    renderWithAppUi(<AdminOpsNoticeTemplateManager onTemplatesChanged={onTemplatesChanged} />);
    expand();
    await screen.findByRole("list", { name: "Managed templates" });

    expect(screen.getByRole("button", { name: "Move A up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move C down" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Move C up" }));
    await waitFor(() =>
      expect(adminReorderOpsNoticeTemplates).toHaveBeenCalledWith(["a", "c", "b"]),
    );

    fireEvent.click(screen.getByRole("button", { name: "Move A down" }));
    await waitFor(() =>
      expect(adminReorderOpsNoticeTemplates).toHaveBeenLastCalledWith(["b", "a", "c"]),
    );
    expect(onTemplatesChanged).toHaveBeenCalled();
  });
});
