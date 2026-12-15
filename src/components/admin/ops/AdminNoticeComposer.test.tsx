import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OPS_NOTICE_TEMPLATES } from "@/domain/session/opsNoticeTemplates";
import { adminListOpsNoticeTemplates } from "@/services/admin/adminOpsNoticeTemplates";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { AdminNoticeComposer } from "./AdminNoticeComposer";

vi.mock("@/services/admin/adminSessionNotices", () => ({
  adminPublishSessionNotice: vi.fn(),
}));

vi.mock("@/services/admin/adminOpsNoticeTemplates", () => ({
  adminListOpsNoticeTemplates: vi.fn(),
}));

describe("AdminNoticeComposer", () => {
  beforeEach(() => {
    vi.mocked(adminListOpsNoticeTemplates).mockReset();
    vi.mocked(adminListOpsNoticeTemplates).mockImplementation(() => new Promise(() => {}));
  });

  it("renders chips from the remote template list", async () => {
    vi.mocked(adminListOpsNoticeTemplates).mockResolvedValue([
      {
        id: "custom",
        label: "Custom",
        text: "Custom text",
        tone: "info",
        ttlSeconds: 40,
        active: true,
        sortOrder: 0,
        updatedAt: "2026-01-01T00:00:00.000Z",
        updatedByUid: "admin-1",
      },
    ]);

    renderWithAppUi(
      <AdminNoticeComposer sessionId="session-1" draft={null} onDraftChange={vi.fn()} />,
    );

    expect(await screen.findByRole("button", { name: "Custom" })).toBeInTheDocument();
    expect(
      screen.queryByText("Could not load templates. Showing defaults."),
    ).not.toBeInTheDocument();
  });

  it("falls back to constants when list fails", async () => {
    vi.mocked(adminListOpsNoticeTemplates).mockRejectedValue(new Error("offline"));

    renderWithAppUi(
      <AdminNoticeComposer sessionId="session-1" draft={null} onDraftChange={vi.fn()} />,
    );

    expect(adminListOpsNoticeTemplates).toHaveBeenCalled();
    expect(
      await screen.findByRole("button", { name: OPS_NOTICE_TEMPLATES[0].label }),
    ).toBeInTheDocument();
    expect(screen.getByText("Could not load templates. Showing defaults.")).toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toBeEnabled();
  });

  it("Preview sets draft and Send stays hidden until then", () => {
    const onDraftChange = vi.fn();

    const { rerender } = renderWithAppUi(
      <AdminNoticeComposer sessionId="session-1" draft={null} onDraftChange={onDraftChange} />,
    );

    expect(screen.queryByTestId("admin-notice-send")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Support is watching" },
    });
    fireEvent.click(screen.getByTestId("admin-notice-preview"));

    expect(onDraftChange).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Support is watching",
        tone: "info",
      }),
    );

    rerender(
      <AdminNoticeComposer
        sessionId="session-1"
        draft={{ text: "Support is watching", tone: "info", ttlSeconds: 30 }}
        onDraftChange={onDraftChange}
      />,
    );

    expect(screen.getByTestId("admin-notice-send")).toBeInTheDocument();
  });

  it("fills the composer when a notice template chip is chosen", () => {
    const template = OPS_NOTICE_TEMPLATES.find(
      (item) => item.tone === "warn" && item.ttlSeconds !== 30,
    );
    if (!template) {
      throw new Error("expected a warn template with a non-default TTL");
    }

    const onDraftChange = vi.fn();
    renderWithAppUi(
      <AdminNoticeComposer
        sessionId="session-1"
        draft={{ text: "Old draft", tone: "info", ttlSeconds: 30 }}
        onDraftChange={onDraftChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: template.label }));

    expect(screen.getByLabelText("Message")).toHaveValue(template.text);
    expect(screen.getByLabelText("TTL seconds")).toHaveValue(String(template.ttlSeconds));
    expect(screen.getByRole("radio", { name: "Warn" })).toBeChecked();
    expect(onDraftChange).toHaveBeenCalledWith(null);
  });
});
