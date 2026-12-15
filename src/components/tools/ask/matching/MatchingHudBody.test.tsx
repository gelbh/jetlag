import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AskHudReadiness,
  activeModeCue,
  canCommit,
  primedCommitLabel,
} from "@/domain/ask/askHudModes";
import type { DistanceUnit } from "@/domain/map/distance";
import {
  MATCHING_CATEGORIES,
  type MatchingAnswer,
  type MatchingCategoryId,
} from "@/domain/questions";
import { createLoadTask } from "@/services/core/progress/loadTask";
import { jetlagTheme } from "@/theme/theme";
import { AskHudHost } from "../AskHudHost";
import { MatchingHudBody } from "./MatchingHudBody";

const baseProps = {
  distanceUnit: "imperial" as DistanceUnit,
  categoryId: null as MatchingCategoryId | null,
  categoryChosen: false,
  usedCategoryIds: new Set<MatchingCategoryId>(),
  catalogCategories: MATCHING_CATEGORIES,
  hasSeekerPoint: false,
  usesContainmentMatching: false,
  nearestFeatureName: null as string | null,
  distanceMeters: null as number | null,
  featureCount: null as number | null,
  inPlayAreaFeatureCount: null as number | null,
  nearestOutsidePlayArea: false,
  nullAnswer: false,
  loading: false,
  gpsLoading: false,
  answer: null as MatchingAnswer | null,
  onCategoryChange: vi.fn(),
  onUseGps: vi.fn(),
  onAnswerChange: vi.fn(),
  awaitHiderAnswer: true,
};

function renderMatching(ui: ReactElement) {
  return render(
    <MantineProvider theme={jetlagTheme} forceColorScheme="dark">
      {ui}
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }));
});

