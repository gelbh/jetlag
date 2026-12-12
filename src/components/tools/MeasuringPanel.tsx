import { type RefObject } from "react";
import type { LoadTask } from "@/services/core/progress/loadTask";
import type { SeaLevelEdgeCase } from "../../domain/geometry/measuring/seaLevel";
import { type DistanceUnit } from "../../domain/map/distance";
import {
  BASE_MEASURING_CATALOG,
  type MeasuringAnswer,
  type MeasuringCatalogOption,
  type MeasuringFromKind,
  type MeasuringLocationCategory,
  type MeasuringSubject,
  type MeasuringTargetMode,
  measuringSupportsSearch,
  measuringTargetKind,
  measuringTargetLabel,
} from "../../domain/questions";
import type { SessionRulesInput } from "../../domain/session/rules";
import { useToolWizard } from "../../hooks/wizard/useToolWizard";
import { type GeocodedPlace, GeocodedPlaceLeading } from "../../services/geo/geocoding";
import { SearchResultsList } from "./shared/controls/SearchResultsList";
import { MeasuringAnchorStep } from "./shared/measuring/MeasuringAnchorStep";
import { MeasuringSourceStep } from "./shared/measuring/MeasuringSourceStep";
import {
  MeasuringAnswerSection,
  MeasuringTargetSection,
} from "./shared/measuring/MeasuringTargetStep";
import {
  anchorResolveLoadingMessage,
  type MeasuringSearchRole,
  measuringUsesDebouncedSeekerResolve,
} from "./shared/measuring/measuringPanelUtils";
import { ToolPanelShell } from "./shared/panels/ToolPanelShell";
import { ToolSection } from "./shared/panels/ToolSection";
import { QuestionTruthReferenceHint } from "./shared/QuestionTruthReferenceHint";
import { ErrorWithRetry } from "./shared/readout/ErrorWithRetry";
import { ResolvedReadout } from "./shared/readout/ResolvedReadout";
import { MEASURING_WIZARD } from "./shared/wizard/toolStepUtils";
import { toolWizardPhasePrimaryNav, toolWizardSwipeNext } from "./shared/wizard/toolWizardGuards";
import { WizardPanelFrame } from "./shared/wizard/WizardPanelFrame";
import { WizardSwipeSurface } from "./shared/wizard/WizardSwipeSurface";

export type MeasuringPanelModel = {
  distanceUnit: DistanceUnit;
  optionChosen: boolean;
  measureFrom: MeasuringFromKind;
  session?: SessionRulesInput;
  usesAllPlacesInArea: boolean;
  usedMeasuringFromKinds: ReadonlySet<MeasuringFromKind>;
  unavailableMeasuringFromKinds?: ReadonlySet<MeasuringFromKind>;
  catalogNotice?: string | null;
  catalogProbeError?: string | null;
  onCatalogProbeRetry?: () => void;
  catalogOptions?: readonly MeasuringCatalogOption[];
  anchorLat?: number | null;
  anchorLng?: number | null;
  subject: MeasuringSubject;
  targetMode: MeasuringTargetMode;
  anchorAltitudeMeters: number | null;
  hasSeekerPoint: boolean;
  hasTargetPoint: boolean;
  seekerPlaceName: string | null;
  targetPlaceName: string | null;
  distanceMeters: number | null;
  loading: boolean;
  loadTask?: LoadTask | null;
  gpsLoading: boolean;
  searchQuery: string;
  searchResults: GeocodedPlace[];
  searchLoading: boolean;
  searchRole: MeasuringSearchRole;
  answer: MeasuringAnswer | null;
  seaLevelEdgeCase?: SeaLevelEdgeCase | null;
  seaLevelNote?: string | null;
  error?: string | null;
  onMeasureFromChange: (kind: MeasuringFromKind) => void;
  onTargetModeChange: (mode: MeasuringTargetMode) => void;
  onSearchQueryChange: (value: string) => void;
  onSearchSubmit: (role: MeasuringSearchRole) => void;
  onSearchResultSelect: (place: GeocodedPlace, role: MeasuringSearchRole) => void;
  onUseGps: () => void;
  onFindCoastline: () => void;
  onRetrySeaLevel: () => void;
  onFindLinearFeature: () => void;
  onFindNearest: () => void;
  onAnswerChange: (answer: MeasuringAnswer) => void;
  onCommit: () => void;
  awaitHiderAnswer?: boolean;
  costLabel?: string;
  isSubmitting?: boolean;
  wizardStepRef?: RefObject<string>;
};

export type MeasuringPanelProps = {
  model: MeasuringPanelModel;
};

