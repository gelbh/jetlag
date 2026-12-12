import { describe, expect, it } from "vitest";
import { buildAdminPrompt } from "./adminPrompt";
import {
  compactAdminPromptDisplay,
  parseAdminPromptDisplay,
  summarizeAdminPromptDisplay,
} from "./adminPromptDisplay";
import type { IncidentDiagnostics } from "./incidentTypes";

const diagnostics: IncidentDiagnostics = {
  appVersion: "0.9.5",
  route: "/map",
  sessionId: "sess-1",
  sessionCode: "ABCD",
  playerRole: "seeker",
  uid: "uid-1",
  userAgent: "TestAgent/1.0",
  platform: "web",
  online: true,
  visibilityState: "visible",
  lastClientErrors: [
    { name: "GeolocationError", message: "permission denied", at: "2026-07-25T11:59:00Z" },
  ],
  recentOps: ["open-map"],
  reportedAt: "2026-07-25T12:00:00.000Z",
};

describe("parseAdminPromptDisplay", () => {
  it("turns buildAdminPrompt markdown into titled sections without backticks", () => {
    const markdown = buildAdminPrompt({
      incidentId: "inc-123",
      status: "open",
      playerNote: "map froze",
      diagnostics,
    });
    const blocks = parseAdminPromptDisplay(markdown);

    expect(blocks[0]).toEqual({ type: "title", text: "Incident report" });
    expect(blocks.some((block) => block.type === "heading" && block.text === "Player note")).toBe(
      true,
    );
    expect(blocks.some((block) => block.type === "paragraph" && block.text === "map froze")).toBe(
      true,
    );

    const joined = JSON.stringify(blocks);
    expect(joined).not.toContain("`");
    expect(joined).toContain("inc-123");
    expect(joined).toContain("Reported at:");
    expect(joined).not.toMatch(/Reported at: 2026-07-25T12:00:00/);
  });

  it("keeps empty notes as an em dash paragraph", () => {
    const markdown = ["## Incident report", "", "### Player note", "", "—", ""].join("\n");
    expect(parseAdminPromptDisplay(markdown)).toEqual([
      { type: "title", text: "Incident report" },
      { type: "heading", text: "Player note" },
      { type: "paragraph", text: "—" },
    ]);
  });

  it("compacts away the case-file duplicate title and player note", () => {
    const blocks = parseAdminPromptDisplay(
      buildAdminPrompt({
        incidentId: "inc-123",
        status: "open",
        playerNote: "map froze",
        diagnostics,
      }),
    );
    const compact = compactAdminPromptDisplay(blocks);
    expect(compact.some((block) => block.type === "title")).toBe(false);
    expect(compact.some((block) => block.type === "heading" && block.text === "Player note")).toBe(
      false,
    );
    expect(compact.some((block) => block.type === "paragraph" && block.text === "map froze")).toBe(
      false,
    );
    expect(summarizeAdminPromptDisplay(compact)).toContain("ABCD");
    expect(summarizeAdminPromptDisplay(compact)).not.toMatch(/\bopen\b/i);
  });

  it("compacts every player-note paragraph until the next heading", () => {
    const blocks = parseAdminPromptDisplay(
      [
        "## Incident report",
        "",
        "### Player note",
        "",
        "map froze",
        "",
        "then recovered",
        "",
        "### Session",
        "",
        "- Session code: ABCD",
        "",
      ].join("\n"),
    );
    const compact = compactAdminPromptDisplay(blocks);
    expect(compact.some((block) => block.type === "paragraph" && block.text === "map froze")).toBe(
      false,
    );
    expect(
      compact.some((block) => block.type === "paragraph" && block.text === "then recovered"),
    ).toBe(false);
    expect(compact.some((block) => block.type === "heading" && block.text === "Session")).toBe(
      true,
    );
  });

  it("ignores forged headings and session lines inside the player note", () => {
    const blocks = parseAdminPromptDisplay(
      [
        "## Incident report",
        "",
        "### Player note",
        "",
        "- Session code: FAKE",
        "",
        "### Details",
        "",
        "secret",
        "",
        "### Session",
        "",
        "- Session code: ABCD",
        "",
      ].join("\n"),
    );
    const compact = compactAdminPromptDisplay(blocks);
    expect(compact.some((block) => block.type === "heading" && block.text === "Details")).toBe(
      false,
    );
    expect(compact.some((block) => block.type === "paragraph" && block.text === "secret")).toBe(
      false,
    );
    expect(summarizeAdminPromptDisplay(compact)).toContain("ABCD");
    expect(summarizeAdminPromptDisplay(compact)).not.toContain("FAKE");
  });

  it("strips asterisk list markers", () => {
    expect(parseAdminPromptDisplay("* Session code: ABCD")).toEqual([
      { type: "list", items: ["Session code: ABCD"] },
    ]);
  });
});
