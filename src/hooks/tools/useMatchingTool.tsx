import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OracleAskReceipt } from "@/components/session/castle-siege/OracleAskReceipt";
import { MatchingHudBody } from "@/components/tools/ask/matching/MatchingHudBody";
import {
  MatchingMapPlacementChrome,
  type MatchingMapPlacementPhase,
} from "@/components/tools/ask/matching/MatchingMapPlacementChrome";
import { QuestionPreviewSheet } from "@/components/tools/shared/controls/QuestionPreviewSheet";
import type { AskHudReadiness } from "@/domain/ask/askHudModes";
import { canCommit as askCanCommit } from "@/domain/ask/askHudModes";
import { poiCandidateToMatchingFeature } from "@/domain/geo/poiCandidateAdapters";
import type { CastleSiegeOracleReceipt } from "@/domain/session/castleSiege/oracleAskReceipt";
import { resolveAskPath } from "@/domain/session/castleSiege/resolveAskPath";
import { isAbortError } from "@/services/core/network/anySignal";
import { createLoadTask, type LoadTask } from "@/services/core/progress/loadTask";
import { previewBasemapPois } from "@/services/geo/maplibre/previewBasemapPois";
import { useMapStore } from "@/state/mapStore";
import { isPointInGameArea, type LatLngTuple } from "../../domain/geometry/gameArea/geometry";
import { isActive } from "../../domain/map/annotations";
import { poiPinsForCategory } from "../../domain/map/annotations/poiPinCategories";
import { formatDistance } from "../../domain/map/distance";
import { coalesceAskChromeError } from "../../domain/map/tools/coalesceAskChromeError";
import { isSeekerAnchorOutsidePlayArea } from "../../domain/map/tools/isSeekerAnchorOutsidePlayArea";
import {
  defaultMatchingCategoryId,
  firstAvailableMatchingCategoryId,
  getMatchingCategory,
  isMatchingCategoryAvailable,
  isMatchingCategoryEnabled,
  type MatchingAnswer,
  type MatchingCategoryId,
  matchingQuestionFor,
  usedMatchingCategoryIdsForSession,
} from "../../domain/questions";
import {
  sessionCustomContentFromRules,
  taggedSetupPinsForCategory,
} from "../../domain/session/catalog/sessionCustomCatalog";
import {
  matchingEmptyPlayAreaMessage,
  matchingFeatureCountLabel,
} from "../../services/geo/matching";
import { isAdminDivisionCategoryAvailable } from "../../services/geo/overpass/adminDivisionAvailability";
import { retryAdminDivisionProbe } from "../../services/session/map/gameAreaPreload";
import { useDebouncedValue } from "../forms/useDebouncedValue";
import { useLatestRequest } from "../forms/useLatestRequest";
import { useAutoPlacementGps } from "./framework/useAutoPlacementGps";
import { useToolPreset } from "./framework/useToolPreset";
import { useToolSession } from "./framework/useToolSession";
import {
  type CommitMatchingInput,
  commitMatching,
  performMatchingCommit,
} from "./matching/commitMatching";
import { MatchingToolPanel } from "./matching/MatchingToolPanel";
import {
  buildResolveMatchingAnchorResult,
  reconcileLockedMatchingNearest,
  resolveMatchingAnchor,
} from "./matching/resolveMatchingAnchor";
import type { MatchingSessionConfig, UseMatchingToolParams } from "./matching/types";
import { useMatchingCatalog } from "./matching/useMatchingCatalog";
import { useMatchingDraftState } from "./matching/useMatchingDraftState";
import { useToolSessionOptions } from "./useToolSessionOptions";

export type { UseMatchingToolParams } from "./matching/types";

