import { type Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Map, { type MapRef } from "react-map-gl/maplibre";
import {
  createMapBounds,
  type MapBoundsExpression,
  type MapLatLng,
  toMapBounds,
} from "@/domain/map/mapBounds";
import "maplibre-gl/dist/maplibre-gl.css";
import "@/styles/map-touch-gestures.css";
import mapLibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  mapLibreRuntimeOptions,
  preferLeanMapRuntime,
} from "@/domain/device/perf/mapLibreRuntimeOptions";
import { isUsableMapBounds } from "@/domain/geometry/gameArea/geometry";
import { getBasemapSurface, getMapLibreStyle } from "@/domain/map/basemap";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_LNGLAT } from "@/domain/map/basemap/defaultMapCenter";
import { choosePlacementCameraMotion } from "@/domain/map/camera/choosePlacementCameraMotion";
import { computeFramedCenterZoomMapLibre } from "@/domain/map/camera/computeFramedCenterZoomMapLibre";
import { focusBoundsToLngLatBounds } from "@/domain/map/camera/focusBoundsToLngLatBounds";
import { isLargeCameraJumpMapLibre } from "@/domain/map/camera/isLargeCameraJumpMapLibre";
import { MAP_CAMERA_HOME_ORIENTATION } from "@/domain/map/camera/mapCameraHome";
import { mapFocusApplyDependencyKeys } from "@/domain/map/camera/mapFocusApplyDeps";
import { shouldApplyMapFocus } from "@/domain/map/camera/mapFocusPolicy";
import { resolveMapPitchDegrees } from "@/domain/map/camera/resolveMapPitchDegrees";
import { stopMapCameraEase } from "@/domain/map/camera/stopMapCameraEase";
import {
  attachMapLibreShaderCompileWindowListener,
  isMapLibreShaderCompileFailure,
} from "@/domain/map/runtime/mapLibreShaderCompileFailure";
import { attachMapWebGlContextLostListener } from "@/domain/map/runtime/mapWebGlContextLoss";
import { useMotionProfile } from "@/hooks/motion/useMotionProfile";
import { captureMapWebGlContextLostOnce } from "@/services/core/analytics/clientErrors";
import { registerMapLibreMap } from "@/services/geo/maplibre/mapLibreMapRegistry";
import {
  MapFeatureHitTestBridge,
  MapFeatureHitTestProvider,
} from "../helpers/MapFeatureHitTestContext";
import { useMapLibreMarkerImages } from "../helpers/mapLibreIconRegistry";
import { useMapLibreMap } from "../helpers/useMapLibreMap";
import { MapChromeListener } from "./MapChromeListener";
import { MapNavControlStack } from "./MapNavControlStack";
import { MapWebGlContextLostBanner } from "./MapWebGlContextLostBanner";
import type { MapViewMapLibreProps } from "./mapViewTypes";

setWorkerUrl(mapLibreWorkerUrl);

function centerToLngLat(center: MapLatLng | undefined): [number, number] {
  if (center == null) {
    return DEFAULT_MAP_LNGLAT;
  }
  if (Array.isArray(center)) {
    const [lat, lng] = center;
    return [lng, lat];
  }
  if (
    typeof center === "object" &&
    "lat" in center &&
    "lng" in center &&
    typeof center.lat === "number" &&
    typeof center.lng === "number"
  ) {
    return [center.lng, center.lat];
  }
  if (import.meta.env.DEV) {
    throw new Error(`MapViewMapLibre: unsupported LatLngExpression ${String(center)}`);
  }
  return DEFAULT_MAP_LNGLAT;
}

function MapLibreMarkerImagesLoader() {
  useMapLibreMarkerImages();
  return null;
}

function mapBoundsFromMapLibre(map: MapLibreMap) {
  const b = map.getBounds();
  return createMapBounds({
    south: b.getSouth(),
    west: b.getWest(),
    north: b.getNorth(),
    east: b.getEast(),
  });
}

