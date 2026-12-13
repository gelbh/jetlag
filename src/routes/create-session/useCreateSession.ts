import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import { sizeBucket } from "@/domain/progress/stagePriors";
import { createLoadTask, type LoadTask } from "@/services/core/progress/loadTask";
import { useTimerStore } from "@/state/timerStore";
import {
  canSelectPremiumSessionTier,
  shouldDefaultSessionTierToPremium,
} from "../../domain/billing/premiumProducts";
import { APP_VERSION } from "../../domain/device/changelog";
import { isChunkLoadError } from "../../domain/device/updates/chunkLoadRecovery";
import type { LatLngTuple } from "../../domain/geometry/gameArea/geometry";
import {
  boundingBoxHasMinimumSpan,
  gameAreaToBoundingBox,
  placeToGameArea,
} from "../../domain/geometry/gameArea/geometry";
import { unionGameAreas } from "../../domain/geometry/masks/unionGameAreas";
import { type GameArea, LOCAL_SESSION_ID, type SessionTier } from "../../domain/map/annotations";
import type { DistanceUnit } from "../../domain/map/distance";
import type { TransitStationFilter } from "../../domain/map/transit";
import { buildBundledPresetSelectGroups } from "../../domain/regions/bundledPresetHierarchy";
import { playAreaAttachFingerprint } from "../../domain/regions/packAttach";
import { BUNDLED_GAME_PRESET_DEFINITIONS, isBundledPresetId } from "../../domain/regions/presets";
import {
  BUNDLED_REGION_PACK_GEO_REVISION,
  type RegionPackId,
} from "../../domain/regions/regionPack";
import { mergeRegionPackFlavorCategories } from "../../domain/regions/regionPackFlavorCategories";
import type { SessionMode } from "../../domain/session/castleSiege/mode";
import { generateLocalCode } from "../../domain/session/meta/sessionCode";
import type { PlayerRole } from "../../domain/session/players/playerRole";
import { gamePresetToCreateSessionDraft } from "../../domain/session/presets/gamePreset";
import { matchGamePresetForPlace } from "../../domain/session/presets/gamePresetSearch";
import { buildFavouritePresetSelectOptions } from "../../domain/session/presets/presetFavourites";
import { resolvePresetPlayAreas } from "../../domain/session/presets/resolvePresetPlayAreas";
import {
  type GameSize,
  hidingZoneRadiusMeters,
  recommendGameSize,
} from "../../domain/session/size/gameSize";
import {
  defaultAdvancedSessionSettings,
  sessionRulesPatchFromAdvancedSettings,
} from "../../domain/session/tools/advancedSessionSettings";
import { usePremiumEntitlements } from "../../hooks/billing/usePremiumEntitlements";
import { usePremiumHostEligibility } from "../../hooks/billing/usePremiumHostEligibility";
import { useLatestRequest } from "../../hooks/forms/useLatestRequest";
import { useSubmitLock } from "../../hooks/forms/useSubmitLock";
import { useAppNavigate } from "../../hooks/navigation/useAppNavigate";
import { useGameAreaFraming } from "../../hooks/session/map/useGameAreaFraming";
import { createPremiumRemoteSession } from "../../services/billing/premiumBilling";
import { ANALYTICS_EVENTS, track } from "../../services/core/analytics/analytics";
import { isCastleSiegeModeEnabled } from "../../services/core/analytics/castleSiegeFlag";
import { grantAccess, hasAccessClaim } from "../../services/core/auth/accessControl";
import { setPremiumApiContext } from "../../services/core/auth/premiumApiContext";
import {
  ensureFreshAnonymousUser,
  isFirebaseConfigured,
} from "../../services/core/firebase/firebase";
import { requestLocationAccess } from "../../services/core/location/geolocation";
import { retryAsync } from "../../services/core/network/retryAsync";
import { createRemoteSession } from "../../services/firestore/firestoreAnnotations";
import type { CreateRemoteSessionOptions } from "../../services/firestore/firestoreSessions";
import {
  type GeocodedPlace,
  searchPlacesSettled,
  suggestPlacesAtPoint,
} from "../../services/geo/geocoding";
import { loadRegionPackSessionBoundaries } from "../../services/geo/matching/regionPackBoundaries";
import { resolveSessionMatchingAreas } from "../../services/geo/matching/resolveSessionMatchingAreas";
import { emitSessionStartedActivity } from "../../services/session/chrome/emitSessionActivity";
import {
  preloadCriticalGameAreaCaches,
  preloadGameAreaCaches,
} from "../../services/session/map/gameAreaPreload";
import { inferTransitMetroId, listTransitMetros } from "../../services/transit/transitCatalog";
import { useGamePresetStore } from "../../state/gamePresetStore";
import { useMapStore, useSessionStore } from "../../state/sessionStore";
import { useCreateSessionMapMount } from "./useCreateSessionMapMount";
import { useSilentPresetDataReuse } from "./useSilentPresetDataReuse";
import { gpsReadingToFocusBounds, placeToFocusBounds } from "./utils";

const MISSING_GAME_AREA_ERROR =
  "Search for a place, load a preset, or open Draw to set the play area.";

const loadKmzImport = () => import("../../services/core/capture/kmzImport");
const loadSeaLevelProgressive = () => import("../../services/geo/elevation/seaLevelProgressive");

const CREATE_STAGES = {
  playArea: { kind: "compute", label: "Building play area", historyKey: "session:play-area" },
  verifyAccess: { kind: "fetch", label: "Verifying access", historyKey: "session:verify-access" },
  signIn: { kind: "fetch", label: "Signing in", historyKey: "session:sign-in" },
  create: { kind: "fetch", label: "Creating session", historyKey: "session:create" },
  matchingAreas: {
    kind: "fetch",
    label: "Loading matching areas",
    historyKey: "session:matching-areas",
  },
} as const;

