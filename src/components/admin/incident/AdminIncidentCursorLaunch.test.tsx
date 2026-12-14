import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { IncidentCodingAgentState } from "../../../domain/incident/incidentTypes";
import { jetlagTheme } from "../../../theme/theme";
import { AdminIncidentCursorLaunch } from "./AdminIncidentCursorLaunch";

function renderLaunch(agent: IncidentCodingAgentState) {
  return render(
    <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
      <AdminIncidentCursorLaunch incidentId="inc-1" agent={agent} />
    </MantineProvider>,
  );
}

describe("AdminIncidentCursorLaunch", () => {
  it("points failed launches at the hotfix thread instead of agent.upstreamDetail", () => {
    renderLaunch({
      status: "failed",
      error: "CURSOR_HOTFIX_FAILED",
      upstreamDetail: "400: invalid_model",
    });

    expect(screen.getByRole("button", { name: "Retry launch" })).toHaveAttribute(
      "title",
      expect.stringContaining("hotfix thread"),
    );
    expect(screen.getByRole("button", { name: "Retry launch" })).not.toHaveAttribute(
      "title",
      expect.stringContaining("invalid_model"),
    );
  });

  it("shows lastError message when agent status is failed", () => {
    renderLaunch({
      status: "failed",
      error: "CURSOR_HOTFIX_FAILED",
      lastError: {
        code: "CURSOR_HOTFIX_FAILED",
        message: "Coding agent launch failed (CURSOR_HOTFIX_FAILED).",
      },
    });

    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent("Coding agent launch failed (CURSOR_HOTFIX_FAILED).");
    expect(banner).toHaveTextContent("CURSOR_HOTFIX_FAILED");
  });

  it("offers Retry launch instead of Open agent when status is failed with stale ids", () => {
    renderLaunch({
      status: "failed",
      error: "CURSOR_HOTFIX_FAILED",
      cursorAgentId: "stale-agent",
      cursorAgentUrl: "https://cursor.com/agents/stale-agent",
      lastError: {
        code: "CURSOR_HOTFIX_FAILED",
        message: "Coding agent launch failed (CURSOR_HOTFIX_FAILED).",
      },
    });

    expect(screen.getByRole("button", { name: "Retry launch" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open agent" })).not.toBeInTheDocument();
  });

  it("keeps misconfigured hints free of upstream payloads", () => {
    renderLaunch({
      status: "misconfigured",
      error: "CURSOR_HOTFIX_MISCONFIGURED",
      upstreamDetail: "401: bad_key",
    });

    expect(screen.getByRole("button", { name: "Retry launch" })).toHaveAttribute(
      "title",
      expect.stringContaining("not configured"),
    );
    expect(screen.getByRole("button", { name: "Retry launch" })).not.toHaveAttribute(
      "title",
      expect.stringContaining("bad_key"),
    );
  });
});
