import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it.each([
    {
      name: "note role by default",
      role: undefined as "note" | "status" | undefined,
      copy: "No presets match your search.",
      expectedRole: "note",
      expectClass: true,
    },
    {
      name: "status role when requested",
      role: "status" as const,
      copy: "No activity yet.",
      expectedRole: "status",
      expectClass: false,
    },
  ])("$name", ({ role, copy, expectedRole, expectClass }) => {
    render(role ? <EmptyState role={role}>{copy}</EmptyState> : <EmptyState>{copy}</EmptyState>);
    const node = screen.getByRole(expectedRole);
    expect(node).toHaveTextContent(copy);
    if (expectClass) {
      expect(node).toHaveClass("jl-empty-state");
    }
  });
});