function MapFocus({
  focusBounds,
  focusMinZoom,
  focusMaxZoom,
  fitBoundsMode,
  recenterToken = 0,
  orientationResetToken = 0,
  fitBoundsPadding: fitBoundsPaddingProp,
  focusPaddingBias,
  focusPaddingTopBias,
  preferFly = false,
}: {
  focusBounds: MapBoundsExpression | null;
  focusMinZoom?: number;
  focusMaxZoom?: number;
  fitBoundsMode: "once" | "always";
  recenterToken: number;
  /** Compass-only — never share with placement auto-reframe tokens. */
  orientationResetToken?: number;
  fitBoundsPadding?: [number, number];
  focusPaddingBias?: number;
  focusPaddingTopBias?: number;
  preferFly?: boolean;
}) {
  const mapRef = useMapLibreMap();
  const { prefersReducedMotion } = useMotionProfile();
  const hasFittedRef = useRef(false);
  const lastRecenterRef = useRef(recenterToken);
  const lastOrientationRef = useRef(orientationResetToken);
  const preferFlyRef = useRef(preferFly);
  const focusBoundsRef = useRef(focusBounds);
  const focusPaddingBiasRef = useRef(focusPaddingBias);
  const focusPaddingTopBiasRef = useRef(focusPaddingTopBias);
  const focusMinZoomRef = useRef(focusMinZoom);
  const focusMaxZoomRef = useRef(focusMaxZoom);
  const animate = !prefersReducedMotion;
  const padY = fitBoundsPaddingProp?.[0] ?? 32;
  const padX = fitBoundsPaddingProp?.[1] ?? 32;
  const applyDependencyKeys = mapFocusApplyDependencyKeys({
    fitBoundsMode,
    animate,
    focusBounds,
    focusPaddingBias,
    focusPaddingTopBias,
    focusMaxZoom,
    focusMinZoom,
    padX,
    padY,
    recenterToken,
  });

  useEffect(() => {
    preferFlyRef.current = preferFly;
    focusBoundsRef.current = focusBounds;
    focusPaddingBiasRef.current = focusPaddingBias;
    focusPaddingTopBiasRef.current = focusPaddingTopBias;
    focusMinZoomRef.current = focusMinZoom;
    focusMaxZoomRef.current = focusMaxZoom;
  }, [preferFly, focusBounds, focusPaddingBias, focusPaddingTopBias, focusMinZoom, focusMaxZoom]);

  useEffect(() => {
    const map = mapRef.getMap();
    const handleDragStart = () => {
      // Interrupt flyTo/easeTo only — never map.stop() (resets TouchPan/TouchZoom).
      stopMapCameraEase(map);
    };

    map.on("dragstart", handleDragStart);
    return () => {
      map.off("dragstart", handleDragStart);
    };
  }, [mapRef]);

  // once-mode omits live bounds/zoom/bias from deps (refs) so identity churn
  // cannot abort an in-flight ease via effect cleanup — intentional.
  useEffect(() => {
    // Apply-time values always from refs (synced above). Deps differ by mode:
    // once → presence/token only; always → live bounds/bias/zoom.
    const map = mapRef.getMap();
    const orientationRequested = orientationResetToken !== lastOrientationRef.current;
    const homeOrientation = orientationRequested ? MAP_CAMERA_HOME_ORIENTATION : null;

    const levelOrientationOnly = () => {
      lastOrientationRef.current = orientationResetToken;
      if (!homeOrientation) {
        return undefined;
      }
      const orientationMotion = choosePlacementCameraMotion({
        animate,
        isLargeJump: false,
      });
      if (orientationMotion.kind === "jump") {
        map.jumpTo({ ...homeOrientation });
        return undefined;
      }
      map.easeTo({
        ...homeOrientation,
        duration: orientationMotion.durationMs,
      });
      return () => {
        stopMapCameraEase(map);
      };
    };

    const bounds = focusBoundsRef.current;
    if (!bounds) {
      // Compass reset must level even when focus bounds are unavailable.
      return orientationRequested ? levelOrientationOnly() : undefined;
    }

    const willApply = shouldApplyMapFocus({
      fitBoundsMode,
      hasFitted: hasFittedRef.current,
      recenterToken,
      lastRecenterToken: lastRecenterRef.current,
    });
    if (!willApply) {
      return orientationRequested ? levelOrientationOnly() : undefined;
    }

    map.resize();

    const paddingBias = focusPaddingBiasRef.current ?? 0;
    const paddingTopBias = focusPaddingTopBiasRef.current ?? 0;
    const minZoom = focusMinZoomRef.current;
    const maxZoom = focusMaxZoomRef.current;

    const padding = {
      top: padY + paddingTopBias,
      left: padX,
      right: padX,
      bottom: padY + paddingBias,
    };

    const mapBounds = toMapBounds(bounds);
    if (!isUsableMapBounds(mapBounds)) {
      return orientationRequested ? levelOrientationOnly() : undefined;
    }

    const lngLatBounds = focusBoundsToLngLatBounds(mapBounds);
    const framed = computeFramedCenterZoomMapLibre(map, lngLatBounds, padding, minZoom, maxZoom);
    if (!framed) {
      return orientationRequested ? levelOrientationOnly() : undefined;
    }

    lastRecenterRef.current = recenterToken;
    lastOrientationRef.current = orientationResetToken;
    hasFittedRef.current = true;

    const onMoveEnd = () => {
      map.off("moveend", onMoveEnd);
    };

    map.on("moveend", onMoveEnd);

    const { center, zoom } = framed;
    const target = homeOrientation ? { center, zoom, ...homeOrientation } : { center, zoom };
    const motion = choosePlacementCameraMotion({
      animate,
      isLargeJump: isLargeCameraJumpMapLibre(map, center, zoom, preferFlyRef.current),
    });

    if (motion.kind === "jump") {
      map.jumpTo(target);
    } else if (motion.kind === "fly") {
      map.flyTo({ ...target, duration: motion.durationMs });
    } else {
      map.easeTo({ ...target, duration: motion.durationMs });
    }

    return () => {
      // Same as dragstart: cancel ease only — map.stop() resets active pinch/pan.
      // Survival across preferFly/bounds-identity churn comes from once-mode deps
      // (refs + presence), not from skipping this cleanup.
      stopMapCameraEase(map);
      map.off("moveend", onMoveEnd);
    };
  }, [...applyDependencyKeys, mapRef, orientationResetToken]);

  return null;
}