export function useCreateSession() {
  const navigate = useAppNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { beginRequest, isLatestRequest, requestSignal } = useLatestRequest();
  const { beginRequest: beginLocationBias, isLatestRequest: isLatestLocationBias } =
    useLatestRequest();
  const { isSubmitting, runLocked } = useSubmitLock();
  const presets = useGamePresetStore((state) => state.presets);
  const favouritePresetIds = useGamePresetStore((state) => state.favouritePresetIds);
  const bundledPresetSelectGroups = useMemo(
    () => buildBundledPresetSelectGroups(BUNDLED_GAME_PRESET_DEFINITIONS),
    [],
  );
  const favouritePresetSelectOptions = useMemo(
    () => buildFavouritePresetSelectOptions(presets, favouritePresetIds),
    [favouritePresetIds, presets],
  );
  const userPresets = useMemo(
    () => presets.filter((preset) => !isBundledPresetId(preset.id)),
    [presets],
  );
  const setSession = useSessionStore((state) => state.setSession);
  const mapStyle = useMapStore((state) => state.mapStyle);
  const setMapStyle = useMapStore((state) => state.setMapStyle);
  const lowPowerMode = useMapStore((state) => state.lowPowerMode);
  const framing = useGameAreaFraming();
  const applyFocusToGameArea = framing.applyFocusToGameArea;
  const resetManualFraming = framing.resetManualFraming;
  const mapMount = useCreateSessionMapMount();
  const { requestMap } = mapMount;
  const [framingModalOpen, setFramingModalOpen] = useState(false);
  const [locationQuery, setLocationQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeocodedPlace[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<GeocodedPlace | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchTask, setSearchTask] = useState<LoadTask | null>(null);
  const [mapFocusToken, setMapFocusToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [accessCodeError, setAccessCodeError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [createTask, setCreateTask] = useState<LoadTask | null>(null);
  const [verifyingAccess, setVerifyingAccess] = useState(false);
  const [sessionTier, setSessionTier] = useState<SessionTier>("free");
  const [tierManuallySet, setTierManuallySet] = useState(false);
  const [playerRole, setPlayerRole] = useState<PlayerRole>("seeker");
  const castleSiegeFlagEnabled = isCastleSiegeModeEnabled();
  const [sessionMode, setSessionMode] = useState<SessionMode>("classic");
  const [seriesLength, setSeriesLength] = useState<1 | 3>(1);
  const [setupMode, setSetupMode] = useState<"pregame" | "fairSplit">("pregame");
  const [hostCastleSiegeRole, setHostCastleSiegeRole] = useState<"teamA" | "teamB">("teamA");
  const [gameSize, setGameSize] = useState<GameSize>("medium");
  const [gameSizeUserOverrode, setGameSizeUserOverrode] = useState(false);
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("imperial");
  const [advancedSettings, setAdvancedSettings] = useState(() =>
    defaultAdvancedSessionSettings("medium", "imperial"),
  );
  const [accessCode, setAccessCode] = useState("");
  const [regionPackId, setRegionPackId] = useState<RegionPackId | undefined>();
  const [regionPackSubregionId, setRegionPackSubregionId] = useState<string | undefined>();
  const [hostHasAccessClaim, setHostHasAccessClaim] = useState(false);
  const [hostAuthReady, setHostAuthReady] = useState(() => !isFirebaseConfigured());
  const [hostAuthError, setHostAuthError] = useState<string | null>(null);
  const { entitlements: premiumEntitlements, refresh: refreshPremiumEntitlements } =
    usePremiumEntitlements();
  const [accessCodeExpanded, setAccessCodeExpanded] = useState(false);
  const handleGameSizeUserOverride = useCallback(() => {
    setGameSizeUserOverrode(true);
  }, []);
  const handleGameSizeChange = useCallback(
    (size: GameSize) => {
      startTransition(() => {
        setGameSize(size);
        setAdvancedSettings((current) => ({
          ...defaultAdvancedSessionSettings(size, distanceUnit),
          ...current,
          hidingZoneRadiusMeters: hidingZoneRadiusMeters(size, distanceUnit),
        }));
      });
    },
    [distanceUnit],
  );
  const metros = useMemo(() => listTransitMetros(), []);
  const [importedGameArea, setImportedGameArea] = useState<GameArea | null>(null);
  const [selectedAreas, setSelectedAreas] = useState<GameArea[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const userLocationRef = useRef<LatLngTuple | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [locationStatusTone, setLocationStatusTone] = useState<"ok" | "halt" | null>(null);
  const appliedPresetRef = useRef<string | null>(null);
  const applyInFlightPrimaryRef = useRef<string | null>(null);
  const [appliedPresetId, setAppliedPresetId] = useState<string | null>(null);
  const [appliedPresetIds, setAppliedPresetIds] = useState<string[]>([]);
  const [pendingPresetIds, setPendingPresetIds] = useState<string[]>([]);
  const appliedPresetStateRef = useRef<{ id: string | null; ids: string[] }>({
    id: null,
    ids: [],
  });
  const searchParamsRef = useRef(searchParams);
  useLayoutEffect(() => {
    appliedPresetStateRef.current = { id: appliedPresetId, ids: appliedPresetIds };
    searchParamsRef.current = searchParams;
  }, [appliedPresetId, appliedPresetIds, searchParams]);
  const presetApplyGenerationRef = useRef(0);
  const resetSilentReuseOverlayRef = useRef<() => void>(() => {});
  const packPlayAreaRef = useRef<{
    area: GameArea;
    packId: RegionPackId;
    subregionId: string | undefined;
  } | null>(null);
  const [transitMetroOverride, setTransitMetroOverride] = useState<string | null>(null);
  const [transitStationFilter, setTransitStationFilter] = useState<TransitStationFilter>("all");
  const loadedPresetId = searchParams.get("preset");
  const loadedPreset = useMemo(() => {
    if (!loadedPresetId) {
      return null;
    }
    return presets.find((entry) => entry.id === loadedPresetId) ?? null;
  }, [loadedPresetId, presets]);

  const applyPresets = useCallback(
    (orderedIds: readonly string[]) => {
      const primaryId = orderedIds[0];
      if (!primaryId) {
        setError("Select at least one preset.");
        return;
      }

      // Snapshot prior successful apply so resolve/pack failure can restore ids
      // (and silent-reuse gate) without clearing up front. Read via refs so
      // applyPresets identity does not churn with every applied-id update.
      const priorAppliedId = appliedPresetStateRef.current.id;
      const priorAppliedIds = appliedPresetStateRef.current.ids;
      const priorUrlPresetId = searchParamsRef.current.get("preset");

      // Eager guard + URL write so URL effect cannot re-apply a stale ?preset=
      // while this primary is in flight (place-match / multi-apply races).
      appliedPresetRef.current = primaryId;
      applyInFlightPrimaryRef.current = primaryId;
      const applyGeneration = ++presetApplyGenerationRef.current;
      const isStale = () => applyGeneration !== presetApplyGenerationRef.current;
      const abandonIfStale = (): boolean => {
        if (!isStale()) {
          return false;
        }
        if (appliedPresetRef.current === primaryId) {
          appliedPresetRef.current = priorAppliedId;
        }
        return true;
      };
      const clearInFlightIfCurrent = () => {
        if (applyInFlightPrimaryRef.current === primaryId) {
          applyInFlightPrimaryRef.current = null;
        }
      };

      setSearchParams(
        (current) => {
          if (current.get("preset") === primaryId) {
            return current;
          }
          const next = new URLSearchParams(current);
          next.set("preset", primaryId);
          return next;
        },
        { replace: true },
      );

      const restoreAppliedAfterFailedApply = () => {
        clearInFlightIfCurrent();
        if (priorAppliedId && priorUrlPresetId === priorAppliedId) {
          appliedPresetRef.current = priorAppliedId;
          setAppliedPresetId(priorAppliedId);
          setAppliedPresetIds(priorAppliedIds);
          setPendingPresetIds(priorAppliedIds);
          setSearchParams(
            (current) => {
              if (current.get("preset") === priorAppliedId) {
                return current;
              }
              const next = new URLSearchParams(current);
              next.set("preset", priorAppliedId);
              return next;
            },
            { replace: true },
          );
          return;
        }
        // No prior successful apply matching URL: leave applied cleared and sync URL
        // so silent reuse cannot stick on loadedPresetId !== appliedPresetId.
        appliedPresetRef.current = null;
        setAppliedPresetId(null);
        setAppliedPresetIds([]);
        setPendingPresetIds([]);
        setSearchParams(
          (current) => {
            if (!current.has("preset")) {
              return current;
            }
            const next = new URLSearchParams(current);
            next.delete("preset");
            return next;
          },
          { replace: true },
        );
      };

      const run = async () => {
        const presetsById = new Map(presets.map((entry) => [entry.id, entry]));
        const resolved = await resolvePresetPlayAreas(presetsById, orderedIds);
        if (abandonIfStale()) {
          return;
        }
        if (!resolved.ok) {
          // Do not commit settings; restore prior applied ids or clear URL mismatch.
          setError(resolved.message);
          restoreAppliedAfterFailedApply();
          return;
        }

        const preset = presetsById.get(primaryId);
        if (!preset) {
          setError(`Unknown preset: ${primaryId}`);
          restoreAppliedAfterFailedApply();
          return;
        }

        requestMap();
        const draft = gamePresetToCreateSessionDraft(preset);
        let customMatchingAreas =
          draft.customMatchingAreas ?? draft.advancedSettings.customMatchingAreas;
        const primaryArea = resolved.areas[0]!;
        const subregionId = draft.subregionId ?? draft.councilFilter;
        const unit = draft.distanceUnit;
        let nextPackPlayArea: {
          area: GameArea;
          packId: RegionPackId;
          subregionId: string | undefined;
        } | null = null;

        if (draft.regionPackId) {
          const boundaryTask = createLoadTask({
            label: "Loading region boundaries",
            global: true,
            cancellable: false,
          });
          try {
            const boundaries = await loadRegionPackSessionBoundaries(
              draft.regionPackId,
              subregionId,
              boundaryTask.root,
            );
            if (abandonIfStale()) {
              boundaryTask.cancel();
              return;
            }
            boundaryTask.complete();
            customMatchingAreas = boundaries.customMatchingAreas;
            if (!draft.gameArea) {
              nextPackPlayArea = {
                area: primaryArea,
                packId: draft.regionPackId,
                subregionId,
              };
            }
          } catch (loadError) {
            if (abandonIfStale()) {
              boundaryTask.cancel();
              return;
            }
            boundaryTask.fail(loadError);
            setError(
              loadError instanceof Error
                ? loadError.message
                : "Couldn't load region boundary data.",
            );
            restoreAppliedAfterFailedApply();
            return;
          }
        }

        if (abandonIfStale()) {
          return;
        }

        const importedArea =
          resolved.areas.length === 1 ? primaryArea : unionGameAreas(resolved.areas);
        const resolvedGameSize = recommendGameSize(importedArea, unit);
        const draftCustomCategories =
          draft.customCategories ?? draft.advancedSettings.customCategories ?? [];
        const resolvedAdvanced = {
          ...defaultAdvancedSessionSettings(resolvedGameSize, unit),
          ...draft.advancedSettings,
          customMatchingAreas,
          customCategories: draft.regionPackId
            ? mergeRegionPackFlavorCategories(draftCustomCategories, draft.regionPackId)
            : draftCustomCategories,
          customLocationPins: draft.customLocationPins ?? draft.advancedSettings.customLocationPins,
          hidingZoneRadiusMeters: hidingZoneRadiusMeters(resolvedGameSize, unit),
        };

        if (draft.regionPackId) {
          setRegionPackId(draft.regionPackId);
          setRegionPackSubregionId(subregionId);
          packPlayAreaRef.current = nextPackPlayArea;
        } else {
          setRegionPackId(undefined);
          setRegionPackSubregionId(undefined);
          packPlayAreaRef.current = null;
        }

        setGameSizeUserOverrode(false);
        setGameSize(resolvedGameSize);
        setDistanceUnit(unit);
        resetSilentReuseOverlayRef.current();
        setAdvancedSettings(resolvedAdvanced);
        setSelectedPlaceId(null);
        setSelectedPlace(null);
        setSearchResults([]);
        setSelectedAreas([]);
        if (draft.transitMetroId) {
          setTransitMetroOverride(draft.transitMetroId);
        }
        if (draft.sessionTier) {
          setTierManuallySet(true);
          setSessionTier(draft.sessionTier);
        }
        setImportedGameArea(importedArea);
        resetManualFraming();
        applyFocusToGameArea(importedArea);
        setMapFocusToken((token) => token + 1);
        if (draft.placeLabel) {
          setLocationQuery(draft.placeLabel);
        }
        setAppliedPresetId(primaryId);
        setAppliedPresetIds([...orderedIds]);
        // Keep chips the user added during a slow apply; they remain an edit buffer.
        setPendingPresetIds((current) => {
          const extras = current.filter((id) => !orderedIds.includes(id));
          return [...orderedIds, ...extras];
        });
        setError(null);
        clearInFlightIfCurrent();
        setSearchParams(
          (current) => {
            if (current.get("preset") === primaryId) {
              return current;
            }
            const next = new URLSearchParams(current);
            next.set("preset", primaryId);
            return next;
          },
          { replace: true },
        );
      };

      void run();
    },
    [applyFocusToGameArea, presets, requestMap, resetManualFraming, setSearchParams],
  );

  const selectPreset = useCallback(
    (presetId: string) => {
      // Do not clear applied ids here: that opened a window where URL still named
      // the prior preset while appliedPresetId was null (silent-reuse stall).
      applyPresets([presetId]);
    },
    [applyPresets],
  );

  const onPendingPresetAdd = useCallback((presetId: string) => {
    setPendingPresetIds((current) =>
      current.includes(presetId) ? current : [...current, presetId],
    );
  }, []);

  const onPendingPresetRemove = useCallback((presetId: string) => {
    setPendingPresetIds((current) => current.filter((id) => id !== presetId));
  }, []);

  const onApplyPendingPresets = useCallback(() => {
    applyPresets(pendingPresetIds);
  }, [applyPresets, pendingPresetIds]);

  const clearLoadedPreset = useCallback(() => {
    presetApplyGenerationRef.current += 1;
    appliedPresetRef.current = null;
    applyInFlightPrimaryRef.current = null;
    setAppliedPresetId(null);
    setAppliedPresetIds([]);
    setPendingPresetIds([]);
    setSearchParams(
      (current) => {
        if (!current.has("preset")) {
          return current;
        }
        const next = new URLSearchParams(current);
        next.delete("preset");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  useEffect(() => {
    const presetId = searchParams.get("preset");
    if (!presetId) {
      appliedPresetRef.current = null;
      setAppliedPresetId(null);
      setAppliedPresetIds([]);
      // Leave pendingPresetIds: it is the Where edit buffer, not URL-backed.
      return;
    }

    if (appliedPresetRef.current === presetId) {
      return;
    }

    // In-flight apply owns a different primary; do not re-apply a lagging URL id.
    if (applyInFlightPrimaryRef.current != null && applyInFlightPrimaryRef.current !== presetId) {
      return;
    }

    if (!presets.some((entry) => entry.id === presetId)) {
      return;
    }

    applyPresets([presetId]);
  }, [applyPresets, presets, searchParams]);

  const applyPlace = useCallback(
    (place: GeocodedPlace, options?: { loadMatchingPreset?: boolean }) => {
      if (options?.loadMatchingPreset !== false) {
        const matchedPreset = matchGamePresetForPlace(presets, place);
        if (matchedPreset) {
          selectPreset(matchedPreset.id);
          return;
        }
      }

      requestMap();
      clearLoadedPreset();
      setImportedGameArea(null);
      setSelectedPlaceId(place.id);
      setSelectedPlace(place);
      setLocationQuery(place.displayName);
      framing.resetManualFraming();
      framing.applyFocusToGameArea(placeToGameArea(place));
      setMapFocusToken((token) => token + 1);
      setError(null);
    },
    [clearLoadedPreset, framing, presets, requestMap, selectPreset, setMapFocusToken],
  );

  const requestLocationBias = useCallback(() => {
    setLocationBusy(true);
    setLocationStatus(null);
    setLocationStatusTone(null);
    const requestId = beginLocationBias();
    void requestLocationAccess({ highAccuracy: false, userGesture: true })
      .then(async (reading) => {
        userLocationRef.current = [reading.lat, reading.lng];
        requestMap();
        const keepExistingArea = Boolean(
          importedGameArea || selectedAreas.length > 0 || framing.userFramed,
        );
        if (keepExistingArea) {
          framing.applyFocusBounds(gpsReadingToFocusBounds(reading.lat, reading.lng));
          setMapFocusToken((token) => token + 1);
          return;
        }

        const places = await suggestPlacesAtPoint([reading.lat, reading.lng]);
        if (!isLatestLocationBias(requestId)) {
          return;
        }
        if (places.length === 0) {
          framing.resetManualFraming();
          framing.applyFocusBounds(gpsReadingToFocusBounds(reading.lat, reading.lng));
          setMapFocusToken((token) => token + 1);
          return;
        }

        setSearchResults(places.length > 1 ? places : []);
        applyPlace(places[0]!, { loadMatchingPreset: places.length === 1 });
      })
      .catch(() => {
        if (!isLatestLocationBias(requestId)) {
          return;
        }
        setLocationStatus("Couldn't use your location.");
        setLocationStatusTone("halt");
      })
      .finally(() => {
        if (isLatestLocationBias(requestId)) {
          setLocationBusy(false);
        }
      });
  }, [
    beginLocationBias,
    framing,
    importedGameArea,
    isLatestLocationBias,
    requestMap,
    selectedAreas,
    applyPlace,
    setMapFocusToken,
  ]);

  const openMapAtLocation = useCallback(() => {
    requestMap();
    void requestLocationAccess({ highAccuracy: false, userGesture: true })
      .then((reading) => {
        if (!Number.isFinite(reading.lat) || !Number.isFinite(reading.lng)) {
          return;
        }
        userLocationRef.current = [reading.lat, reading.lng];
        framing.applyFocusBounds(gpsReadingToFocusBounds(reading.lat, reading.lng));
        setMapFocusToken((token) => token + 1);
      })
      .catch(() => {});
  }, [framing, requestMap]);

  const bootstrapHostAuth = useCallback(async (signal?: { cancelled: boolean }) => {
    if (!isFirebaseConfigured()) {
      return;
    }
    setHostAuthError(null);
    try {
      const user = await ensureFreshAnonymousUser();
      if (signal?.cancelled) {
        return;
      }
      setHostHasAccessClaim(await hasAccessClaim(user));
      setHostAuthReady(true);
    } catch {
      if (signal?.cancelled) {
        return;
      }
      setHostHasAccessClaim(false);
      setHostAuthReady(false);
      setHostAuthError("Couldn't sign in to create a session. Tap Retry.");
    }
  }, []);

  useEffect(() => {
    const signal = { cancelled: false };
    void bootstrapHostAuth(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [bootstrapHostAuth]);

  const retryHostAuth = useCallback(() => {
    void bootstrapHostAuth();
  }, [bootstrapHostAuth]);

  const inferredTransitMetroId = useMemo(() => {
    const gameArea =
      importedGameArea ??
      (selectedPlace && !framing.userFramed
        ? placeToGameArea(selectedPlace)
        : framing.manualGameArea);

    if (!gameArea) {
      return "";
    }

    return inferTransitMetroId(gameArea) ?? "";
  }, [framing.manualGameArea, framing.userFramed, importedGameArea, selectedPlace]);
  const [transitMetroInferenceSeed, setTransitMetroInferenceSeed] =
    useState(inferredTransitMetroId);

  useEffect(() => {
    if (inferredTransitMetroId !== transitMetroInferenceSeed) {
      setTransitMetroInferenceSeed(inferredTransitMetroId);
      setTransitMetroOverride(null);
    }
  }, [inferredTransitMetroId, transitMetroInferenceSeed]);

  const transitMetroId = transitMetroOverride ?? inferredTransitMetroId;
  const canSelectPremiumTier = canSelectPremiumSessionTier(premiumEntitlements, hostHasAccessClaim);
  const autoSessionTier = useMemo((): SessionTier => {
    if (searchParams.get("tier") === "premium" && canSelectPremiumTier) {
      return "premium";
    }

    if (shouldDefaultSessionTierToPremium(premiumEntitlements, hostHasAccessClaim)) {
      return "premium";
    }

    return "free";
  }, [canSelectPremiumTier, hostHasAccessClaim, premiumEntitlements, searchParams]);
  const activeSessionTier = tierManuallySet ? sessionTier : autoSessionTier;
  const {
    packCreditsLabel,
    packPremiumFlow,
    paidPremiumHost,
    resolvedSessionTier,
    requiresPremiumSignIn,
    showPremiumUnlockPanel,
    visibleTierOptions,
    resolveSubmitTier,
    validatePremiumHostSubmit,
  } = usePremiumHostEligibility({
    searchParams,
    setSearchParams,
    sessionTier: activeSessionTier,
    premiumEntitlements,
    hostHasAccessClaim,
  });
  const castleSiegeCreateIntent = castleSiegeFlagEnabled && sessionMode === "castleSiege";
  const createRequiresPremiumSignIn = castleSiegeCreateIntent ? false : requiresPremiumSignIn;
  const createShowPremiumUnlockPanel = castleSiegeCreateIntent ? false : showPremiumUnlockPanel;
  const showAccessCodeField = createShowPremiumUnlockPanel && accessCodeExpanded;

  const previewGameArea = useMemo(() => {
    if (importedGameArea) {
      return importedGameArea;
    }

    if (selectedPlace && !framing.userFramed) {
      return placeToGameArea(selectedPlace);
    }

    return framing.manualGameArea;
  }, [framing.manualGameArea, framing.userFramed, importedGameArea, selectedPlace]);

  const manualFramingActive = !importedGameArea && (!selectedPlace || framing.userFramed);

  const handleUserViewportFramed = useCallback(() => {
    if ((selectedPlace || importedGameArea) && !framing.userFramed) {
      return;
    }

    framing.handleUserViewportFramed();
  }, [framing, importedGameArea, selectedPlace]);

  const mapFocusBounds = useMemo(() => {
    if (importedGameArea) {
      return framing.focusBounds;
    }

    if (selectedPlace && !framing.userFramed) {
      return placeToFocusBounds(selectedPlace);
    }

    return framing.focusBounds;
  }, [framing.focusBounds, framing.userFramed, importedGameArea, selectedPlace]);

  const mapPreviewGameArea = useMemo(() => {
    const areas = [...selectedAreas];
    if (previewGameArea) {
      areas.push(previewGameArea);
    }

    if (areas.length === 0) {
      return null;
    }

    if (areas.length === 1) {
      return areas[0] ?? null;
    }

    return unionGameAreas(areas);
  }, [previewGameArea, selectedAreas]);

  const draftGameAreaFingerprint = useMemo(
    () => playAreaAttachFingerprint(mapPreviewGameArea),
    [mapPreviewGameArea],
  );

  const { resetSilentReuseOverlay } = useSilentPresetDataReuse({
    draftGameArea: mapPreviewGameArea,
    draftGameAreaFingerprint,
    presets,
    loadedPresetId,
    appliedPresetId,
    appliedPresetIds,
    regionPackId,
    regionPackSubregionId,
    setAdvancedSettings,
    setRegionPackId,
    setRegionPackSubregionId,
    setTransitMetroOverride,
    presetApplyGenerationRef,
  });
  useLayoutEffect(() => {
    resetSilentReuseOverlayRef.current = resetSilentReuseOverlay;
  });

  const addCurrentArea = () => {
    if (!previewGameArea) {
      setError("Frame or search for an area before adding another.");
      return;
    }

    requestMap();
    setSelectedAreas((current) => [...current, previewGameArea]);
    setImportedGameArea(null);
    setSelectedPlaceId(null);
    setSelectedPlace(null);
    setSearchResults([]);
    setLocationQuery("");
    framing.resetManualFraming();
    setError(null);
  };

  const removeSelectedArea = (index: number) => {
    setSelectedAreas((current) => current.filter((_, itemIndex) => itemIndex !== index));
  };

  const applyImportedBoundary = (gameArea: GameArea, filename: string) => {
    requestMap();
    clearLoadedPreset();
    setImportedGameArea(gameArea);
    setSelectedPlaceId(null);
    setSelectedPlace(null);
    setSearchResults([]);
    setLocationQuery(filename);
    framing.resetManualFraming();
    framing.applyFocusToGameArea(gameArea);
    setError(null);
  };

  const handleBoundaryImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    requestMap();
    setImportLoading(true);
    setError(null);

    const task = createLoadTask({ label: "Importing boundary", global: true, cancellable: false });
    const loaderStage = task.stage({
      kind: "fetch",
      label: "Loading importer",
      historyKey: "import:loader",
    });
    const convertStage = task.stage({
      kind: "compute",
      label: "Converting boundary",
      historyKey: "import:convert",
      sizeBucket: sizeBucket(file.size / 1024),
    });
    try {
      loaderStage.start();
      const { parseBoundaryFile } = await loadKmzImport();
      loaderStage.finish();
      convertStage.start();
      const gameArea = await parseBoundaryFile(file);
      task.complete();
      applyImportedBoundary(gameArea, file.name);
    } catch (nextError) {
      task.fail(nextError);
      setError(
        isChunkLoadError(nextError)
          ? "Couldn't load the importer. Check your connection and try again."
          : nextError instanceof Error
            ? nextError.message
            : "Could not import boundary file.",
      );
    }
    setImportLoading(false);
  };

  const handleSearch = async () => {
    const trimmed = locationQuery.trim();
    if (trimmed.length < 2) {
      setError("Enter a city, county, state, or country.");
      return;
    }

    requestMap();
    const requestId = beginRequest();
    const task = createLoadTask({ label: "Searching places", signal: requestSignal() });
    setSearchTask(task);
    setSearchLoading(true);
    setError(null);

    const outcome = await searchPlacesSettled(trimmed, {
      near: userLocationRef.current ?? undefined,
      signal: task.signal,
      node: task.root,
    });
    if (task.signal.aborted) {
      task.cancel();
      if (isLatestRequest(requestId)) {
        setSearchLoading(false);
      }
      return;
    }
    if (outcome.ok) {
      task.complete();
    } else {
      task.fail();
    }
    if (!isLatestRequest(requestId)) {
      return;
    }
    setSearchLoading(false);
    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }
    if (outcome.places.length === 0) {
      setSearchResults([]);
      setError("No matching places found. Try a more specific name.");
      return;
    }

    setSearchResults(outcome.places.length > 1 ? outcome.places : []);
    applyPlace(outcome.places[0]!, { loadMatchingPreset: outcome.places.length === 1 });
  };

  const hasExplicitGameArea = Boolean(
    importedGameArea || framing.manualGameArea || selectedPlace || selectedAreas.length > 0,
  );

  const confirmSession = async () => {
    if (!hasExplicitGameArea) {
      setError(MISSING_GAME_AREA_ERROR);
      return;
    }

    setLoading(true);
    setError(null);
    setAccessCodeError(null);
    const task = createLoadTask({ label: "Creating game", cancellable: false });
    const playAreaStage = task.stage(CREATE_STAGES.playArea);
    setCreateTask(task);

    /** Resolves true once the session exists; false when validation stopped it. */
    const submitSession = async (): Promise<boolean> => {
      playAreaStage.start();
      const manualArea =
        framing.userFramed &&
        framing.manualGameArea &&
        boundingBoxHasMinimumSpan(gameAreaToBoundingBox(framing.manualGameArea))
          ? framing.manualGameArea
          : null;
      const draftArea = importedGameArea
        ? importedGameArea
        : manualArea
          ? manualArea
          : selectedPlace
            ? placeToGameArea(selectedPlace)
            : framing.manualGameArea;

      const areasForSession = draftArea ? [...selectedAreas, draftArea] : selectedAreas;

      const gameArea =
        areasForSession.length === 0
          ? null
          : areasForSession.length === 1
            ? areasForSession[0]!
            : unionGameAreas(areasForSession);

      if (!gameArea) {
        setError(MISSING_GAME_AREA_ERROR);
        return false;
      }
      playAreaStage.finish();

      const metroId = transitMetroId || undefined;
      const tier = resolveSubmitTier();
      // Phase 1: Castle Siege stays on free createRemoteSession (premium callable has no mode bag).
      // Derive before access-code unlock / premium host validation so those gates see free tier.
      const castleSiegeCreate =
        castleSiegeFlagEnabled && sessionMode === "castleSiege"
          ? ({
              mode: "castleSiege",
              hostCastleSiegeRole,
              seriesLength,
              setupMode,
            } satisfies CreateRemoteSessionOptions)
          : undefined;
      const createTier = castleSiegeCreate !== undefined ? ("free" as const) : tier;
      let useAccessClaimForPremium = hostHasAccessClaim;

      if (createTier === "premium" && !useAccessClaimForPremium && !paidPremiumHost) {
        const trimmedCode = accessCode.trim();
        if (!trimmedCode) {
          setAccessCodeError("Unlock premium or enter a host access code.");
          return false;
        }

        setVerifyingAccess(true);
        const verifyStage = task.stage(CREATE_STAGES.verifyAccess).start();
        let grantError: string | null = null;
        try {
          await grantAccess(trimmedCode);
          verifyStage.finish();
          setHostHasAccessClaim(true);
          useAccessClaimForPremium = true;
        } catch (nextError) {
          grantError = nextError instanceof Error ? nextError.message : "Invalid access code.";
        }
        setVerifyingAccess(false);
        if (grantError !== null) {
          setAccessCodeError(grantError);
          return false;
        }
      }

      const rulesPatch = {
        ...sessionRulesPatchFromAdvancedSettings(gameSize, advancedSettings, distanceUnit),
        ...(regionPackId
          ? {
              regionPackId,
              bundledGeoRevision: BUNDLED_REGION_PACK_GEO_REVISION,
              playAreaFromPack:
                gameArea === packPlayAreaRef.current?.area &&
                regionPackId === packPlayAreaRef.current.packId &&
                regionPackSubregionId === packPlayAreaRef.current.subregionId,
              ...(regionPackSubregionId ? { regionPackSubregionId } : {}),
            }
          : {}),
        ...(selectedPlace?.displayName?.trim() || locationQuery.trim()
          ? {
              gameAreaLabel: selectedPlace?.displayName.trim() || locationQuery.trim(),
            }
          : {}),
      };

      const signInStage = isFirebaseConfigured() ? task.stage(CREATE_STAGES.signIn) : undefined;
      const createStage = isFirebaseConfigured() ? task.stage(CREATE_STAGES.create) : undefined;
      const areasStage = lowPowerMode ? undefined : task.stage(CREATE_STAGES.matchingAreas);
      let gameId = LOCAL_SESSION_ID;
      if (isFirebaseConfigured()) {
        signInStage?.start();
        const user = await retryAsync(() => ensureFreshAnonymousUser());
        signInStage?.finish();
        createStage?.start();
        const premiumSubmitError = validatePremiumHostSubmit(
          user,
          createTier,
          useAccessClaimForPremium,
        );
        if (premiumSubmitError) {
          setError(premiumSubmitError);
          return false;
        }

        const usePremiumCallable =
          createTier === "premium" &&
          !useAccessClaimForPremium &&
          paidPremiumHost &&
          castleSiegeCreate === undefined;
        const session = usePremiumCallable
          ? await retryAsync(() =>
              createPremiumRemoteSession({
                gameArea,
                hostUid: user.uid,
                tier: createTier,
                transitMetroId: metroId,
                transitStationFilter,
                hostRole: playerRole,
                gameSize,
                rulesPatch,
                distanceUnit,
                hostAppVersion: APP_VERSION,
              }),
            )
          : await retryAsync(() =>
              createRemoteSession(
                gameArea,
                user.uid,
                createTier,
                metroId,
                playerRole,
                gameSize,
                rulesPatch,
                distanceUnit,
                APP_VERSION,
                {
                  ...castleSiegeCreate,
                  transitStationFilter,
                },
              ),
            );
        createStage?.finish();
        gameId = session.id;
        setSession(session, user.uid);
        setPremiumApiContext(session);
        emitSessionStartedActivity(session.id, user.uid);
      } else {
        const localSession = {
          id: LOCAL_SESSION_ID,
          code: generateLocalCode(),
          gameArea,
          createdAt: new Date().toISOString(),
          memberUids: [],
          memberRoles: { local: playerRole },
          gameSize,
          distanceUnit,
          tier: "free" as const,
          transitMetroId: metroId,
          transitStationFilter,
          ...rulesPatch,
          hidingZoneRadiusMeters:
            rulesPatch.hidingZoneRadiusMeters ?? hidingZoneRadiusMeters(gameSize, distanceUnit),
        };
        useTimerStore.getState().clearTimer(LOCAL_SESSION_ID);
        setSession(localSession, "local");
        setPremiumApiContext(localSession);
        emitSessionStartedActivity(LOCAL_SESSION_ID, "local");
      }

      track(ANALYTICS_EVENTS.session_created, {
        gameId,
        tier: isFirebaseConfigured() ? tier : "free",
        gameSize,
        role: playerRole,
      });

      if (!lowPowerMode) {
        areasStage?.start();
        const matchingAreas = await resolveSessionMatchingAreas({
          regionPackId,
          regionPackSubregionId,
          customMatchingAreas: advancedSettings.customMatchingAreas,
        });
        preloadGameAreaCaches(gameArea, matchingAreas, regionPackId, tier, regionPackSubregionId);
        void loadSeaLevelProgressive()
          .then(({ startSeaLevelBackgroundSampling }) => {
            startSeaLevelBackgroundSampling(gameArea, { regionPackId });
          })
          .catch(() => {});
        void preloadCriticalGameAreaCaches(gameArea, matchingAreas, regionPackId);
      }
      navigate("/map");
      return true;
    };

    try {
      // A validation stop is not a timed outcome, so it cancels rather than completes.
      if (await submitSession()) {
        task.complete();
      } else {
        task.cancel();
      }
    } catch (nextError) {
      task.fail(nextError);
      setError(nextError instanceof Error ? nextError.message : "Couldn't create session.");
    }
    setLoading(false);
  };

  const confirmSessionRef = useRef(confirmSession);
  useLayoutEffect(() => {
    confirmSessionRef.current = confirmSession;
  });

  const handleConfirm = () =>
    void runLocked(async () => {
      await confirmSessionRef.current();
    });

  const confirmBusy = loading || isSubmitting;
  const confirmLabel = verifyingAccess ? "Verifying…" : confirmBusy ? "Creating…" : "Create game";

  const handleLocationQueryChange = (value: string) => {
    setLocationQuery(value);
    setSelectedPlaceId(null);
    setSelectedPlace(null);
    setImportedGameArea(null);
  };

  const handleFramingModalConfirm = (result: Parameters<typeof framing.loadFramingResult>[0]) => {
    requestMap();
    clearLoadedPreset();
    setImportedGameArea(null);
    setSelectedPlaceId(null);
    setSelectedPlace(null);
    framing.loadFramingResult(result);
  };

  const handleAccessCodeChange = (value: string) => {
    setAccessCode(value);
    setAccessCodeError(null);
  };

  const handlePlayerRoleChange = useCallback((role: PlayerRole) => {
    startTransition(() => {
      setPlayerRole(role);
    });
  }, []);

  const handleSessionModeChange = useCallback((mode: SessionMode) => {
    startTransition(() => {
      setSessionMode(mode);
    });
  }, []);

  const handleSeriesLengthChange = useCallback((value: 1 | 3) => {
    startTransition(() => {
      setSeriesLength(value);
    });
  }, []);

  const handleSetupModeChange = useCallback((value: "pregame" | "fairSplit") => {
    startTransition(() => {
      setSetupMode(value);
    });
  }, []);

  const handleHostCastleSiegeRoleChange = useCallback((value: "teamA" | "teamB") => {
    startTransition(() => {
      setHostCastleSiegeRole(value);
    });
  }, []);

  const handleSessionTierChange = (tier: SessionTier) => {
    startTransition(() => {
      setTierManuallySet(true);
      setSessionTier(tier);
      setAccessCodeError(null);
    });
  };

  const handleDistanceUnitChange = (unit: DistanceUnit) => {
    startTransition(() => {
      setDistanceUnit(unit);
      setAdvancedSettings(defaultAdvancedSessionSettings(gameSize, unit));
    });
  };

  const handlePremiumSignedIn = () => {
    void refreshPremiumEntitlements();
  };

  return {
    navigate,
    mapStyle,
    setMapStyle,
    framing,
    framingModalOpen,
    setFramingModalOpen,
    bundledPresetSelectGroups,
    favouritePresetSelectOptions,
    userPresets,
    presetsForSearch: presets,
    loadedPresetId,
    loadedPreset,
    appliedPresetIds,
    pendingPresetIds,
    selectPreset,
    applyPresets,
    onPendingPresetAdd,
    onPendingPresetRemove,
    onApplyPendingPresets,
    loading: confirmBusy,
    createTask,
    verifyingAccess,
    searchLoading,
    searchTask,
    importLoading,
    importFileInputRef,
    locationQuery,
    searchResults,
    selectedPlaceId,
    selectedPlace,
    selectedAreas,
    previewGameArea,
    manualFramingActive,
    mapRequested: mapMount.mapRequested,
    mapMounted: mapMount.mapMounted,
    requestMap,
    openMapAtLocation,
    handleMapMounted: mapMount.handleMapMounted,
    mapFocusBounds,
    mapFocusToken,
    mapPreviewGameArea,
    transitMetroId,
    transitStationFilter,
    regionPackId,
    regionPackSubregionId,
    metros,
    setTransitMetroOverride,
    setTransitStationFilter,
    playerRole,
    handlePlayerRoleChange,
    castleSiegeFlagEnabled,
    sessionMode,
    handleSessionModeChange,
    seriesLength,
    handleSeriesLengthChange,
    setupMode,
    handleSetupModeChange,
    hostCastleSiegeRole,
    handleHostCastleSiegeRoleChange,
    gameSize,
    gameSizeUserOverrode,
    distanceUnit,
    advancedSettings,
    setAdvancedSettings,
    sessionTier,
    premiumEntitlements,
    accessCode,
    accessCodeError,
    accessCodeExpanded,
    setAccessCodeExpanded,
    error,
    confirmLabel,
    hostAuthReady,
    hostAuthError,
    retryHostAuth,
    resolvedSessionTier,
    visibleTierOptions,
    packCreditsLabel,
    packPremiumFlow,
    requiresPremiumSignIn: createRequiresPremiumSignIn,
    showPremiumUnlockPanel: createShowPremiumUnlockPanel,
    showAccessCodeField,
    handleGameSizeChange,
    handleGameSizeUserOverride,
    handleUserViewportFramed,
    addCurrentArea,
    removeSelectedArea,
    handleBoundaryImport,
    handleSearch,
    handleConfirm,
    applyPlace,
    handleLocationQueryChange,
    handleFramingModalConfirm,
    handleAccessCodeChange,
    handleSessionTierChange,
    handleDistanceUnitChange,
    handlePremiumSignedIn,
    requestLocationBias,
    locationStatus,
    locationStatusTone,
    locationBusy,
  };
}
