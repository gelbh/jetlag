import { UnstyledButton } from "@mantine/core";
import {
  BuildingsIcon,
  type IconProps,
  MapPinAreaIcon,
  SquaresFourIcon,
  TrainIcon,
  TreeIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import { type ComponentType, createElement, useState } from "react";
import { HudMatchingIcon } from "@/components/map/icons/ToolIcons";
import { AskCatalogRail } from "@/components/tools/ask/AskCatalogRail";
import { AskHudPanel } from "@/components/tools/ask/AskHudPanel";
import { AskToolQuestionHeader } from "@/components/tools/ask/AskToolQuestionHeader";
import { BinaryAnswerPicker } from "@/components/tools/shared/answers/BinaryAnswerPicker";
import { yesNoAnswerOptions } from "@/components/tools/shared/answers/binaryAnswerOptions";
import { AnchorControls } from "@/components/tools/shared/controls/AnchorControls";
import { QuestionTruthReferenceHint } from "@/components/tools/shared/QuestionTruthReferenceHint";
import { AnchorOutsidePlayAreaNotice } from "@/components/tools/shared/readout/AnchorOutsidePlayAreaNotice";
import { AskInlineError } from "@/components/tools/shared/readout/AskInlineError";
import { CatalogExhaustedMessage } from "@/components/tools/shared/readout/CatalogExhaustedMessage";
import { ErrorWithRetry } from "@/components/tools/shared/readout/ErrorWithRetry";
import { LoadingReadout } from "@/components/tools/shared/readout/LoadingReadout";
import { ProvisionalBadge } from "@/components/tools/shared/readout/ProvisionalBadge";
import { ResolvedReadout } from "@/components/tools/shared/readout/ResolvedReadout";
import {
  askInsetSurfaceStyle,
  filterChipStyles,
  filterChipTrackStyle,
} from "@/components/ui/entry/entryChrome";
import { LoadProgress } from "@/components/ui/feedback/LoadProgress";
import { type DistanceUnit, formatDistance } from "@/domain/map/distance";
import {
  isMatchingCategoryAvailable,
  isMatchingCategoryEnabled,
  MATCHING_CATEGORIES,
  MATCHING_CATEGORY_GROUPS,
  type MatchingAnswer,
  type MatchingCategoryDefinition,
  type MatchingCategoryGroupId,
  type MatchingCategoryId,
  matchingQuestionFor,
} from "@/domain/questions";
import type { LoadTask } from "@/services/core/progress/loadTask";
import { matchingEmptyPlayAreaMessage, matchingFeatureCountLabel } from "@/services/geo/matching";
import { matchingCategoryIcon } from "./matchingCategoryIcons";

type GroupFilter = "all" | MatchingCategoryGroupId;

const GROUP_CHIP_LABEL: Record<MatchingCategoryGroupId, string> = {
  transit: "Transit",
  administrative_divisions: "Admin",
  natural: "Natural",
  places_of_interest: "Places",
  public_utilities: "Utilities",
};

const GROUP_CHIP_ICON: Record<GroupFilter, ComponentType<IconProps>> = {
  all: SquaresFourIcon,
  transit: TrainIcon,
  administrative_divisions: BuildingsIcon,
  natural: TreeIcon,
  places_of_interest: MapPinAreaIcon,
  public_utilities: WrenchIcon,
};

const MATCHING_QUESTION_INTRO = {
  prompt: "Is your nearest [place] the same as my nearest [place]?",
  ruleSummary:
    "Pick a category below. Yes means you both share the same nearest place of that type.",
};

export type MatchingHudBodyProps = {
  distanceUnit: DistanceUnit;
  categoryId: MatchingCategoryId | null;
  categoryChosen: boolean;
  usedCategoryIds: ReadonlySet<MatchingCategoryId>;
  unavailableCategoryIds?: ReadonlySet<MatchingCategoryId>;
  catalogNotice?: string | null;
  catalogProbeError?: string | null;
  onCatalogProbeRetry?: () => void;
  catalogCategories?: readonly MatchingCategoryDefinition[];
  hasSeekerPoint: boolean;
  usesContainmentMatching: boolean;
  nearestFeatureName: string | null;
  distanceMeters: number | null;
  featureCount: number | null;
  inPlayAreaFeatureCount: number | null;
  nearestOutsidePlayArea: boolean;
  anchorOutsidePlayArea?: boolean;
  nullAnswer: boolean;
  loading: boolean;
  /** Live progress for the current resolve; replaces the spinner while running. */
  loadTask?: LoadTask | null;
  /** Background Overpass enrich after a bundled preview. */
  enrichTask?: LoadTask | null;
  nearestProvisional?: boolean;
  gpsLoading: boolean;
  answer: MatchingAnswer | null;
  error?: string | null;
  onCategoryChange: (categoryId: MatchingCategoryId) => void;
  onUseGps: () => void;
  onAnswerChange: (answer: MatchingAnswer) => void;
  awaitHiderAnswer?: boolean;
  costLabel?: string | null;
  toolLabel?: string;
};

export function MatchingHudBody({
  distanceUnit,
  categoryId,
  categoryChosen,
  usedCategoryIds,
  unavailableCategoryIds = new Set<MatchingCategoryId>(),
  catalogNotice = null,
  catalogProbeError = null,
  onCatalogProbeRetry,
  catalogCategories = MATCHING_CATEGORIES,
  hasSeekerPoint,
  usesContainmentMatching,
  nearestFeatureName,
  distanceMeters,
  featureCount,
  inPlayAreaFeatureCount,
  nearestOutsidePlayArea,
  anchorOutsidePlayArea = false,
  nullAnswer,
  loading,
  loadTask = null,
  enrichTask = null,
  nearestProvisional = false,
  gpsLoading,
  answer,
  error = null,
  onCategoryChange,
  onUseGps,
  onAnswerChange,
  awaitHiderAnswer = false,
  costLabel = null,
  toolLabel = "Matching",
}: MatchingHudBodyProps) {
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");

  const catalogForRail = catalogCategories.filter((item) => isMatchingCategoryEnabled(item.id));
  const availableCategories = catalogForRail.filter(
    (item) => !usedCategoryIds.has(item.id) && !unavailableCategoryIds.has(item.id),
  );

  const groupsWithRows = MATCHING_CATEGORY_GROUPS.filter((group) =>
    catalogForRail.some((cat) => cat.groupId === group.id),
  );

  const effectiveFilter: GroupFilter =
    groupFilter === "all" || groupsWithRows.some((group) => group.id === groupFilter)
      ? groupFilter
      : "all";

  const filteredCategories =
    effectiveFilter === "all"
      ? catalogForRail
      : catalogForRail.filter((cat) => cat.groupId === effectiveFilter);

  const catalogRows = MATCHING_CATEGORY_GROUPS.flatMap((group) =>
    filteredCategories
      .filter((cat) => cat.groupId === group.id)
      .map((cat) => {
        const Icon = matchingCategoryIcon(cat.id);
        return {
          id: cat.id,
          label: cat.label,
          groupLabel: effectiveFilter === "all" ? group.label : undefined,
          disabled:
            (usedCategoryIds.has(cat.id) || unavailableCategoryIds.has(cat.id)) &&
            cat.id !== categoryId,
          icon: <Icon size={20} weight="duotone" color="currentColor" aria-hidden />,
        };
      }),
  );

  const category = categoryId ? catalogCategories.find((item) => item.id === categoryId) : null;
  const question = categoryId != null ? matchingQuestionFor(categoryId) : MATCHING_QUESTION_INTRO;
  const categoryIcon = category ? matchingCategoryIcon(category.id) : null;
  const usesLandmassMatching = category?.resolver === "landmass";
  const resolveComplete = nullAnswer || nearestFeatureName !== null;

  const chord: "category" | "resolve" | "answer" = !categoryChosen
    ? "category"
    : !awaitHiderAnswer && resolveComplete && hasSeekerPoint && !loading
      ? "answer"
      : "resolve";

  const loadingMessage = loading
    ? usesContainmentMatching
      ? usesLandmassMatching
        ? "Finding landmass at your anchor…"
        : "Finding division at your anchor…"
      : nearestProvisional && nearestFeatureName
        ? "Confirming nearest feature…"
        : "Finding nearest feature…"
    : null;

  const featureCountLabel =
    featureCount !== null && inPlayAreaFeatureCount !== null
      ? matchingFeatureCountLabel(
          featureCount,
          inPlayAreaFeatureCount,
          usesContainmentMatching,
          usesLandmassMatching,
        )
      : undefined;

  const nearestFeatureSummary = nearestFeatureName
    ? `${nearestFeatureName}${
        !usesContainmentMatching && distanceMeters !== null && !nearestProvisional
          ? ` · ${formatDistance(distanceMeters, distanceUnit)} from you`
          : ""
      }${nearestOutsidePlayArea ? " · outside play area" : ""}`
    : null;

  const filterOptions: { value: GroupFilter; label: string }[] = [
    { value: "all", label: "All" },
    ...groupsWithRows.map((group) => ({
      value: group.id as GroupFilter,
      label: GROUP_CHIP_LABEL[group.id],
    })),
  ];

  return (
    <div data-testid="matching-hud-body" className="ask-hud-mode-body flex w-full flex-col gap-2">
      <AskToolQuestionHeader
        toolLabel={toolLabel}
        costLabel={costLabel}
        icon={<HudMatchingIcon width={22} height={22} />}
        prompt={question.prompt}
        ruleSummary={question.ruleSummary}
        mantine={true}
      />
      {anchorOutsidePlayArea ? <AnchorOutsidePlayAreaNotice /> : null}

      {chord === "category" ? (
        <div className="space-y-2">
          {awaitHiderAnswer ? <QuestionTruthReferenceHint /> : null}
          {catalogProbeError && onCatalogProbeRetry ? (
            <ErrorWithRetry error={catalogProbeError} onRetry={onCatalogProbeRetry} />
          ) : catalogNotice ? (
            <ResolvedReadout variant="warning">{catalogNotice}</ResolvedReadout>
          ) : null}
          {availableCategories.length === 0 && !catalogProbeError ? (
            <AskHudPanel className="p-3">
              <CatalogExhaustedMessage message="Every match category has already been used on this map." />
            </AskHudPanel>
          ) : null}
          <div
            role="tablist"
            aria-label="Filter match categories"
            className="jl-scroll"
            style={filterChipTrackStyle}
          >
            {filterOptions.map((option) => {
              const selected = effectiveFilter === option.value;
              const Icon = GROUP_CHIP_ICON[option.value];
              return (
                <UnstyledButton
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setGroupFilter(option.value)}
                  styles={filterChipStyles(selected)}
                >
                  <Icon size={14} weight={selected ? "fill" : "regular"} aria-hidden />
                  {option.label}
                </UnstyledButton>
              );
            })}
          </div>
          <AskCatalogRail
            rows={catalogRows}
            selectedId={categoryChosen ? categoryId : null}
            onSelect={(id) => {
              if (!isMatchingCategoryAvailable(id as MatchingCategoryId)) {
                return;
              }
              onCategoryChange(id as MatchingCategoryId);
            }}
            aria-label="Match category"
            hint=""
            columns={2}
          />
        </div>
      ) : null}

      {chord === "resolve" ? (
        <div className="pointer-events-auto space-y-3 p-3" style={askInsetSurfaceStyle}>
          {category ? (
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden
                className="inline-flex shrink-0 items-center justify-center"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: "oklch(from var(--color-flag) l c h / 0.14)",
                  color: "var(--color-flag)",
                }}
              >
                {categoryIcon ? createElement(categoryIcon, { size: 18, weight: "duotone" }) : null}
              </span>
              <div className="min-w-0">
                <p
                  className="m-0 text-xs font-semibold"
                  style={{ color: "var(--color-field-ink-muted)" }}
                >
                  Category
                </p>
                <p className="m-0 truncate text-sm font-semibold text-field-ink">
                  {category.label}
                </p>
              </div>
            </div>
          ) : null}
          <AnchorControls gpsLoading={gpsLoading} hasAnchor={hasSeekerPoint} onUseGps={onUseGps} />
          {loadingMessage !== null ? (
            <LoadingReadout task={loadTask}>{loadingMessage}</LoadingReadout>
          ) : enrichTask ? (
            <LoadProgress task={enrichTask} variant="compact" />
          ) : null}
          {nullAnswer && categoryId ? (
            <ResolvedReadout variant="warning">
              {matchingEmptyPlayAreaMessage(categoryId)}
            </ResolvedReadout>
          ) : nearestFeatureSummary ? (
            <div
              style={{
                borderRadius: 12,
                padding: "0.65rem 0.75rem",
                backgroundColor: "oklch(from var(--color-field-ink) l c h / 0.05)",
                border: "0.33px solid oklch(from var(--color-field-ink) l c h / 0.1)",
              }}
            >
              <ResolvedReadout caption={featureCountLabel}>
                <span className="inline-flex flex-wrap items-center">
                  {nearestFeatureSummary}
                  {nearestProvisional ? <ProvisionalBadge /> : null}
                </span>
              </ResolvedReadout>
            </div>
          ) : !loading && hasSeekerPoint ? (
            <ResolvedReadout variant="dim">Looking up the nearest feature…</ResolvedReadout>
          ) : !hasSeekerPoint ? (
            <ResolvedReadout variant="dim">Tap the map to set your anchor.</ResolvedReadout>
          ) : null}
          {error ? <AskInlineError message={error} /> : null}
        </div>
      ) : null}

      {chord === "answer" ? (
        <div className="pointer-events-auto space-y-3 p-3" style={askInsetSurfaceStyle}>
          {category ? (
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden
                className="inline-flex shrink-0 items-center justify-center"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: "oklch(from var(--color-flag) l c h / 0.14)",
                  color: "var(--color-flag)",
                }}
              >
                {categoryIcon ? createElement(categoryIcon, { size: 18, weight: "duotone" }) : null}
              </span>
              <div className="min-w-0">
                <p
                  className="m-0 text-xs font-semibold"
                  style={{ color: "var(--color-field-ink-muted)" }}
                >
                  Category
                </p>
                <p className="m-0 truncate text-sm font-semibold text-field-ink">
                  {category.label}
                </p>
              </div>
            </div>
          ) : null}
          {nearestFeatureSummary ? (
            <div
              style={{
                borderRadius: 12,
                padding: "0.65rem 0.75rem",
                backgroundColor: "oklch(from var(--color-field-ink) l c h / 0.05)",
                border: "0.33px solid oklch(from var(--color-field-ink) l c h / 0.1)",
              }}
            >
              <ResolvedReadout caption={featureCountLabel}>{nearestFeatureSummary}</ResolvedReadout>
            </div>
          ) : null}
          <BinaryAnswerPicker
            value={answer}
            onChange={onAnswerChange}
            options={yesNoAnswerOptions}
            label=""
          />
        </div>
      ) : null}
    </div>
  );
}