describe("MatchingHudBody", () => {
  it("shows matching question prompt and category row icons", () => {
    const { container } = renderMatching(<MatchingHudBody {...baseProps} costLabel="D3P1" />);

    expect(
      screen.getByText("Is your nearest [place] the same as my nearest [place]?"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("ask-cost-chip")).toHaveTextContent("D3P1");
    expect(screen.queryByText("PICK CATEGORY")).toBeNull();

    const airport = screen.getByRole("button", { name: /Commercial Airport/i });
    expect(airport.querySelector("svg")).not.toBeNull();
    expect(container.querySelector(".ask-catalog-rail__grid")).toBeInTheDocument();
    expect(
      container.querySelectorAll('[data-testid="ask-catalog-rail"] svg').length,
    ).toBeGreaterThan(3);
  });

  it("shows the real category question once a category is chosen", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
      />,
    );

    expect(
      screen.getByText(
        "Is your nearest commercial airport the same as my nearest commercial airport?",
      ),
    ).toBeInTheDocument();
  });

  it("shows catalog rail without PhaseRail or CONTINUE; row select advances", () => {
    const onCategoryChange = vi.fn();
    renderMatching(<MatchingHudBody {...baseProps} onCategoryChange={onCategoryChange} />);

    expect(screen.getByTestId("matching-hud-body")).toBeInTheDocument();
    expect(screen.getByTestId("ask-catalog-rail")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Wizard phases" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Commercial Airport/i }));
    expect(onCategoryChange).toHaveBeenCalledWith("commercial_airport");
  });

  it("filters catalog rows by category group chip", () => {
    renderMatching(<MatchingHudBody {...baseProps} />);

    const filter = screen.getByRole("tablist", {
      name: "Filter match categories",
    });
    expect(filter).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Commercial Airport/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Transit" }));
    expect(screen.getByRole("button", { name: /Commercial Airport/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /1st Administrative Division/i })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Admin" }));
    expect(screen.queryByRole("button", { name: /Commercial Airport/i })).toBeNull();
    expect(
      screen.getByRole("button", { name: /1st Administrative Division/i }),
    ).toBeInTheDocument();
  });

  it("keeps used categories visible but disabled", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen={false}
        usedCategoryIds={new Set(["landmass"])}
        unavailableCategoryIds={new Set()}
      />,
    );
    expect(screen.getByText("Landmass")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /landmass/i })).toBeDisabled();
  });

  it("shows empty-area reason and disables that category on the sheet", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen={false}
        unavailableCategoryIds={new Set(["landmass"])}
        catalogNotice="No landmass intersects the play area."
      />,
    );
    expect(screen.getByText("No landmass intersects the play area.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /landmass/i })).toBeDisabled();
  });

  it("renders GPS timeout with AskInlineError treatment", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
        error="Timed out while waiting for your location."
      />,
    );

    expect(screen.getByTestId("ask-inline-error")).toBeInTheDocument();
    expect(screen.getByText("Location timed out")).toBeInTheDocument();
  });

  it("after category, shows resolve chord without CONTINUE strip sibling", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
      />,
    );

    expect(screen.queryByTestId("ask-catalog-rail")).toBeNull();
    expect(screen.getByTestId("matching-hud-body")).toBeInTheDocument();
    expect(screen.getByText("Commercial Airport")).toBeInTheDocument();
    expect(screen.getByText("Category")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("wires cue ticker and muted strip until canCommit", () => {
    const readiness: AskHudReadiness = {
      surface: "matching",
      placementReady: true,
      configureReady: true,
      resolveReady: false,
      answerReady: true,
      awaitHiderAnswer: true,
      isSubmitting: false,
    };
    const cue = activeModeCue({
      surface: "matching",
      placementReady: true,
      configureReady: true,
      resolveReady: false,
    });
    expect(cue).toBe("RESOLVE ON MAP");
    expect(canCommit(readiness)).toBe(false);

    renderMatching(
      <AskHudHost
        open
        cue={cue}
        toolLabel="Matching"
        costLabel="D3P1"
        canCommit={false}
        commitLabel={primedCommitLabel({
          kind: "send",
          costLabel: "D3P1",
          primed: false,
          cue,
        })}
        onCommit={() => {}}
        modeBody={
          <MatchingHudBody
            {...baseProps}
            categoryChosen
            categoryId="commercial_airport"
            hasSeekerPoint
          />
        }
      />,
    );

    expect(screen.getByTestId("ask-mode-cue-ticker")).toHaveTextContent("RESOLVE ON MAP");
    expect(screen.queryByTestId("ask-commit-strip")).toBeNull();
  });

  it("arms PrimedCommitStrip only when canCommit", () => {
    const readiness: AskHudReadiness = {
      surface: "matching",
      placementReady: true,
      configureReady: true,
      resolveReady: true,
      answerReady: true,
      awaitHiderAnswer: true,
      isSubmitting: false,
    };
    expect(canCommit(readiness)).toBe(true);
    const cue = activeModeCue({
      surface: "matching",
      placementReady: true,
      configureReady: true,
      resolveReady: true,
    });
    const onCommit = vi.fn();

    renderMatching(
      <AskHudHost
        open
        cue={cue}
        toolLabel="Matching"
        costLabel="D3P1"
        canCommit
        commitLabel={primedCommitLabel({
          kind: "send",
          costLabel: "D3P1",
          primed: true,
          cue,
        })}
        onCommit={onCommit}
        modeBody={
          <MatchingHudBody
            {...baseProps}
            categoryChosen
            categoryId="commercial_airport"
            hasSeekerPoint
            nearestFeatureName="Dublin Airport"
            distanceMeters={1200}
          />
        }
      />,
    );

    expect(screen.getByTestId("ask-mode-cue-ticker")).toHaveTextContent("READY TO SEND");
    const strip = screen.getByRole("button", { name: "SEND · D3P1" });
    expect(strip).toHaveAttribute("data-armed", "true");
    fireEvent.click(strip);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("shows a status notice when the anchor is outside the play area", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
        anchorOutsidePlayArea
      />,
    );

    const notice = screen.getByText("Anchor outside play area");
    expect(notice).toHaveAttribute("role", "status");
    expect(screen.queryByTestId("ask-inline-error")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the outside notice and an existing inline error together", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
        anchorOutsidePlayArea
        error="Timed out while waiting for your location."
      />,
    );

    const notice = screen.getByText("Anchor outside play area");
    expect(notice).toHaveAttribute("role", "status");
    expect(screen.getByTestId("ask-inline-error")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Location timed out");
  });

  it("hides the outside notice when the anchor is inside the play area", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="commercial_airport"
        hasSeekerPoint
        anchorOutsidePlayArea={false}
      />,
    );

    expect(screen.queryByText("Anchor outside play area")).toBeNull();
  });

  it("does not advertise an outside nearest on the feature summary", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="zoo"
        hasSeekerPoint
        nearestFeatureName="Outside Zoo"
        distanceMeters={100}
        nearestOutsidePlayArea
      />,
    );

    expect(screen.getByText(/Outside Zoo/)).toBeInTheDocument();
    expect(screen.queryByText(/outside play area/i)).toBeNull();
  });

  it("shows null-answer messaging when no in-play-area nearest exists", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryChosen
        categoryId="zoo"
        hasSeekerPoint
        nullAnswer
        featureCount={2}
        inPlayAreaFeatureCount={0}
      />,
    );

    expect(screen.getByText(/No named zoo found in this play area/i)).toBeInTheDocument();
  });
});

describe("MatchingHudBody load progress", () => {
  const searchStage = {
    kind: "fetch" as const,
    label: "Searching map data",
    historyKey: "test:matching-hud",
    expectedMs: 4_000,
  };

  it("shows a progress bar with Cancel while a resolve task runs", () => {
    const task = createLoadTask({ label: "Finding nearest museum" });
    task.stage(searchStage).start();
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryId={"museum" as MatchingCategoryId}
        categoryChosen
        hasSeekerPoint
        loading
        loadTask={task}
      />,
    );
    expect(screen.getByRole("progressbar", { name: "Finding nearest museum" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(task.signal.aborted).toBe(true);
  });

  it("falls back to the spinner text without a task", () => {
    renderMatching(
      <MatchingHudBody
        {...baseProps}
        categoryId={"museum" as MatchingCategoryId}
        categoryChosen
        hasSeekerPoint
        loading
      />,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