export function useMatchingTool({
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
  refreshGps,
  canSubmitQuestion = true,
  sessionMode = null,
  defenderTeamId = null,
  callOracleAsk,
}: UseMatchingToolParams) {
  const wizardStepRef = useRef("place");
  const submittingRef = useRef(false);
  const finishPlacementRef = useRef(finishPlacement);
  const mapStyle = useMapStore((state) => state.mapStyle);
  const [oracleReceipt, setOracleReceipt] = useState<Extract<
    CastleSiegeOracleReceipt,
    { kind: "matching" }
  > | null>(null);
  const oraclePath = resolveAskPath(sessionMode) === "oracle";
  useEffect(() => {
    finishPlacementRef.current = finishPlacement;
  }, [finishPlacement]);
  useEffect(() => {
    if (!active) {
      setOracleReceipt(null);
    }
  }, [active]);

  const draft = useMatchingDraftState(sessionRules);
  const {
    matchingSeekerPoint,
    matchingCategoryId,
    matchingCategoryChosen,
    matchingFeatures,
    matchingNearestFeatureId,
    matchingNearestFeatureName,
    matchingNearestFeaturePoint,
    matchingDistanceMeters,
    matchingFeatureCount,
    matchingInPlayAreaFeatureCount,
    matchingNearestOutsidePlayArea,
    matchingNullAnswer,
    matchingAnswer,
    matchingLoading,
    matchingError,
    previewOpen,
    unavailableMatchingCategories,
    catalogNotice,
    catalogProbeError,
    setUnavailableMatchingCategories,
    setCatalogNotice,
    setMatchingFeatures,
    setMatchingNearestFeatureId,
    setMatchingNearestFeatureName,
    setMatchingNearestFeaturePoint,
    setMatchingDistanceMeters,
    setMatchingFeatureCount,
    setMatchingInPlayAreaFeatureCount,
    setMatchingNearestOutsidePlayArea,
    setMatchingNullAnswer,
    setMatchingAnswer,
    setMatchingLoading,
    setMatchingError,
    setPreviewOpen,
    setMatchingSeekerAnchor,
    resetDraft: resetMatchingDraft,
    selectCategory,
    reopenCategoryPicker,
  } = draft;

  const unavailableCategoryIds = useMemo(
    () => new Set(unavailableMatchingCategories.keys()),
    [unavailableMatchingCategories],
  );

  const handleAdminDivisionProbeRetry = useCallback(() => {
    const content = sessionRules ? sessionCustomContentFromRules(sessionRules) : undefined;
    void retryAdminDivisionProbe(
      gameArea,
      content?.customMatchingAreas,
      sessionRules?.regionPackId,
    );
  }, [gameArea, sessionRules]);

  const activeAnnotations = useMemo(() => annotations.filter(isActive), [annotations]);
  // Read at resolve time so live annotation sync does not re-resolve the anchor.
  const activeAnnotationsRef = useRef(activeAnnotations);
  useEffect(() => {
    activeAnnotationsRef.current = activeAnnotations;
  }, [activeAnnotations]);
  const usedMatchingCategories = useMemo(
    () => usedMatchingCategoryIdsForSession(activeAnnotations, pendingQuestions),
    [activeAnnotations, pendingQuestions],
  );

  const catalog = useMatchingCatalog({
    activeAnnotations,
    pendingQuestions,
    matchingCategoryId,
    matchingFeatures,
    matchingNearestFeatureId,
    matchingNullAnswer,
    matchingAnswer,
    gameArea,
    sessionRules,
  });

  useToolSessionOptions({
    active: active && matchingCategoryId !== null,
    usedOptions: usedMatchingCategories,
    currentOption: matchingCategoryId ?? defaultMatchingCategoryId(),
    isAvailable: (_usedOptions, currentOption) =>
      isMatchingCategoryAvailable(currentOption) &&
      isAdminDivisionCategoryAvailable(
        currentOption,
        catalog.adminDivisionCounts,
        catalog.regionPackId,
      ),
    pickNext: firstAvailableMatchingCategoryId,
    onUnavailable: selectCategory,
  });

  const { beginRequest, cancelRequests, isLatestRequest, requestSignal } = useLatestRequest();
  const [matchingLoadTask, setMatchingLoadTask] = useState<LoadTask | null>(null);
  const [matchingEnrichTask, setMatchingEnrichTask] = useState<LoadTask | null>(null);
  const matchingApplyPhaseRef = useRef(new Map<number, number>());
  const matchingAnswerRef = useRef(matchingAnswer);
  const matchingNearestFeatureIdRef = useRef(matchingNearestFeatureId);
  const matchingNearestFeatureNameRef = useRef(matchingNearestFeatureName);

  useEffect(() => {
    matchingAnswerRef.current = matchingAnswer;
  }, [matchingAnswer]);

  const setMatchingAnswerSynced = useCallback(
    (answer: MatchingAnswer | null) => {
      matchingAnswerRef.current = answer;
      setMatchingAnswer(answer);
    },
    [setMatchingAnswer],
  );

  const publishSignature = useMemo(
    () =>
      [
        matchingSeekerPoint?.[0],
        matchingSeekerPoint?.[1],
        matchingNearestFeatureId,
        matchingNearestFeatureName,
        matchingAnswer,
        matchingNullAnswer,
        matchingLoading,
        matchingError,
        matchingFeatureCount,
        // The published HUD holds the tasks, so a new task must republish it.
        matchingLoadTask?.id,
        matchingEnrichTask?.id,
        catalog.matchingBoundaryPreview ? "b" : "",
        catalog.matchingEliminationPreview ? "e" : "",
      ].join("|"),
    [
      catalog.matchingBoundaryPreview,
      catalog.matchingEliminationPreview,
      matchingAnswer,
      matchingError,
      matchingEnrichTask,
      matchingFeatureCount,
      matchingLoadTask,
      matchingLoading,
      matchingNearestFeatureId,
      matchingNearestFeatureName,
      matchingNullAnswer,
      matchingSeekerPoint,
    ],
  );

  const applyResolveResult = useCallback(
    (
      requestId: number,
      result: Awaited<ReturnType<typeof resolveMatchingAnchor>>,
      phase: 0 | 1,
      categoryId: MatchingCategoryId,
    ) => {
      if (!isLatestRequest(requestId)) {
        return;
      }

      const lastPhase = matchingApplyPhaseRef.current.get(requestId) ?? -1;
      if (phase < lastPhase) {
        return;
      }
      matchingApplyPhaseRef.current.set(requestId, phase);

      // Keep yes/no once chosen; enrich only refreshes the list (remap nearest id).
      if (matchingAnswerRef.current !== null) {
        if (result.features.length === 0) {
          return;
        }

        const reconciled = reconcileLockedMatchingNearest(
          result.features,
          matchingNearestFeatureIdRef.current,
          matchingNearestFeatureNameRef.current,
        );
        if (reconciled) {
          matchingNearestFeatureIdRef.current = reconciled.nearestFeatureId;
          matchingNearestFeatureNameRef.current = reconciled.nearestFeatureName;
          setMatchingError(null);
          setMatchingFeatures(result.features);
          setMatchingFeatureCount(result.featureCount);
          setMatchingInPlayAreaFeatureCount(result.inPlayAreaFeatureCount);
          setMatchingNearestFeatureId(reconciled.nearestFeatureId);
          setMatchingNearestFeatureName(reconciled.nearestFeatureName);
          setMatchingNearestFeaturePoint(reconciled.nearestFeaturePoint);
          return;
        }

        // Provisional null (no locked nearest) upgraded by enrich to an in-area feature.
        if (
          matchingNearestFeatureIdRef.current === null &&
          result.nearestFeatureId !== null &&
          result.nullAnswer !== true
        ) {
          matchingNearestFeatureIdRef.current = result.nearestFeatureId;
          matchingNearestFeatureNameRef.current = result.nearestFeatureName;
          setMatchingError(null);
          setMatchingFeatures(result.features);
          setMatchingFeatureCount(result.featureCount);
          setMatchingInPlayAreaFeatureCount(result.inPlayAreaFeatureCount);
          setMatchingNearestFeatureId(result.nearestFeatureId);
          setMatchingNearestFeatureName(result.nearestFeatureName);
          setMatchingNearestFeaturePoint(result.nearestFeaturePoint);
          setMatchingDistanceMeters(result.distanceMeters);
          setMatchingNearestOutsidePlayArea(result.nearestOutsidePlayArea);
          setMatchingNullAnswer(false);
        }
        return;
      }

      // Empty play-area catalog: grey the option and reopen the sheet.
      // Pin miss with features still present must not bounce.
      if (result.nullAnswer === true && result.featureCount === 0) {
        const notice = matchingEmptyPlayAreaMessage(categoryId);
        setUnavailableMatchingCategories((prev) => {
          const next = new Map(prev);
          next.set(categoryId, notice);
          return next;
        });
        setCatalogNotice(notice);
        setMatchingLoading(false);
        reopenCategoryPicker();
        return;
      }

      matchingNearestFeatureIdRef.current = result.nearestFeatureId;
      matchingNearestFeatureNameRef.current = result.nearestFeatureName;
      setMatchingFeatures(result.features);
      setMatchingFeatureCount(result.featureCount);
      setMatchingInPlayAreaFeatureCount(result.inPlayAreaFeatureCount);
      setMatchingNearestFeatureId(result.nearestFeatureId);
      setMatchingNearestFeatureName(result.nearestFeatureName);
      setMatchingNearestFeaturePoint(result.nearestFeaturePoint);
      setMatchingDistanceMeters(result.distanceMeters);
      setMatchingNearestOutsidePlayArea(result.nearestOutsidePlayArea);
      setMatchingNullAnswer(result.nullAnswer);
      setMatchingError(result.error);
    },
    [
      isLatestRequest,
      reopenCategoryPicker,
      setCatalogNotice,
      setMatchingDistanceMeters,
      setMatchingError,
      setMatchingFeatureCount,
      setMatchingFeatures,
      setMatchingInPlayAreaFeatureCount,
      setMatchingLoading,
      setMatchingNearestFeatureId,
      setMatchingNearestFeatureName,
      setMatchingNearestFeaturePoint,
      setMatchingNearestOutsidePlayArea,
      setMatchingNullAnswer,
      setUnavailableMatchingCategories,
    ],
  );

  const resolveForAnchor = useCallback(
    async (seekerPoint: LatLngTuple, categoryId: MatchingCategoryId) => {
      const requestId = beginRequest();
      matchingApplyPhaseRef.current.set(requestId, -1);
      setMatchingLoading(true);
      setMatchingError(null);

      const category = getMatchingCategory(categoryId);
      if (category.resolver === "overpassPoint") {
        const tilePreview = previewBasemapPois({
          mapStyle: useMapStore.getState().mapStyle,
          categoryIds: [categoryId],
          maxResults: 48,
        }).map((candidate) => {
          const feature = poiCandidateToMatchingFeature(candidate);
          return {
            ...feature,
            inPlayArea: isPointInGameArea(feature.point, gameArea),
          };
        });
        if (tilePreview.length > 0) {
          applyResolveResult(
            requestId,
            buildResolveMatchingAnchorResult(seekerPoint, categoryId, tilePreview),
            0,
            categoryId,
          );
        }
      }

      const signal = requestSignal();
      const task = createLoadTask({ label: matchingTaskLabel(categoryId), signal });
      setMatchingLoadTask(task);
      setMatchingEnrichTask(null);

      let result: Awaited<ReturnType<typeof resolveMatchingAnchor>>;
      try {
        result = await resolveMatchingAnchor({
          seekerPoint,
          categoryId,
          gameArea,
          matchingFetchOptions: {
            ...catalog.matchingFetchOptions,
            poiPins: [
              ...taggedSetupPinsForCategory(sessionRules?.customLocationPins ?? [], categoryId),
              ...poiPinsForCategory(activeAnnotationsRef.current, categoryId),
            ],
            task,
            createEnrichTask: () => {
              const enrichTask = createLoadTask({
                label: "Confirming with map data",
                signal,
                priority: "background",
                cancellable: false,
              });
              if (isLatestRequest(requestId)) {
                setMatchingEnrichTask(enrichTask);
              }
              return enrichTask;
            },
          },
          onEnrich: (enriched) => {
            applyResolveResult(requestId, enriched, 1, categoryId);
          },
        });
        task.complete();
      } catch (error) {
        if (!isAbortError(error)) {
          task.fail(error);
          throw error;
        }
        task.cancel();
        // A user Cancel (not a newer request) returns to the category step quietly.
        if (isLatestRequest(requestId)) {
          setMatchingLoading(false);
          reopenCategoryPicker();
        }
        return;
      }

      applyResolveResult(requestId, result, 0, categoryId);
      if (isLatestRequest(requestId)) {
        setMatchingLoading(false);
      }
    },
    [
      applyResolveResult,
      beginRequest,
      catalog.matchingFetchOptions,
      gameArea,
      isLatestRequest,
      reopenCategoryPicker,
      requestSignal,
      sessionRules,
      setMatchingError,
      setMatchingLoading,
    ],
  );

  const debouncedSeekerPoint = useDebouncedValue(matchingSeekerPoint, 400);

  useEffect(() => {
    if (!active || !debouncedSeekerPoint || !matchingCategoryId || !matchingCategoryChosen) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void resolveForAnchor(debouncedSeekerPoint, matchingCategoryId);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [active, matchingCategoryChosen, matchingCategoryId, debouncedSeekerPoint, resolveForAnchor]);

  const resetDraft = useCallback(() => {
    cancelRequests();
    setOracleReceipt(null);
    resetMatchingDraft();
  }, [cancelRequests, resetMatchingDraft]);

  const handleMapClick = useCallback(
    (point: LatLngTuple) => {
      const wizardStep = wizardStepRef.current;
      if (!active || submittingRef.current || (wizardStep !== "place" && wizardStep !== "ask")) {
        return false;
      }

      setMatchingAnswerSynced(null);
      setOracleReceipt(null);
      setMatchingSeekerAnchor(point);
      return true;
    },
    [active, setMatchingAnswerSynced, setMatchingSeekerAnchor],
  );

  const handleGps = useCallback(
    async (shouldApply?: () => boolean) => {
      if (submittingRef.current) {
        return;
      }
      setMatchingError(null);

      try {
        const reading = await refreshGps();
        if (shouldApply && !shouldApply()) {
          return;
        }
        const point: LatLngTuple = [reading.lat, reading.lng];
        setMatchingAnswerSynced(null);
        setMatchingSeekerAnchor(point);
      } catch (error) {
        setMatchingError(error instanceof Error ? error.message : "GPS location unavailable.");
      }
    },
    [refreshGps, setMatchingAnswerSynced, setMatchingError, setMatchingSeekerAnchor],
  );

  const buildCommitInput = useCallback((): CommitMatchingInput => {
    return {
      canSubmitQuestion,
      matchingSeekerPoint,
      matchingCategoryId,
      matchingNullAnswer,
      matchingNearestFeatureId,
      matchingNearestFeatureName,
      matchingNearestFeaturePoint,
      matchingDistanceMeters,
      matchingFeatureCount,
      matchingFeatures,
      matchingAnswer,
      matchingTransitMetroId: catalog.matchingTransitMetroId,
      previewBeforeSend: oraclePath ? false : catalog.previewBeforeSend,
      customCategories: catalog.customCategories,
      gameArea,
      awaitHiderAnswer: oraclePath ? false : awaitHiderAnswer,
      submitPendingQuestion: oraclePath ? undefined : submitPendingQuestion,
      sessionId,
      senderUid,
      cardDraw: catalog.cardDraw,
      cardKeep: catalog.cardKeep,
      createAnnotation,
      setMatchingError,
      setPreviewOpen,
      onSuccess: () => {
        setOracleReceipt(null);
        resetDraft();
        finishPlacementRef.current();
      },
      sessionMode,
      defenderTeamId: defenderTeamId ?? undefined,
      callOracleAsk,
      oracleReceipt,
      onOracleReceipt: setOracleReceipt,
    };
  }, [
    awaitHiderAnswer,
    callOracleAsk,
    canSubmitQuestion,
    catalog.cardDraw,
    catalog.cardKeep,
    catalog.customCategories,
    catalog.matchingTransitMetroId,
    catalog.previewBeforeSend,
    createAnnotation,
    defenderTeamId,
    gameArea,
    matchingAnswer,
    matchingCategoryId,
    matchingDistanceMeters,
    matchingFeatureCount,
    matchingFeatures,
    matchingNearestFeatureId,
    matchingNearestFeatureName,
    matchingNearestFeaturePoint,
    matchingNullAnswer,
    matchingSeekerPoint,
    oraclePath,
    oracleReceipt,
    resetDraft,
    senderUid,
    sessionId,
    sessionMode,
    setMatchingError,
    setPreviewOpen,
    submitPendingQuestion,
  ]);

  const session = useToolSession<MatchingSessionConfig>({
    toolId: "matching",
    createInitialConfig: () => ({ ready: true }),
    onSubmit: async () => {
      await commitMatching(buildCommitInput());
    },
  });
  useEffect(() => {
    submittingRef.current = session.phase === "submitting";
  }, [session.phase]);

  const commit = () => session.submit();

  const handleCategoryChange = (categoryId: MatchingCategoryId) => {
    if (
      !isMatchingCategoryEnabled(categoryId) ||
      !isMatchingCategoryAvailable(categoryId) ||
      unavailableCategoryIds.has(categoryId) ||
      usedMatchingCategories.has(categoryId)
    ) {
      return;
    }

    selectCategory(categoryId);
  };

  useToolPreset("matching", active, (key) => {
    if (typeof key === "string") handleCategoryChange(key as MatchingCategoryId);
  });

  const previewQuestion =
    matchingCategoryId !== null
      ? matchingQuestionFor(matchingCategoryId, catalog.customCategories)
      : null;

  const nearestProvisional =
    matchingLoading && matchingFeatures.some((feature) => feature.confirmStatus === "provisional");

  const panel = (
    <MatchingToolPanel
      model={{
        distanceUnit,
        categoryId: matchingCategoryId,
        categoryChosen: matchingCategoryChosen,
        usedCategoryIds: usedMatchingCategories,
        unavailableCategoryIds,
        catalogNotice,
        catalogProbeError,
        onCatalogProbeRetry: catalogProbeError ? handleAdminDivisionProbeRetry : undefined,
        catalogCategories: catalog.matchingCatalog,
        matchingSeekerPoint,
        matchingUsesContainment: catalog.matchingUsesContainment,
        matchingNearestFeatureName,
        matchingDistanceMeters,
        matchingFeatureCount,
        matchingInPlayAreaFeatureCount,
        matchingNearestOutsidePlayArea,
        matchingNullAnswer,
        matchingLoading,
        matchingLoadTask,
        matchingEnrichTask,
        nearestProvisional,
        satelliteBasemap: mapStyle === "satellite",
        gpsLoading,
        matchingAnswer,
        error: coalesceAskChromeError(mapError, matchingError, gpsError),
        awaitHiderAnswer,
        costLabel: catalog.costLabel,
        isSubmitting: session.isBusy,
        previewOpen,
        previewQuestion,
        wizardStepRef,
        onCategoryChange: handleCategoryChange,
        onUseGps: () => void handleGps(),
        onAnswerChange: setMatchingAnswerSynced,
        onCommit: () => void commit(),
        onRetry:
          matchingSeekerPoint && matchingCategoryId
            ? () => void resolveForAnchor(matchingSeekerPoint, matchingCategoryId)
            : undefined,
        onPreviewConfirm: () =>
          void session.runAction(async () => {
            await performMatchingCommit(buildCommitInput());
          }),
        onPreviewCancel: () => setPreviewOpen(false),
      }}
    />
  );

  // Drive map-click routing without mounting MatchingPanel wizard.
  useEffect(() => {
    if (!matchingCategoryChosen) {
      wizardStepRef.current = "category";
      return;
    }
    const resolved = matchingNullAnswer || matchingNearestFeatureName !== null;
    if (!matchingSeekerPoint || matchingLoading || !resolved) {
      wizardStepRef.current = "place";
      return;
    }
    wizardStepRef.current = "ask";
  }, [
    matchingCategoryChosen,
    matchingLoading,
    matchingNearestFeatureName,
    matchingNullAnswer,
    matchingSeekerPoint,
  ]);

  const categoryAvailable =
    matchingCategoryId !== null && isMatchingCategoryAvailable(matchingCategoryId);
  const resolveComplete = matchingNullAnswer || matchingNearestFeatureName !== null;

  const mapFirstEligible = matchingCategoryChosen && matchingCategoryId !== null;

  const placementGeo = useAutoPlacementGps({
    eligible: mapFirstEligible,
    entryKey: matchingCategoryId,
    hasPoint: matchingSeekerPoint !== null,
    requestGps: handleGps,
  });

  const mapPlacementActive = Boolean(mapFirstEligible);
  const anchorOutsidePlayArea = isSeekerAnchorOutsidePlayArea(matchingSeekerPoint, gameArea);

  const placementError = coalesceAskChromeError(
    mapError,
    matchingError,
    matchingSeekerPoint === null ? gpsError : null,
  );
  const categoryDef = matchingCategoryId !== null ? getMatchingCategory(matchingCategoryId) : null;
  const usesContainmentMatching = catalog.matchingUsesContainment;
  const usesLandmassMatching = categoryDef?.resolver === "landmass";

  const nearestFeatureSummary = matchingNearestFeatureName
    ? `${matchingNearestFeatureName}${
        !usesContainmentMatching && matchingDistanceMeters !== null
          ? ` · ${formatDistance(matchingDistanceMeters, distanceUnit)}`
          : ""
      }`
    : null;

  const featureCountLabel =
    matchingFeatureCount !== null && matchingInPlayAreaFeatureCount !== null
      ? matchingFeatureCountLabel(
          matchingFeatureCount,
          matchingInPlayAreaFeatureCount,
          usesContainmentMatching,
          usesLandmassMatching,
        )
      : null;

  const answerNearestSummary = nearestFeatureSummary
    ? featureCountLabel
      ? `${nearestFeatureSummary} · ${featureCountLabel}`
      : nearestFeatureSummary
    : null;

  let placementPhase: MatchingMapPlacementPhase;
  if (matchingSeekerPoint !== null && resolveComplete && !matchingLoading) {
    placementPhase = "answer";
  } else if (matchingSeekerPoint !== null && (matchingLoading || !resolveComplete)) {
    placementPhase = "resolving";
  } else if (matchingSeekerPoint === null && gpsLoading) {
    placementPhase = "locating";
  } else if (matchingSeekerPoint === null && placementError) {
    placementPhase = "failed";
  } else if (
    matchingSeekerPoint === null &&
    (placementGeo === "prompt" || placementGeo === "denied" || placementGeo === "unavailable")
  ) {
    placementPhase = placementGeo === "prompt" ? "needs_permission" : "failed";
  } else {
    placementPhase = "locating";
  }

  const placementCategoryLabel = categoryDef?.label ?? "";
  const placementQuestionPrompt =
    matchingCategoryId !== null
      ? matchingQuestionFor(matchingCategoryId, catalog.customCategories).prompt
      : "";

  const effectiveAwaitHider = oraclePath ? false : awaitHiderAnswer;
  const readiness: AskHudReadiness = {
    surface: "matching",
    placementReady: matchingSeekerPoint !== null,
    configureReady: matchingCategoryChosen && categoryAvailable,
    resolveReady: resolveComplete && !matchingLoading,
    answerReady: oraclePath || effectiveAwaitHider || matchingAnswer !== null,
    awaitHiderAnswer: effectiveAwaitHider,
    isSubmitting: session.isBusy,
    viewOnly: !canSubmitQuestion,
  };

  const canCommitMatching = askCanCommit(readiness) && !(oraclePath && oracleReceipt);

  const oracleReceiptBody = oracleReceipt ? (
    <OracleAskReceipt
      receipt={oracleReceipt}
      busy={session.isBusy}
      onConfirmSend={() => void commit()}
      onCancel={() => setOracleReceipt(null)}
    />
  ) : null;

  const hud = {
    readiness,
    costLabel: catalog.costLabel,
    error: placementError,
    onCommit: () => void commit(),
    suppressSheet: mapPlacementActive && !oracleReceipt,
    mapOverlay:
      mapPlacementActive && !oracleReceipt ? (
        <MatchingMapPlacementChrome
          loadTask={matchingLoadTask}
          categoryLabel={placementCategoryLabel}
          questionPrompt={placementQuestionPrompt}
          costLabel={catalog.costLabel}
          phase={placementPhase}
          onUseGps={() => void handleGps()}
          gpsLoading={gpsLoading}
          error={placementError}
          anchorOutsidePlayArea={anchorOutsidePlayArea}
          nearestPlaceName={matchingNearestFeatureName}
          awaitHiderAnswer={effectiveAwaitHider}
          nearestSummary={answerNearestSummary}
          nullAnswerMessage={
            matchingNullAnswer && matchingCategoryId
              ? matchingEmptyPlayAreaMessage(matchingCategoryId)
              : null
          }
          answer={matchingAnswer}
          onAnswerChange={setMatchingAnswerSynced}
          canCommit={canCommitMatching}
          isSubmitting={session.isBusy}
          onCommit={() => void commit()}
          onChangeCategory={reopenCategoryPicker}
        />
      ) : null,
    modeBody:
      oracleReceiptBody ??
      (mapPlacementActive ? null : (
        <MatchingHudBody
          distanceUnit={distanceUnit}
          categoryId={matchingCategoryId}
          categoryChosen={matchingCategoryChosen}
          usedCategoryIds={usedMatchingCategories}
          unavailableCategoryIds={unavailableCategoryIds}
          catalogNotice={catalogNotice}
          catalogProbeError={catalogProbeError}
          onCatalogProbeRetry={catalogProbeError ? handleAdminDivisionProbeRetry : undefined}
          catalogCategories={catalog.matchingCatalog}
          hasSeekerPoint={matchingSeekerPoint !== null}
          usesContainmentMatching={catalog.matchingUsesContainment}
          nearestFeatureName={matchingNearestFeatureName}
          distanceMeters={matchingDistanceMeters}
          featureCount={matchingFeatureCount}
          inPlayAreaFeatureCount={matchingInPlayAreaFeatureCount}
          nearestOutsidePlayArea={matchingNearestOutsidePlayArea}
          anchorOutsidePlayArea={anchorOutsidePlayArea}
          nullAnswer={matchingNullAnswer}
          loading={matchingLoading}
          loadTask={matchingLoadTask}
          enrichTask={matchingEnrichTask}
          nearestProvisional={nearestProvisional}
          gpsLoading={gpsLoading}
          answer={matchingAnswer}
          error={coalesceAskChromeError(mapError, matchingError, gpsError)}
          onCategoryChange={handleCategoryChange}
          onUseGps={() => void handleGps()}
          onAnswerChange={setMatchingAnswerSynced}
          awaitHiderAnswer={effectiveAwaitHider}
          costLabel={catalog.costLabel}
          toolLabel="Matching"
        />
      )),
    sheets: (
      <QuestionPreviewSheet
        open={previewOpen}
        prompt={previewQuestion?.prompt ?? ""}
        ruleSummary={previewQuestion?.ruleSummary}
        anchorLat={matchingSeekerPoint?.[0] ?? null}
        anchorLng={matchingSeekerPoint?.[1] ?? null}
        costLabel={catalog.costLabel}
        onConfirm={() =>
          void session.runAction(async () => {
            await performMatchingCommit(buildCommitInput());
          })
        }
        onCancel={() => setPreviewOpen(false)}
        isSubmitting={session.isBusy}
      />
    ),
  };

  return {
    draft: {
      matchingSeekerPoint,
      matchingNearestFeaturePoint,
      matchingBoundaryPreview: catalog.matchingBoundaryPreview,
      matchingEliminationPreview: catalog.matchingEliminationPreview,
      matchingLodPhase: catalog.matchingLodPhase,
      matchingCatalogComplete: !matchingLoading,
      matchingCategoryId,
      seekerResolving: matchingLoading && matchingSeekerPoint !== null,
    },
    matchingLodPhase: catalog.matchingLodPhase,
    matchingCatalogComplete: !matchingLoading,
    placementCrosshair: active && matchingSeekerPoint === null,
    publishSignature,
    handleMapClick,
    resetDraft,
    commit,
    panel,
    hud,
  };
}

function matchingTaskLabel(categoryId: MatchingCategoryId): string {
  const category = getMatchingCategory(categoryId);
  const label = category.label.toLowerCase();
  switch (category.resolver) {
    case "reverseGeocodeAdmin":
    case "letterZone":
    case "landmass":
      return `Finding ${label} at your anchor`;
    default:
      return `Finding nearest ${label}`;
  }
}
