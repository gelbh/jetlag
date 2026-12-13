import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GlobalActivity } from "./GlobalActivity";

describe("GlobalActivity", () => {
  it.each([
    {
      name: "hides when idle",
      props: {},
      expectEmpty: true,
      text: null as string | null,
    },
    {
      name: "shows when pendingWrites > 0",
      props: { pendingWrites: 2 },
      expectEmpty: false,
      text: "Saving 2…",
    },
    {
      name: "shows when settling",
      props: { settling: true },
      expectEmpty: false,
      text: "Loading…",
    },
  ])("$name", ({ props, expectEmpty, text }) => {
    const { container } = render(<GlobalActivity {...props} />);
    if (expectEmpty) {
      expect(container).toBeEmptyDOMElement();
      return;
    }
    expect(screen.getByRole("status")).toHaveTextContent(text!);
  });
});
