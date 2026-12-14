import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OracleAskReceipt } from "@/components/session/castle-siege/OracleAskReceipt";
import { MeasuringHudBody } from "@/components/tools/ask/measuring/MeasuringHudBody";
import {
  MeasuringMapPlacementChrome,
  type MeasuringMapPlacementPhase,
} from "@/components/tools/ask/measuring/MeasuringMapPlacementChrome";
import { QuestionPreviewSheet } from "@/components/tools/shared/controls/QuestionPreviewSheet";
import { SearchResultsList } from "@/components/tools/shared/controls/SearchResultsList";
import { MeasuringTargetSection } from "@/components/tools/shared/measuring/MeasuringTargetStep";
import { anchorResolveLoadingMessage } from "@/components/tools/shared/measuring/measuringPanelUtils";
import { mapChromeSurfaceStyles } from "@/components/ui/entry/entryChrome";
import type { AskHudReadiness } from "@/domain/ask/askHudModes";
import { isActive } from "../../domain/map/annotations";
import { coalesceAskChromeError } from "../../domain/map/tools/coalesceAskChromeError";
import { isSeekerAnchorOutsidePlayArea } from "../../domain/map/tools/isSeekerAnchorOutsidePlayArea";
import {
  type MeasuringFromKind,
  measuringFromKind,
  measuringFromKindUseCount,
  measuringFromKindUseCountFromPending,
  measuringQuestionFor,
  measuringSupportsSearch,
  measuringTargetLabel,
  questionCostBreakdown,
} from "../../domain/questions";
import type { CastleSiegeOracleReceipt } from "../../domain/session/castleSiege/oracleAskReceipt";
import { resolveAskPath } from "../../domain/session/castleSiege/resolveAskPath";
import { sessionCustomContentFromRules } from "../../domain/session/catalog/sessionCustomCatalog";
import { firstUnusedCatalogOption } from "../../domain/session/tools/toolSessionOptions";
import { GeocodedPlaceLeading } from "../../services/geo/geocoding";
import { adminBorderKindAvailability } from "../../services/geo/overpass/adminDivisionAvailability";
import { retryAdminDivisionProbe } from "../../services/session/map/gameAreaPreload";
import { useAutoPlacementGps } from "./framework/useAutoPlacementGps";
import { useToolPreset } from "./framework/useToolPreset";
import { useToolSession } from "./framework/useToolSession";
import { measuringCommitReady } from "./measuring/helpers";
import { MeasuringToolPanel } from "./measuring/MeasuringToolPanel";
import type { UseMeasuringToolParams } from "./measuring/types";
import { useMeasuringAnchorLoaders } from "./measuring/useMeasuringAnchorLoaders";
import { useMeasuringCommit } from "./measuring/useMeasuringCommit";
import { useMeasuringDraftState } from "./measuring/useMeasuringDraftState";
import { useMeasuringInteractions } from "./measuring/useMeasuringInteractions";
import {
  useHasMeasuringTarget,
  useMeasuringPlacementCrosshair,
  useMeasuringPreviews,
  useMeasuringPublishSignature,
} from "./measuring/useMeasuringPreviews";
import { useToolSessionOptions } from "./useToolSessionOptions";

export type { UseMeasuringToolParams } from "./measuring/types";

interface MeasuringSessionConfig {
  ready: true;
}