export function MeasuringPanel({ model }: MeasuringPanelProps) {
  const {
    distanceUnit,
    optionChosen,
    measureFrom,
    session,
    usesAllPlacesInArea,
    usedMeasuringFromKinds,
    unavailableMeasuringFromKinds = new Set<MeasuringFromKind>(),
    catalogNotice = null,
    catalogProbeError = null,
    onCatalogProbeRetry,
    catalogOptions,
    anchorLat = null,
    anchorLng = null,
    subject,
    targetMode,
    anchorAltitudeMeters,
    hasSeekerPoint,
    hasTargetPoint,
    seekerPlaceName,
    targetPlaceName,
    distanceMeters,
    loading,
    loadTask = null,
    gpsLoading,
    searchQuery,
    searchResults,
    searchLoading,
    searchRole,
    answer,
    seaLevelEdgeCase = null,
    error,
    onMeasureFromChange,
    onTargetModeChange,
    onSearchQueryChange,
    onSearchSubmit,
    onSearchResultSelect,
    onUseGps,
    onFindCoastline,
    onRetrySeaLevel,
    onFindLinearFeature,
    onFindNearest,
    onAnswerChange,
    onCommit,
    awaitHiderAnswer = false,
    costLabel = "D3P1",
    isSubmitting = false,
    wizardStepRef,
  } = model;
  const { phaseId, stepId, phaseIndex, phaseCount, configureIndex, goNext, goBack, Stepper } =
    useToolWizard(MEASURING_WIZARD, {
      wizardStepRef,
      awaitHiderAnswer,
      toolCommitLabel: awaitHiderAnswer ? `Send to hiders (${costLabel})` : "Add measure question",
      isSubmitting,
    });

  const locationCategory: MeasuringLocationCategory | undefined =
    subject === "location" ? (measureFrom as MeasuringLocationCategory) : undefined;
  const targetLabel = measuringTargetLabel(subject, locationCategory, session);
  const targetKind = measuringTargetKind(measureFrom, session);
  const isCoastline = targetKind === "coastline";
  const isSeaLevel = targetKind === "sea_level";
  const allowsSearch = measuringSupportsSearch(measureFrom, session);
  const measureCatalog = catalogOptions ?? BASE_MEASURING_CATALOG;
  const hasAvailableMeasureOptions = measureCatalog.some(
    (option) =>
      !usedMeasuringFromKinds.has(option.id) && !unavailableMeasuringFromKinds.has(option.id),
  );

  const needsAutoResolve = measuringUsesDebouncedSeekerResolve(subject, measureFrom, session);
  const anchorLoadingMessage = anchorResolveLoadingMessage(
    subject,
    measureFrom,
    locationCategory,
    session,
  );
  const canAdvanceFromAnchor =
    hasSeekerPoint && (!optionChosen || !needsAutoResolve || (hasTargetPoint && !loading));
  const canAdvanceFromTarget = hasTargetPoint;
  const canPreviewAnswer =
    hasAvailableMeasureOptions && hasSeekerPoint && hasTargetPoint && distanceMeters !== null;

  const canGoNext =
    (phaseId === "place" && canAdvanceFromAnchor) ||
    (phaseId === "configure" &&
      stepId === "source" &&
      optionChosen &&
      hasAvailableMeasureOptions) ||
    (phaseId === "configure" && stepId === "target" && canAdvanceFromTarget);
  const canCommit =
    hasAvailableMeasureOptions &&
    hasSeekerPoint &&
    hasTargetPoint &&
    (awaitHiderAnswer || answer !== null) &&
    !isSubmitting;
  const canSwipeNext = toolWizardSwipeNext(canGoNext, phaseIndex, phaseCount);
  const showMeasuringAnswer = canPreviewAnswer && (stepId === "target" || phaseId === "ask");

  const panelBody = (
    <>
      {phaseId === "configure" && stepId === "source" ? (
        <>
          {awaitHiderAnswer ? <QuestionTruthReferenceHint /> : null}
          {catalogProbeError && onCatalogProbeRetry ? (
            <ErrorWithRetry error={catalogProbeError} onRetry={onCatalogProbeRetry} />
          ) : catalogNotice ? (
            <ResolvedReadout variant="warning">{catalogNotice}</ResolvedReadout>
          ) : null}
          <MeasuringSourceStep
            measureFrom={measureFrom}
            optionChosen={optionChosen}
            usedMeasuringFromKinds={usedMeasuringFromKinds}
            unavailableMeasuringFromKinds={unavailableMeasuringFromKinds}
            catalogOptions={catalogOptions}
            subject={subject}
            locationCategory={locationCategory}
            session={session}
            onMeasureFromChange={onMeasureFromChange}
            hideExhaustedMessage={Boolean(catalogProbeError)}
          />
        </>
      ) : null}

      {phaseId === "place" ? (
        <MeasuringAnchorStep
          hasSeekerPoint={hasSeekerPoint}
          gpsLoading={gpsLoading}
          seekerPlaceName={seekerPlaceName}
          anchorLat={anchorLat}
          anchorLng={anchorLng}
          loading={loading}
          anchorLoadingMessage={anchorLoadingMessage}
          allowsSearch={allowsSearch}
          searchQuery={searchQuery}
          searchLoading={searchLoading}
          onUseGps={onUseGps}
          onSearchQueryChange={onSearchQueryChange}
          onSearchSubmit={() => onSearchSubmit("seeker")}
        />
      ) : null}

      {phaseId === "configure" && stepId === "target" ? (
        <ToolSection first compact status="active">
          <MeasuringTargetSection
            subject={subject}
            measureFrom={measureFrom}
            locationCategory={locationCategory}
            usesAllPlacesInArea={usesAllPlacesInArea}
            targetMode={targetMode}
            hasSeekerPoint={hasSeekerPoint}
            hasTargetPoint={hasTargetPoint}
            targetPlaceName={targetPlaceName}
            distanceMeters={distanceMeters}
            anchorAltitudeMeters={anchorAltitudeMeters}
            loading={loading}
            loadTask={loadTask}
            searchQuery={searchQuery}
            searchLoading={searchLoading}
            distanceUnit={distanceUnit}
            error={error}
            session={session}
            anchorLoadingMessage={anchorLoadingMessage}
            onTargetModeChange={onTargetModeChange}
            onSearchQueryChange={onSearchQueryChange}
            onSearchSubmit={() => onSearchSubmit("target")}
            onFindCoastline={onFindCoastline}
            onRetrySeaLevel={onRetrySeaLevel}
            onFindLinearFeature={onFindLinearFeature}
            onFindNearest={onFindNearest}
          />
        </ToolSection>
      ) : null}

      {showMeasuringAnswer ? (
        <MeasuringAnswerSection
          step={stepId}
          part="readout"
          isSeaLevel={isSeaLevel}
          isCoastline={isCoastline}
          hasTargetPoint={hasTargetPoint}
          distanceMeters={distanceMeters}
          targetPlaceName={targetPlaceName}
          targetLabel={targetLabel}
          distanceUnit={distanceUnit}
          awaitHiderAnswer={awaitHiderAnswer}
          costLabel={costLabel}
          isSubmitting={isSubmitting}
          hasAvailableMeasureOptions={hasAvailableMeasureOptions}
          hasSeekerPoint={hasSeekerPoint}
          answer={answer}
          seaLevelEdgeCase={seaLevelEdgeCase}
          onAnswerChange={onAnswerChange}
          onCommit={onCommit}
        />
      ) : null}

      {allowsSearch && searchResults.length > 0 && phaseId !== "ask" ? (
        <div className="jl-scroll jl-wizard-search-results">
          <SearchResultsList
            results={searchResults}
            onSelect={(place) => onSearchResultSelect(place, searchRole)}
            renderLeading={(place) => <GeocodedPlaceLeading category={place.placeCategory} />}
          />
        </div>
      ) : null}
    </>
  );

  const answerFooter = showMeasuringAnswer ? (
    <MeasuringAnswerSection
      step={stepId}
      part="actions"
      isSeaLevel={isSeaLevel}
      isCoastline={isCoastline}
      hasTargetPoint={hasTargetPoint}
      distanceMeters={distanceMeters}
      targetPlaceName={targetPlaceName}
      targetLabel={targetLabel}
      distanceUnit={distanceUnit}
      awaitHiderAnswer={awaitHiderAnswer}
      costLabel={costLabel}
      isSubmitting={isSubmitting}
      hasAvailableMeasureOptions={hasAvailableMeasureOptions}
      hasSeekerPoint={hasSeekerPoint}
      answer={answer}
      seaLevelEdgeCase={seaLevelEdgeCase}
      onAnswerChange={onAnswerChange}
      onCommit={onCommit}
    />
  ) : undefined;

  return (
    <ToolPanelShell
      toolId="measuring"
      fillHeight
      stepper={
        <Stepper
          nav={{
            canGoBack: phaseIndex > 0 || (phaseId === "configure" && configureIndex > 0),
            onBack: goBack,
            ...toolWizardPhasePrimaryNav({
              phaseId,
              goNext,
              onCommit,
              canGoNext,
              canCommit,
            }),
          }}
        />
      }
    >
      <WizardPanelFrame scrollable stickyFooter={answerFooter} error={error}>
        <WizardSwipeSurface
          stepId={stepId}
          stepIndex={phaseIndex}
          canGoBack={phaseIndex > 0}
          canGoNext={canSwipeNext}
          onBack={goBack}
          onNext={goNext}
        >
          {panelBody}
        </WizardSwipeSurface>
      </WizardPanelFrame>
    </ToolPanelShell>
  );
}
