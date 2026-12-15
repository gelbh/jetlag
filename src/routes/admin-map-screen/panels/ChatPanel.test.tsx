import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithAppUi } from "@/test/renderWithAppUi";
import { ChatPanel } from "./ChatPanel";

describe("ChatPanel", () => {
  it("exposes Chat as an AdminRegion h2 heading with chat tabs when session is ready", () => {
    renderWithAppUi(
      <ChatPanel
        messages={[]}
        pendingQuestions={[]}
        sessionRules={{ gameSize: "medium" }}
        sessionId="sess-1"
        senderUid="uid-1"
        senderRole="seeker"
        isHider={false}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Chat" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Chat tabs" })).toBeInTheDocument();
  });

  it("still exposes the Chat plate when session identity is missing", () => {
    renderWithAppUi(
      <ChatPanel
        messages={[]}
        pendingQuestions={[]}
        sessionRules={{ gameSize: "medium" }}
        sessionId={null}
        senderUid={null}
        senderRole="seeker"
        isHider={false}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Chat" })).toBeInTheDocument();
    expect(screen.getByText("No session chat.")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Chat tabs" })).not.toBeInTheDocument();
  });
});
