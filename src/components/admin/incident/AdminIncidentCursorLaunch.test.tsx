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
  it("shows upstream detail in the hint when a failed agent has it", () => {
    renderLaunch({
      status: "failed",
      error: "CURSOR_HOTFIX_FAILED",
      upstreamDetail: "400: invalid_model",
    });

    expect(screen.getByRole("button", { name: "Retry launch" })).toHaveAttribute(
      "title",
      expect.stringContaining("invalid_model"),
    );
  });

  it("shows upstream detail in the hint when a misconfigured agent has it", () => {
    renderLaunch({
      status: "misconfigured",
      error: "CURSOR_HOTFIX_MISCONFIGURED",
      upstreamDetail: "401: bad_key",
    });

    expect(screen.getByRole("button", { name: "Retry launch" })).toHaveAttribute(
      "title",
      expect.stringContaining("bad_key"),
    );
  });
});