/**
 * MapLibre shell: basemap + chrome + click/bounds + camera/focus parity.
 */
export function MapViewMapLibre({ model, children }: MapViewMapLibreProps) {
  const {
    center = DEFAULT_MAP_CENTER,
    zoom = 13,
    className,
    mapStyle = "standard",
    streetBasemap = "light",
    onBoundsChange,
    onUserViewportFramed,
    onMapClick,
    interactive = true,
    mapKey,
    chromeHudRef,
    focusBounds = null,
    focusMinZoom,
    focusMaxZoom,
    fitBoundsMode = "always",
    fitBoundsPadding,
    focusPaddingBias,
    focusPaddingTopBias,
    focusPreferFly,
    recenterToken = 0,
    showZoomControl,
    onMapStyleChange,
    showMapStyleToggle,
    showCompassControl,
    onRecenter,
  } = model;
  const mapRef = useRef<MapRef>(null);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const onUserViewportFramedRef = useRef(onUserViewportFramed);
  const onRecenterRef = useRef(onRecenter);
  const style = useMemo(() => getMapLibreStyle(mapStyle, streetBasemap), [mapStyle, streetBasemap]);
  const surface = getBasemapSurface(mapStyle, streetBasemap);
  const containerSurfaceClass =
    surface === "light" ? "jl-basemap--light" : "jl-basemap--dark-canvas";
  const satelliteGradeClass = mapStyle === "satellite" ? " jl-basemap--satellite-grade" : "";
  const [longitude, latitude] = centerToLngLat(center);
  const zoomControlEnabled = showZoomControl ?? interactive;
  // Opt-in only — admin/observer/create-session must not inherit play-map compass.
  const compassControlEnabled = showCompassControl ?? false;
  const [fallbackRecenterToken, setFallbackRecenterToken] = useState(0);
  const [orientationResetToken, setOrientationResetToken] = useState(0);
  const [glFailure, setGlFailure] = useState<null | "context-lost" | "shader-compile">(null);
  const [webGlRemountNonce, setWebGlRemountNonce] = useState(0);
  const focusRecenterToken = onRecenter ? recenterToken : fallbackRecenterToken;
  const handleCompassReset = useCallback(() => {
    // Orientation signal is compass-only; pan/zoom home uses recenter token.
    setOrientationResetToken((value) => value + 1);
    if (onRecenterRef.current) {
      onRecenterRef.current();
      return;
    }
    setFallbackRecenterToken((value) => value + 1);
  }, []);
  const detachWebGlListenerRef = useRef<(() => void) | null>(null);
  const tearDownMapRegistration = useCallback(() => {
    detachWebGlListenerRef.current?.();
    detachWebGlListenerRef.current = null;
    registerMapLibreMap(null);
  }, []);
  const enterGlFailure = useCallback(
    (kind: "context-lost" | "shader-compile") => {
      captureMapWebGlContextLostOnce();
      if (kind === "shader-compile") {
        tearDownMapRegistration();
      }
      setGlFailure(kind);
    },
    [tearDownMapRegistration],
  );
  const handleMapError = useCallback(
    (event: { error?: unknown }) => {
      if (isMapLibreShaderCompileFailure(event.error)) {
        enterGlFailure("shader-compile");
        return;
      }
      // Match react-map-gl default when onError is unset: surface non-shader map errors.
      console.error(event.error);
    },
    [enterGlFailure],
  );
  const handleWebGlRetry = useCallback(() => {
    tearDownMapRegistration();
    setGlFailure(null);
    setWebGlRemountNonce((value) => value + 1);
  }, [tearDownMapRegistration]);
  const handleWebGlReload = useCallback(() => {
    window.location.reload();
  }, []);
  const bindWebGlContextLost = useCallback(
    (map: MapLibreMap) => {
      detachWebGlListenerRef.current?.();
      detachWebGlListenerRef.current = attachMapWebGlContextLostListener(map.getCanvas(), () =>
        enterGlFailure("context-lost"),
      );
    },
    [enterGlFailure],
  );
  const mapStyleToggleEnabled =
    (showMapStyleToggle ?? Boolean(onMapStyleChange)) && Boolean(onMapStyleChange);
  const { lowPowerMode } = useMotionProfile();
  const maxPitchDegrees = resolveMapPitchDegrees(lowPowerMode);
  const pitchGesturesEnabled = interactive && maxPitchDegrees > 0;
  const touchRotateEnabled = interactive && compassControlEnabled;
  const runtimeOptions = mapLibreRuntimeOptions(lowPowerMode, preferLeanMapRuntime());

  useEffect(() => {
    onBoundsChangeRef.current = onBoundsChange;
    onUserViewportFramedRef.current = onUserViewportFramed;
    onRecenterRef.current = onRecenter;
  }, [onBoundsChange, onUserViewportFramed, onRecenter]);

  useEffect(() => {
    return attachMapLibreShaderCompileWindowListener(() => {
      enterGlFailure("shader-compile");
    });
  }, [enterGlFailure]);

  useEffect(() => {
    return () => {
      tearDownMapRegistration();
    };
  }, [tearDownMapRegistration]);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map) {
      return;
    }
    map.setMaxPitch(maxPitchDegrees);
    if (maxPitchDegrees === 0 && map.getPitch() !== 0) {
      map.easeTo({ pitch: 0, duration: 0 });
    }
  }, [maxPitchDegrees]);

  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !interactive) {
      return;
    }
    map.touchZoomRotate.enable();
    if (touchRotateEnabled) {
      map.touchZoomRotate.enableRotation();
    } else {
      map.touchZoomRotate.disableRotation();
    }
  }, [interactive, touchRotateEnabled]);

  const emitBounds = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) {
      return;
    }
    const nextBounds = mapBoundsFromMapLibre(map);
    if (!isUsableMapBounds(nextBounds)) {
      return;
    }
    onBoundsChangeRef.current?.(nextBounds);
  }, []);

  const handleMoveEnd = useCallback(() => {
    emitBounds();
  }, [emitBounds]);

  const handleDragEnd = useCallback(() => {
    onUserViewportFramedRef.current?.();
  }, []);

  const handleZoomEnd = useCallback(
    (event: { originalEvent?: Event }) => {
      emitBounds();
      if (event.originalEvent) {
        onUserViewportFramedRef.current?.();
      }
    },
    [emitBounds],
  );

  const composedMapKey =
    mapKey == null ? `webgl-${webGlRemountNonce}` : `${mapKey}::webgl-${webGlRemountNonce}`;

  return (
    <div className={`relative ${className ?? "h-full w-full"}`}>
      <div
        className={
          interactive
            ? `h-full w-full maplibregl-map ${containerSurfaceClass}${satelliteGradeClass}`
            : `h-full w-full maplibregl-map pointer-events-auto ${containerSurfaceClass}${satelliteGradeClass}`
        }
      >
        {glFailure !== "shader-compile" ? (
          <Map
            key={composedMapKey}
            ref={mapRef}
            initialViewState={{
              longitude,
              latitude,
              zoom,
              pitch: 0,
              bearing: 0,
            }}
            style={{ width: "100%", height: "100%" }}
            mapStyle={style}
            fadeDuration={runtimeOptions.fadeDuration}
            maxTileCacheSize={runtimeOptions.maxTileCacheSize}
            // Slice D eval (hardening): reuseMaps skipped — style toggles already
            // call setStyle in-place (not remount); session remounts via mapKey are
            // rare; reuseMaps risks stale GL/image state without a measured win.
            // cooperativeGestures skipped — play maps are full-viewport; create-
            // session framing uses a touch-none fixed-height shell; no scrollable
            // embed that needs ctrl+scroll to protect page scroll.
            attributionControl={false}
            maxPitch={maxPitchDegrees}
            dragPan={interactive}
            boxZoom={interactive}
            keyboard={interactive}
            scrollZoom={interactive}
            doubleClickZoom={interactive}
            dragRotate={false}
            touchPitch={pitchGesturesEnabled}
            touchZoomRotate={interactive}
            pitchWithRotate={pitchGesturesEnabled && touchRotateEnabled}
            onLoad={() => {
              const map = mapRef.current?.getMap();
              if (map) {
                registerMapLibreMap(map);
                bindWebGlContextLost(map);
              }
              if (interactive) {
                map?.touchZoomRotate.enable();
                if (touchRotateEnabled) {
                  map?.touchZoomRotate.enableRotation();
                } else {
                  map?.touchZoomRotate.disableRotation();
                }
              }
              map?.setMaxPitch(maxPitchDegrees);
              if (maxPitchDegrees === 0) {
                map?.easeTo({ pitch: 0, duration: 0 });
              }
              setGlFailure(null);
              emitBounds();
            }}
            onError={handleMapError}
            onMoveEnd={handleMoveEnd}
            onDragEnd={handleDragEnd}
            onZoomEnd={handleZoomEnd}
          >
            <MapFeatureHitTestProvider>
              <MapLibreMarkerImagesLoader />
              <MapFeatureHitTestBridge onMapClick={onMapClick} />
              <MapFocus
                focusBounds={focusBounds ?? null}
                focusMinZoom={focusMinZoom}
                focusMaxZoom={focusMaxZoom}
                fitBoundsMode={fitBoundsMode}
                recenterToken={focusRecenterToken}
                orientationResetToken={orientationResetToken}
                fitBoundsPadding={fitBoundsPadding}
                focusPaddingBias={focusPaddingBias}
                focusPaddingTopBias={focusPaddingTopBias}
                preferFly={focusPreferFly}
              />
              {chromeHudRef ? <MapChromeListener chromeHudRef={chromeHudRef} /> : null}
              <MapNavControlStack
                zoomEnabled={zoomControlEnabled}
                compassEnabled={compassControlEnabled}
                styleEnabled={mapStyleToggleEnabled}
                mapStyle={mapStyle}
                streetBasemap={streetBasemap}
                onMapStyleChange={onMapStyleChange}
                onResetCamera={handleCompassReset}
              />
              {children}
            </MapFeatureHitTestProvider>
          </Map>
        ) : null}
      </div>
      <MapWebGlContextLostBanner
        visible={glFailure != null}
        onRetry={handleWebGlRetry}
        onReload={handleWebGlReload}
      />
    </div>
  );
}
