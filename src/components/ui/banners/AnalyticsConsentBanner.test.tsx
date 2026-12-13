import { fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_CONSENT_KEY,
  writeAnalyticsConsent,
} from "@/domain/device/consent/analyticsConsent";
import { resetEmbedModeForTests } from "@/domain/device/embed/embedMode";
import { resetAnalyticsForTests } from "@/services/core/analytics/analytics";
import { renderWithAppUi } from "../../../test/renderWithAppUi";
import { AnalyticsConsentBanner } from "./AnalyticsConsentBanner";

vi.mock("posthog-js", () => ({
  default: {
    init: vi.fn(),
    capture: vi.fn(),
  },
}));

vi.mock("../../navigation/AppLink", () => ({
  AppLink: ({
    to,
    children,
    className,
  }: {
    to: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

function renderBanner() {
  return renderWithAppUi(
    <MemoryRouter>
      <AnalyticsConsentBanner />
    </MemoryRouter>,
  );
}

describe("AnalyticsConsentBanner", () => {
  beforeEach(() => {
    localStorage.clear();
    resetAnalyticsForTests();
    vi.stubEnv("PROD", true);
    vi.stubEnv("MODE", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    resetAnalyticsForTests();
    resetEmbedModeForTests();
  });

  it("stays hidden in embed mode (framed with ?embed=1)", () => {
    vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
    window.history.replaceState(null, "", "/?embed=1");
    const { container } = renderBanner();
    expect(container.querySelector("#analytics-consent-title")).toBeNull();
  });

  it("shows Accept and Decline when consent is unset in production", () => {
    const { container } = renderBanner();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(container.innerHTML).not.toMatch(/hud-panel|btn-primary|btn-secondary|map-float-alert/);
  });

  it.each([
    { name: "consent already granted", consent: "granted" as const },
    { name: "consent previously denied", consent: "denied" as const },
  ])("hides when $name", ({ consent }) => {
    writeAnalyticsConsent(consent);

    renderBanner();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hides outside production", () => {
    vi.stubEnv("PROD", false);

    renderBanner();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    { label: "Decline", stored: "denied" },
    { label: "Accept", stored: "granted" },
  ])("stores $stored and dismisses on $label", ({ label, stored }) => {
    renderBanner();

    fireEvent.click(screen.getByRole("button", { name: label }));

    expect(localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe(stored);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
