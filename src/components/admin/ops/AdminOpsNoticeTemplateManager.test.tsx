import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  OPS_NOTICE_TEMPLATE_ACTIVE_MAX,
  type OpsNoticeTemplateRecord,
} from "@/domain/session/opsNoticeTemplates";
import {
  adminArchiveOpsNoticeTemplate,
  adminReorderOpsNoticeTemplates,
  adminUpsertOpsNoticeTemplate,
} from "@/services/admin/adminOpsNoticeTemplates";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminOpsNoticeTemplateManager } from "./AdminOpsNoticeTemplateManager";

vi.mock("@/services/admin/adminOpsNoticeTemplates", () => ({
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

const DEFAULT_TEMPLATES = [record("a", 0), record("b", 1)];

function renderManager({
  templates = DEFAULT_TEMPLATES,
  loadFailed = false,
  refreshing = false,
  onTemplatesChanged = vi.fn(),
}: {
  templates?: OpsNoticeTemplateRecord[] | null;
  loadFailed?: boolean;
  refreshing?: boolean;
  onTemplatesChanged?: () => void;
} = {}) {
  return {
    onTemplatesChanged,
    ...renderWithAppUi(
      <AdminOpsNoticeTemplateManager
        templates={templates}
        loadFailed={loadFailed}
        refreshing={refreshing}
        onTemplatesChanged={onTemplatesChanged}
      />,
    ),
  };
}

function expand() {
  fireEvent.click(screen.getByRole("button", { name: "Manage templates" }));
}

describe("AdminOpsNoticeTemplateManager", () => {
  beforeEach(() => {
    vi.mocked(adminUpsertOpsNoticeTemplate).mockReset();
    vi.mocked(adminArchiveOpsNoticeTemplate).mockReset();
    vi.mocked(adminReorderOpsNoticeTemplates).mockReset();
  });

  it("is collapsed by default", () => {
    renderManager();

    const toggle = screen.getByRole("button", { name: "Manage templates" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Managed templates" })).not.toBeInTheDocument();
  });

  it("expands to list active templates and collapses with Hide", () => {
    renderManager();
    expand();

    const list = screen.getByRole("list", { name: "Managed templates" });
    expect(within(list).getByText("A")).toBeInTheDocument();
    expect(within(list).getByText("B")).toBeInTheDocument();

    const hide = screen.getByRole("button", { name: "Hide" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(hide);
    expect(screen.queryByRole("list", { name: "Managed templates" })).not.toBeInTheDocument();
  });

  it("Add upserts a new template and refreshes", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockResolvedValue(record("c", 2));
    renderManager({ onTemplatesChanged });
    expand();

    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Regroup" } });
    fireEvent.change(screen.getByLabelText("Template message"), {
      target: { value: "Regroup at the station." },
    });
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
  });

  it("Edit upserts the existing id", async () => {
    vi.mocked(adminUpsertOpsNoticeTemplate).mockResolvedValue(record("a", 0, { label: "Alpha" }));
    renderManager();
    expand();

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

  it("returns to Add mode after a successful Save template", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockResolvedValue(record("a", 0, { label: "Alpha" }));
    renderManager({ onTemplatesChanged });
    expand();

    fireEvent.click(screen.getByRole("button", { name: "Edit A" }));
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));

    await waitFor(() => expect(onTemplatesChanged).toHaveBeenCalled());
    expect(screen.getByLabelText("Template label")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Add template" })).toBeInTheDocument();
  });

  it("Archive confirms, then calls archive and refreshes", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminArchiveOpsNoticeTemplate).mockResolvedValue(record("a", 0, { active: false }));
    renderManager({ onTemplatesChanged });
    expand();
    const list = screen.getByRole("list", { name: "Managed templates" });

    fireEvent.click(within(list).getByRole("button", { name: "Archive A" }));
    expect(adminArchiveOpsNoticeTemplate).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));

    await waitFor(() => expect(adminArchiveOpsNoticeTemplate).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(onTemplatesChanged).toHaveBeenCalled());
  });

  it("keeps the edit form when archiving that template fails", async () => {
    vi.mocked(adminArchiveOpsNoticeTemplate).mockRejectedValue(new Error("Archive failed."));
    renderManager();
    expand();

    fireEvent.click(screen.getByRole("button", { name: "Edit A" }));
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Archive A" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Archive failed.");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Archive template" })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Template label")).toHaveValue("Alpha");
    expect(screen.getByLabelText("Template message")).toHaveValue("a text");
    expect(screen.getByRole("button", { name: "Save template" })).toBeInTheDocument();
  });

  it("resets the edit form after archiving that template succeeds", async () => {
    vi.mocked(adminArchiveOpsNoticeTemplate).mockResolvedValue(record("a", 0, { active: false }));
    renderManager();
    expand();

    fireEvent.click(screen.getByRole("button", { name: "Edit A" }));
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Archive A" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive template" }));

    await waitFor(() => expect(adminArchiveOpsNoticeTemplate).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(screen.getByLabelText("Template label")).toHaveValue(""));
    expect(screen.getByRole("button", { name: "Add template" })).toBeInTheDocument();
  });

  it("shows a rejected save and keeps the form", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminUpsertOpsNoticeTemplate).mockRejectedValue(
      new Error("Active template limit is 20."),
    );
    renderManager({ onTemplatesChanged });
    expand();

    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Late" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Late." } });
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Active template limit is 20.");
    expect(screen.getByLabelText("Template label")).toHaveValue("Late");
    expect(screen.getByRole("button", { name: "Add template" })).toBeEnabled();
    await waitFor(() => expect(onTemplatesChanged).toHaveBeenCalled());
  });

  it("reuses the new template id when Add is retried after a failure", async () => {
    vi.mocked(adminUpsertOpsNoticeTemplate)
      .mockRejectedValueOnce(new Error("deadline-exceeded"))
      .mockResolvedValueOnce(record("c", 2));
    renderManager();
    expand();

    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Late" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Late." } });
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("deadline-exceeded");
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));

    await waitFor(() => expect(adminUpsertOpsNoticeTemplate).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(adminUpsertOpsNoticeTemplate).mock.calls;
    expect(second[0].id).toBe(first[0].id);
  });

  it("shows Templates unavailable and disables Add when load failed", () => {
    renderManager({ templates: null, loadFailed: true });
    expand();

    expect(screen.getByText("Templates unavailable.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Extra" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Extra." } });
    expect(screen.getByRole("button", { name: "Add template" })).toBeDisabled();
  });

  it("offers Retry when load failed", () => {
    const onTemplatesChanged = vi.fn();
    renderManager({ templates: null, loadFailed: true, onTemplatesChanged });
    expand();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onTemplatesChanged).toHaveBeenCalledTimes(1);
  });

  it("locks row actions on a stale list after a failed refresh", () => {
    renderManager({ loadFailed: true });
    expand();

    expect(screen.getByText("List may be out of date.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move B up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit A" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Archive A" })).toBeDisabled();
  });

  it("locks reorder and the form while the list is refreshing", () => {
    renderManager({ refreshing: true });
    expand();

    expect(screen.getByRole("button", { name: "Move B up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit A" })).toBeDisabled();
    expect(screen.getByLabelText("Template label")).toBeDisabled();
  });

  it("shows an empty-state note when there are no active templates", () => {
    renderManager({ templates: [] });
    expand();

    expect(screen.getByText("No active templates. Add one below.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Managed templates" })).not.toBeInTheDocument();
  });

  it("disables Add at the active template cap", () => {
    renderManager({
      templates: Array.from({ length: OPS_NOTICE_TEMPLATE_ACTIVE_MAX }, (_, i) =>
        record(`t${i}`, i),
      ),
    });
    expand();
    fireEvent.change(screen.getByLabelText("Template label"), { target: { value: "Extra" } });
    fireEvent.change(screen.getByLabelText("Template message"), { target: { value: "Extra." } });

    expect(screen.getByRole("button", { name: "Add template" })).toBeDisabled();
  });

  it("reorders with up and down and sends the new id order", async () => {
    const onTemplatesChanged = vi.fn();
    const abc = [record("a", 0), record("b", 1), record("c", 2)];
    vi.mocked(adminReorderOpsNoticeTemplates).mockResolvedValue({ ok: true });
    const { rerender } = renderManager({ templates: abc, onTemplatesChanged });
    expand();

    expect(screen.getByRole("button", { name: "Move A up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move C down" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Move C up" }));
    await waitFor(() =>
      expect(adminReorderOpsNoticeTemplates).toHaveBeenCalledWith(["a", "c", "b"]),
    );

    rerender(
      <AdminOpsNoticeTemplateManager
        templates={[record("a", 0), record("c", 1), record("b", 2)]}
        loadFailed={false}
        refreshing={false}
        onTemplatesChanged={onTemplatesChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move A down" }));
    await waitFor(() =>
      expect(adminReorderOpsNoticeTemplates).toHaveBeenLastCalledWith(["c", "a", "b"]),
    );
    expect(onTemplatesChanged).toHaveBeenCalled();
  });

  it("refreshes and shows the alert when reorder fails", async () => {
    const onTemplatesChanged = vi.fn();
    vi.mocked(adminReorderOpsNoticeTemplates).mockRejectedValue(
      new Error("Reorder must list every active template."),
    );
    renderManager({
      templates: [record("a", 0), record("b", 1), record("c", 2)],
      onTemplatesChanged,
    });
    expand();

    fireEvent.click(screen.getByRole("button", { name: "Move C up" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Reorder must list every active template.",
    );
    await waitFor(() => expect(onTemplatesChanged).toHaveBeenCalled());
  });
});