export function useMeasuringTool({
  active,
  annotations,
  pendingQuestions = [],
  gameArea,
  createAnnotation,
  awaitHiderAnswer = false,
  submitPendingQuestion,
  sessionId,
  senderUid,
  sessionRules,
  distanceUnit,
  finishPlacement,
  gpsLoading,
  gpsError,
  mapError,
  setMapError,
  refreshGps,
  ensurePointInGameArea,
  canSubmitQuestion = true,
  sessionMode = null,
  defenderTeamId = null,
  callOracleAsk,
}: UseMeasuringToolParams) {
  const activeAnnotations = useMemo(() => annotations.filter(isActive), [annotations]);
  const draft = useMeasuringDraftState(annotations, pendingQuestions, sessionRules);
  const previews = useMeasuringPreviews(gameArea, draft);
  const submittingRef = useRef(false);
  const [oracleReceipt, setOracleReceipt] = useState<Extract<
    CastleSiegeOracleReceipt,
    { kind: "measuring" }
  > | null>(null);
  const oraclePath = resolveAskPath(sessionMode) === "oracle";
  const effectiveAwaitHider = oraclePath ? false : awaitHiderAnswer;

  useEffect(() => {
    if (!active) {
      setOracleReceipt(null);
    }
  }, [active]);

  const finishPlacementAndClearOracle = useCallback(() => {
    setOracleReceipt(null);
    finishPlacement();
  }, [finishPlacement]);

  const loaders = useMeasuringAnchorLoaders({
    active,
    gameArea,
    sessionRules,
    annotations: activeAnnotations,
    setMapError,
    draft,
  });

  const interactions = useMeasuringInteractions({
    active,
    gameArea,
    refreshGps,
    ensurePointInGameArea,
    draft,
    loaders,
    submittingRef,
  });

  const { commit: commitMeasuring, performCommit } = useMeasuringCommit({
    annotations,
    pendingQuestions,
    createAnnotation,
    awaitHiderAnswer: effectiveAwaitHider,
    submitPendingQuestion: oraclePath ? undefined : submitPendingQuestion,
    sessionId,
    senderUid,
    finishPlacement: finishPlacementAndClearOracle,
    canSubmitQuestion,
    draft,
    previews,
    sessionMode,
    defenderTeamId,
    callOracleAsk,
    oracleReceipt,
    onOracleReceipt: setOracleReceipt,
  });

  const commitRef = useRef(commitMeasuring);
  const performCommitRef = useRef(performCommit);

  useEffect(() => {
    commitRef.current = commitMeasuring;
  }, [commitMeasuring]);

  useEffect(() => {
    performCommitRef.current = performCommit;
  }, [performCommit]);

  const session = useToolSession<MeasuringSessionConfig>({
    toolId: "measuring",
    createInitialConfig: () => ({ ready: true }),
    onSubmit: async () => {
      await commitRef.current();
    },
  });
  useEffect(() => {
    submittingRef.current = session.phase === "submitting";
  }, [session.phase]);

  useToolSessionOptions({
    active: active && draft.measuringOptionChosen,
    usedOptions: draft.usedMeasuringFromKindsSet,
    currentOption: measuringFromKind(draft.measuringSubject, draft.measuringLocationCategory),
    isAvailable: (_usedOptions, currentOption) =>
      adminBorderKindAvailability(currentOption, draft.adminDivisionCounts, draft.regionPackId),
    pickNext: (usedOptions) =>
      firstUnusedCatalogOption<MeasuringFromKind>(draft.measuringCatalog, usedOptions),
    onUnavailable: loaders.handleUnavailableMeasuringOption,
  });

  useToolPreset("measuring", active, (key) => {
    if (typeof key === "string") loaders.handleMeasureFromChange(key as MeasuringFromKind);
  });

  const hasMeasuringTarget = useHasMeasuringTarget(draft);
  const placementCrosshair = useMeasuringPlacementCrosshair(active, draft);
  const publishSignature = useMeasuringPublishSignature(draft, previews, placementCrosshair);

  const measuringSeekerPoint = draft.measuringSeekerPoint;
  const measuringOptionChosen = draft.measuringOptionChosen;
  const setWizardStep = draft.setWizardStep;

  // Drive map-click routing without mounting MeasuringPanel wizard.
  useEffect(() => {
    if (!measuringSeekerPoint) {
      setWizardStep("place");
      return;
    }
    if (!measuringOptionChosen) {
      setWizardStep("source");
      return;
    }
    if (!hasMeasuringTarget) {
      setWizardStep("target");
      return;
    }
    setWizardStep("ask");
  }, [hasMeasuringTarget, measuringOptionChosen, measuringSeekerPoint, setWizardStep]);

  const questionCost = useMemo(() => {
    const useCount = Math.max(
      measuringFromKindUseCount(activeAnnotations, draft.measureFromKind),
      measuringFromKindUseCountFromPending(pendingQuestions, draft.measureFromKind),
    );
    return questionCostBreakdown("D3P1", useCount);
  }, [activeAnnotations, draft.measureFromKind, pendingQuestions]);

  const commit = () => session.submit();

  const handleAdminDivisionProbeRetry = useCallback(() => {
    const content = sessionRules ? sessionCustomContentFromRules(sessionRules) : undefined;
    void retryAdminDivisionProbe(
      gameArea,
      content?.customMatchingAreas,
      sessionRules?.regionPackId,
    );
  }, [gameArea, sessionRules]);

  const panel = (
    <MeasuringToolPanel
      distanceUnit={distanceUnit}
      awaitHiderAnswer={effectiveAwaitHider}
      gpsLoading={gpsLoading}
      gpsError={gpsError}
      mapError={mapError}
      isSubmitting={session.isBusy}
      costLabel={questionCost.label}
      hasMeasuringTarget={hasMeasuringTarget}
      draft={draft}
      loaders={loaders}
      onCommit={() => void commit()}
      onPreviewConfirm={() =>
        void session.runAction(async () => {
          await performCommitRef.current();
        })
      }
      handleGps={interactions.handleGps}
      handleSearch={interactions.handleSearch}
      applySearchResult={interactions.applySearchResult}
      loadNearest={interactions.loadNearest}
      onCatalogProbeRetry={draft.catalogProbeError ? handleAdminDivisionProbeRetry : undefined}
    />
  );

  const readiness: AskHudReadiness = {
    surface: "measuring",
    placementReady: draft.measuringSeekerPoint !== null,
    configureReady: draft.measuringOptionChosen,
    resolveReady: hasMeasuringTarget,
    answerReady: oraclePath || effectiveAwaitHider || draft.measuringAnswer !== null,
    awaitHiderAnswer: effectiveAwaitHider,
    isSubmitting: session.isBusy,
    viewOnly: !canSubmitQuestion,
    resolving: draft.measuringLoading && draft.measuringSeekerPoint !== null,
  };

  const mapFirstEligible = draft.measuringOptionChosen;

  const measureFromKey = measuringFromKind(draft.measuringSubject, draft.measuringLocationCategory);
  const placementGeo = useAutoPlacementGps({
    eligible: mapFirstEligible,
    entryKey: measureFromKey,
    hasPoint: draft.measuringSeekerPoint !== null,
    requestGps: interactions.handleGps,
  });

  const mapPlacementActive = Boolean(mapFirstEligible);
  const anchorOutsidePlayArea = isSeekerAnchorOutsidePlayArea(draft.measuringSeekerPoint, gameArea);
  const placementError = coalesceAskChromeError(
    mapError,
    draft.measuringError,
    draft.measuringSeekerPoint === null ? gpsError : null,
  );

  const resolveComplete = hasMeasuringTarget && draft.measuringDistanceMeters !== null;

  let placementPhase: MeasuringMapPlacementPhase;
  if (draft.measuringSeekerPoint !== null && resolveComplete && !draft.measuringLoading) {
    placementPhase = "answer";
  } else if (draft.measuringSeekerPoint !== null && (draft.measuringLoading || !resolveComplete)) {
    placementPhase = "resolving";
  } else if (draft.measuringSeekerPoint === null && gpsLoading) {
    placementPhase = "locating";
  } else if (draft.measuringSeekerPoint === null && placementError) {
    placementPhase = "failed";
  } else if (
    draft.measuringSeekerPoint === null &&
    (placementGeo === "prompt" || placementGeo === "denied" || placementGeo === "unavailable")
  ) {
    placementPhase = placementGeo === "prompt" ? "needs_permission" : "failed";
  } else {
    placementPhase = "locating";
  }

  const sessionForResolve = sessionRules ?? { gameSize: "medium" as const };
  const question = measuringQuestionFor(
    draft.measuringSubject,
    draft.measuringSubject === "location" ? draft.measuringLocationCategory : undefined,
    sessionForResolve,
  );
  const configureLabel = measuringTargetLabel(
    draft.measuringSubject,
    draft.measuringSubject === "location" ? draft.measuringLocationCategory : undefined,
    sessionForResolve,
  );

  const reopenCatalog = () => {
    draft.reopenCatalog();
  };

  const canCommitMeasuring =
    draft.measuringSeekerPoint !== null &&
    hasMeasuringTarget &&
    draft.measuringOptionChosen &&
    (oraclePath || effectiveAwaitHider || draft.measuringAnswer !== null) &&
    canSubmitQuestion &&
    !session.isBusy &&
    !(oraclePath && oracleReceipt) &&
    measuringCommitReady({
      measuringSubject: draft.measuringSubject,
      measuringLoading: draft.measuringLoading,
      resolvedCoastSegmentsLength: previews.resolvedCoastSegments.length,
    });

  const oracleReceiptBody = oracleReceipt ? (
    <OracleAskReceipt
      receipt={oracleReceipt}
      busy={session.isBusy}
      onConfirmSend={() => void commit()}
      onCancel={() => setOracleReceipt(null)}
    />
  ) : null;

  const locationCategory =
    draft.measuringSubject === "location" ? draft.measuringLocationCategory : undefined;
  const allowsSearch = measuringSupportsSearch(measureFromKey, sessionForResolve);
  const statusTitle =
    placementPhase === "locating"
      ? "Getting your location"
      : placementPhase === "resolving"
        ? hasMeasuringTarget
          ? "Target found"
          : "Finding target"
        : "Ready";
  const statusBody =
    placementPhase === "locating"
      ? "Waiting for GPS…"
      : placementPhase === "resolving"
        ? (draft.measuringTargetPlaceName ??
          anchorResolveLoadingMessage(
            draft.measuringSubject,
            measureFromKey,
            locationCategory,
            draft.sessionRules ?? { gameSize: "medium" },
          ))
        : configureLabel;

  const midSlot =
    draft.measuringSeekerPoint !== null && !resolveComplete && !draft.measuringLoading ? (
      <div
        data-testid="measuring-map-placement-target"
        className="mx-auto w-full max-w-[22rem] max-h-[36dvh] overflow-y-auto"
        style={{
          ...mapChromeSurfaceStyles,
          borderRadius: 14,
          padding: "0.55rem",
          color: "var(--color-field-ink)",
        }}
      >
        <MeasuringTargetSection
          subject={draft.measuringSubject}
          measureFrom={measureFromKey}
          locationCategory={locationCategory}
          usesAllPlacesInArea={draft.usesAllPlacesInArea}
          targetMode={draft.measuringTargetMode}
          hasSeekerPoint={draft.measuringSeekerPoint !== null}
          hasTargetPoint={hasMeasuringTarget}
          targetPlaceName={draft.measuringTargetPlaceName}
          distanceMeters={draft.measuringDistanceMeters}
          anchorAltitudeMeters={draft.measuringAnchorElevationMeters}
          loading={draft.measuringLoading}
          loadTask={draft.measuringLoadTask}
          searchQuery={draft.measuringSearchQuery}
          searchLoading={draft.measuringSearchLoading}
          distanceUnit={distanceUnit}
          error={coalesceAskChromeError(mapError, draft.measuringError, gpsError)}
          anchorLoadingMessage={anchorResolveLoadingMessage(
            draft.measuringSubject,
            measureFromKey,
            locationCategory,
            draft.sessionRules ?? { gameSize: "medium" },
          )}
          session={draft.sessionRules ?? { gameSize: "medium" }}
          onTargetModeChange={loaders.handleTargetModeChange}
          onSearchQueryChange={draft.setMeasuringSearchQuery}
          onSearchSubmit={() => void interactions.handleSearch("target")}
          onFindCoastline={() => {
            if (draft.measuringSeekerPoint) {
              void loaders.loadMeasuringCoastlineAt(draft.measuringSeekerPoint);
            }
          }}
          onRetrySeaLevel={() => {
            if (draft.measuringSeekerPoint) {
              void loaders.loadSeaLevelContextAt(draft.measuringSeekerPoint);
            }
          }}
          onFindLinearFeature={() => {
            if (draft.measuringSeekerPoint) {
              void loaders.loadMeasuringLinearAt(draft.measuringSeekerPoint);
            }
          }}
          onFindNearest={() => void interactions.loadNearest()}
        />
        {allowsSearch && draft.measuringSearchResults.length > 0 ? (
          <div className="mt-2 max-h-32 overflow-y-auto">
            <SearchResultsList
              results={draft.measuringSearchResults}
              onSelect={(place) => interactions.applySearchResult(place, "target")}
              renderLeading={(place) => <GeocodedPlaceLeading category={place.placeCategory} />}
            />
          </div>
        ) : null}
      </div>
    ) : null;

  const hud = {
    readiness,
    costLabel: questionCost.label,
    error: mapPlacementActive
      ? null
      : coalesceAskChromeError(mapError, draft.measuringError, gpsError),
    onCommit: () => void commit(),
    suppressSheet: mapPlacementActive && !oracleReceipt,
    mapOverlay:
      mapPlacementActive && !oracleReceipt ? (
        <MeasuringMapPlacementChrome
          loadTask={draft.measuringLoadTask}
          configureLabel={configureLabel}
          questionPrompt={question.prompt}
          costLabel={questionCost.label}
          phase={placementPhase}
          onUseGps={() => void interactions.handleGps()}
          gpsLoading={gpsLoading}
          error={placementError}
          anchorOutsidePlayArea={anchorOutsidePlayArea}
          awaitHiderAnswer={effectiveAwaitHider}
          answer={draft.measuringAnswer}
          onAnswerChange={(answer) => {
            startTransition(() => draft.setMeasuringAnswer(answer));
          }}
          canCommit={canCommitMeasuring}
          isSubmitting={session.isBusy}
          onCommit={() => void commit()}
          onChangeConfigure={reopenCatalog}
          seekerPlaceName={draft.measuringSeekerPlaceName}
          targetPlaceName={draft.measuringTargetPlaceName}
          distanceMeters={draft.measuringDistanceMeters}
          distanceUnit={distanceUnit}
          statusTitle={statusTitle}
          statusBody={statusBody ?? ""}
          midSlot={midSlot}
        />
      ) : null,
    modeBody:
      oracleReceiptBody ??
      (mapPlacementActive ? null : (
        <MeasuringHudBody
          model={{
            distanceUnit,
            optionChosen: draft.measuringOptionChosen,
            usedMeasuringFromKinds: draft.usedMeasuringFromKindsSet,
            unavailableMeasuringFromKinds: new Set(draft.unavailableMeasuringFromKinds.keys()),
            catalogNotice: draft.catalogNotice,
            catalogProbeError: draft.catalogProbeError,
            onCatalogProbeRetry: draft.catalogProbeError
              ? handleAdminDivisionProbeRetry
              : undefined,
            catalogOptions: draft.measuringCatalog,
            session: sessionForResolve,
            anchorLat: draft.measuringSeekerPoint?.[0] ?? null,
            anchorLng: draft.measuringSeekerPoint?.[1] ?? null,
            measureFrom: measureFromKey,
            subject: draft.measuringSubject,
            targetMode: draft.measuringTargetMode,
            usesAllPlacesInArea: draft.usesAllPlacesInArea,
            hasSeekerPoint: draft.measuringSeekerPoint !== null,
            hasTargetPoint: hasMeasuringTarget,
            anchorAltitudeMeters: draft.measuringAnchorElevationMeters,
            seekerPlaceName: draft.measuringSeekerPlaceName,
            targetPlaceName: draft.measuringTargetPlaceName,
            distanceMeters: draft.measuringDistanceMeters,
            loading: draft.measuringLoading,
            loadTask: draft.measuringLoadTask,
            gpsLoading,
            searchQuery: draft.measuringSearchQuery,
            searchResults: draft.measuringSearchResults,
            searchLoading: draft.measuringSearchLoading,
            searchRole: draft.measuringSearchRole,
            answer: draft.measuringAnswer,
            seaLevelEdgeCase: draft.measuringSeaLevelEdgeCase,
            error: coalesceAskChromeError(mapError, draft.measuringError, gpsError),
            onMeasureFromChange: loaders.handleMeasureFromChange,
            onTargetModeChange: loaders.handleTargetModeChange,
            onSearchQueryChange: draft.setMeasuringSearchQuery,
            onSearchSubmit: (role) => void interactions.handleSearch(role),
            onSearchResultSelect: interactions.applySearchResult,
            onUseGps: () => void interactions.handleGps(),
            onFindCoastline: () => {
              if (draft.measuringSeekerPoint) {
                void loaders.loadMeasuringCoastlineAt(draft.measuringSeekerPoint);
              }
            },
            onRetrySeaLevel: () => {
              if (draft.measuringSeekerPoint) {
                void loaders.loadSeaLevelContextAt(draft.measuringSeekerPoint);
              }
            },
            onFindLinearFeature: () => {
              if (draft.measuringSeekerPoint) {
                void loaders.loadMeasuringLinearAt(draft.measuringSeekerPoint);
              }
            },
            onFindNearest: () => void interactions.loadNearest(),
            onAnswerChange: (answer) => {
              startTransition(() => draft.setMeasuringAnswer(answer));
            },
            awaitHiderAnswer: effectiveAwaitHider,
            costLabel: questionCost.label,
            isSubmitting: session.isBusy,
            toolLabel: "Measuring",
          }}
        />
      )),
    sheets: (
      <QuestionPreviewSheet
        open={draft.previewOpen}
        prompt={question.prompt}
        ruleSummary={question.ruleSummary}
        anchorLat={draft.measuringSeekerPoint?.[0] ?? null}
        anchorLng={draft.measuringSeekerPoint?.[1] ?? null}
        costLabel={questionCost.label}
        onConfirm={() =>
          void session.runAction(async () => {
            await performCommitRef.current();
          })
        }
        onCancel={() => draft.setPreviewOpen(false)}
        isSubmitting={session.isBusy}
      />
    ),
  };

  return {
    draft: {
      measuringSeekerPoint: draft.measuringSeekerPoint,
      measuringTargetPoint: draft.measuringTargetPoint,
      measuringPlaces: draft.measuringPlaces,
      measuringDistanceMeters: draft.measuringDistanceMeters,
      measuringBoundaryPreview: previews.measuringBoundaryPreview,
      measuringEliminationPreview: previews.measuringEliminationPreview,
      measuringLodPhase: previews.measuringLodPhase,
      measuringCategoryId: draft.measuringOptionChosen ? measureFromKey : null,
      seekerResolving: draft.measuringLoading && draft.measuringSeekerPoint !== null,
    },
    measuringLodPhase: previews.measuringLodPhase,
    placementCrosshair,
    publishSignature,
    handleMapClick: interactions.handleMapClick,
    resetDraft: draft.resetDraft,
    commit,
    panel,
    hud,
  };
}
