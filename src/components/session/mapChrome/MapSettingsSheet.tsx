import { Box, Text } from "@mantine/core";
import { useState } from "react";
import type { SessionRecord } from "@/domain/map/annotations";
import type { MapStyle, StreetBasemap } from "@/domain/map/basemap";
import { getBasemapAttributionText } from "@/domain/map/basemap";
import type { DistanceUnit } from "@/domain/map/distance";
import type { TransitRouteFilter } from "@/domain/map/transit";
import { dataCreditsForSession } from "@/domain/regions/dataCredits";
import type { GameSize } from "@/domain/session/size/gameSize";
import {
  type AdvancedSessionSettingsValue,
  defaultAdvancedSessionSettings,
} from "@/domain/session/tools/advancedSessionSettings";
import type { LayerVisibility } from "@/state/sessionStore";
import { SheetHost } from "../../ui/sheets/SheetHost";
import { MapSettingsGameTab } from "../settings/GameTab";
import { MapSettingsGeneralTab } from "../settings/GeneralTab";
import { MapSettingsSessionTab } from "../settings/SessionTab";
import { type SettingsSegment, SettingsSegmentControl } from "../settings/SettingsSegmentControl";

export interface MapSettingsGeneralProps {
  showCurrentLocation: boolean;
  onShowCurrentLocationChange: (enabled: boolean) => void;
  showAdminBoundaries: boolean;
  onShowAdminBoundariesChange: (enabled: boolean) => void;
  keepScreenAwake: boolean;
  onKeepScreenAwakeChange: (enabled: boolean) => void;
  lowPowerMode: boolean;
  onLowPowerModeChange: (enabled: boolean) => void;
  distanceUnit: DistanceUnit;
  onDistanceUnitChange: (unit: DistanceUnit) => void;
  distanceUnitEditable?: boolean;
  mapStyle: MapStyle;
  onMapStyleChange: (style: MapStyle) => void;
  streetBasemap: StreetBasemap;
  onStreetBasemapChange: (theme: StreetBasemap) => void;
  locationError?: string | null;
  transitEnabled: boolean;
  transitLiveEnabled: boolean;
  transitLiveSupported: boolean;
  sessionIsPremium?: boolean;
  transitRouteFilter: TransitRouteFilter;
  metroLabel: string | null;
  loadingStatic: boolean;
  loadingLive: boolean;
  liveDataStale?: boolean;
  stopCount: number;
  routeCount: number;
  vehicleCount: number;
  lastUpdated?: string;
  transitError?: string | null;
  onToggleTransit: () => void;
  onToggleLiveTransit: () => void;
  onTransitRouteFilterChange: (value: TransitRouteFilter) => void;
}

export interface MapSettingsLayersProps {
  layerVisibility: LayerVisibility;
  onLayerVisibilityChange: (layer: keyof LayerVisibility, visible: boolean) => void;
}

export interface MapSettingsRulesProps {
  gameRulesEditable?: boolean;
  gameSize?: GameSize;
  advancedSettings: AdvancedSessionSettingsValue;
  onAdvancedSettingsChange: (value: AdvancedSessionSettingsValue) => void;
  onSaveGameRules?: () => void | Promise<void>;
  gameRulesSaveLabel?: string;
}

export interface MapSettingsSessionProps {
  sessionCode: string;
  remoteSession: boolean;
  onClearMap?: () => void;
  onExport?: () => void;
  isHost?: boolean;
  onResetBoard?: () => void;
  onResetSession?: () => void;
  onEndSession?: () => void;
  endSessionInFlight?: boolean;
  onLeaveSession?: () => void;
  endGameBlocked?: boolean;
  expansionPackEnabled?: boolean;
  onReviewMapTools?: () => void;
  onOpenCurseReference?: () => void;
  session?: SessionRecord | null;
  myUid?: string;
}

interface MapSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  pendingWrites: number;
  general: MapSettingsGeneralProps;
  layers: MapSettingsLayersProps;
  rules?: MapSettingsRulesProps;
  session: MapSettingsSessionProps;
  onReportProblem?: () => void;
}

export function MapSettingsSheet({
  open,
  onClose,
  pendingWrites,
  general,
  layers,
  rules,
  session,
  onReportProblem,
}: MapSettingsSheetProps) {
  const [segment, setSegment] = useState<SettingsSegment>("map");

  const gameRulesEditable = rules?.gameRulesEditable ?? false;
  const gameSize = rules?.gameSize ?? "medium";
  const gameRulesSaveLabel = rules?.gameRulesSaveLabel ?? "Save game rules";
  const dataCredits = dataCreditsForSession(session.session);

  return (
    <SheetHost
      open={open}
      onClose={onClose}
      ariaLabel="Settings"
      railTab="settings"
      maxHeightClassName="max-h-[min(85dvh,40rem)]"
      pinned={
        <div className="space-y-3 pb-1">
          <h2 className="text-[1.375rem] font-bold tracking-tight text-[var(--color-field-ink)]">
            Settings
          </h2>

          {pendingWrites > 0 ? (
            <Box
              px="0.85rem"
              py="0.55rem"
              style={{
                borderRadius: 12,
                border: "0.33px solid oklch(from var(--color-signal) l c h / 0.55)",
                backgroundColor: "oklch(from var(--color-signal) l c h / 0.14)",
              }}
            >
              <Text size="sm" fw={600} style={{ color: "var(--color-field-ink)" }}>
                {pendingWrites} pending sync
              </Text>
            </Box>
          ) : null}

          <SettingsSegmentControl value={segment} onChange={setSegment} />
        </div>
      }
    >
      <div
        key={segment}
        id={`settings-panel-${segment}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${segment}`}
        className="jl-step-enter motion-reduce:animate-none"
      >
        {segment === "map" ? (
          <MapSettingsGeneralTab
            model={{
              ...general,
              layerVisibility: layers.layerVisibility,
              onLayerVisibilityChange: layers.onLayerVisibilityChange,
            }}
          />
        ) : null}

        {segment === "game" ? (
          <MapSettingsGameTab
            sessionCode={session.sessionCode}
            remoteSession={session.remoteSession}
            isHost={session.isHost ?? false}
            session={session.session}
            myUid={session.myUid}
            distanceUnit={general.distanceUnit}
            gameRulesEditable={gameRulesEditable}
            gameSize={gameSize}
            advancedSettings={
              rules?.advancedSettings ??
              defaultAdvancedSessionSettings(gameSize, general.distanceUnit)
            }
            onAdvancedSettingsChange={rules?.onAdvancedSettingsChange ?? (() => {})}
            onSaveGameRules={rules?.onSaveGameRules}
            gameRulesSaveLabel={gameRulesSaveLabel}
          />
        ) : null}

        {segment === "session" ? (
          <MapSettingsSessionTab
            remoteSession={session.remoteSession}
            keepScreenAwake={general.keepScreenAwake}
            onKeepScreenAwakeChange={general.onKeepScreenAwakeChange}
            lowPowerMode={general.lowPowerMode}
            onLowPowerModeChange={general.onLowPowerModeChange}
            onClearMap={session.onClearMap}
            onExport={session.onExport}
            isHost={session.isHost ?? false}
            onResetBoard={session.onResetBoard}
            onResetSession={session.onResetSession}
            onEndSession={session.onEndSession}
            endSessionInFlight={session.endSessionInFlight}
            onLeaveSession={session.onLeaveSession}
            endGameBlocked={session.endGameBlocked}
            expansionPackEnabled={session.expansionPackEnabled}
            onOpenCurseReference={session.onOpenCurseReference}
            onReportProblem={onReportProblem}
            onReviewMapTools={session.onReviewMapTools}
          />
        ) : null}
      </div>

      {segment === "map" ? (
        <div className="mt-6 space-y-1 text-xs leading-relaxed text-[var(--color-field-ink-muted)]">
          <p>{getBasemapAttributionText(general.mapStyle)}</p>
          {dataCredits.map((credit) => (
            <p key={credit.id}>
              {credit.text}
              {credit.links.map((link) => (
                <span key={link.href}>
                  {" · "}
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {link.label}
                  </a>
                </span>
              ))}
            </p>
          ))}
        </div>
      ) : null}
    </SheetHost>
  );
}
