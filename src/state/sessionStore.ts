import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { GameArea, SessionRecord } from "../domain/map/annotations";
import type { PlayerRole } from "../domain/session/players/playerRole";
import { resolvePlayerRole } from "../domain/session/players/playerRole";

function structuredFieldEqual<T>(left: T, right: T): boolean {
  if (left === right) {
    return true;
  }

  if (left === undefined && right === undefined) {
    return true;
  }

  if (left === null || right === null || typeof left === "object" || typeof right === "object") {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  return false;
}

const SESSION_RECORD_STRUCTURED_KEYS = [
  "gameArea",
  "memberUids",
  "memberRoles",
  "roleGates",
  "disabledTools",
  "thermometerPresetMiles",
  "thermometerPresetMeters",
  "customMatchingAreas",
  "customCategories",
  "customLocationPins",
  "customMeasureGeometries",
  "memberAppVersions",
  "opsMitigation",
  "endGameTruthAnchors",
  "castleSiegeRoles",
  "arena",
  "border",
  "neutralBelt",
  "dials",
  "coinAssignment",
  "standoffTurn",
  "siegeClock",
  "siegeCapture",
  "score",
  "transitStationFilter",
] as const satisfies readonly (keyof SessionRecord)[];

type SessionRecordStructuredKey = (typeof SESSION_RECORD_STRUCTURED_KEYS)[number];

const SESSION_RECORD_SCALAR_KEYS = [
  "id",
  "code",
  "hostUid",
  "createdAt",
  "gameSize",
  "distanceUnit",
  "hidingZoneRadiusMeters",
  "hidingPeriodMinutes",
  "photoAnswerDeadlineMinutes",
  "questionAnswerDeadlineMinutes",
  "tentaclesEnabled",
  "tentacleMediumRadiusMeters",
  "tentacleLargeRadiusMeters",
  "regionPackId",
  "regionPackSubregionId",
  "bundledGeoRevision",
  "playAreaFromPack",
  "expansionPackEnabled",
  "boardEconomyEnabled",
  "customQuestionPackEnabled",
  "previewQuestionBeforeSend",
  "tier",
  "transitMetroId",
  "endedAt",
  "status",
  "timerAccumulatedMs",
  "timerRunningSince",
  "endGameStartedAt",
  "endGameStartedByUid",
  "endGameRequestedAt",
  "endGameRequestedByUid",
  "foundRequestedAt",
  "foundRequestedByUid",
  "foundConfirmedAt",
  "foundConfirmedByUid",
  "gameOutcome",
  "gameResultId",
  "roundNumber",
  "sessionResetAt",
  "lastActiveAt",
  "hostAppVersion",
  "gameAreaLabel",
  "requiredMinAppVersion",
  "requiredMinAppVersionSetAt",
  "requiredMinAppVersionGraceSeconds",
  "mode",
  "seriesLength",
  "gameIndex",
  "seriesOutcome",
  "seriesStandoffOpener",
  "setupMode",
  "phase",
  "standoffDeckRemainingCount",
] as const satisfies readonly (keyof SessionRecord)[];

type SessionRecordScalarKey = (typeof SESSION_RECORD_SCALAR_KEYS)[number];

type SessionRecordComparedKey = SessionRecordStructuredKey | SessionRecordScalarKey;

type _AssertSessionRecordEqualityComplete =
  Exclude<keyof SessionRecord, SessionRecordComparedKey> extends never ? true : never;

const _sessionRecordEqualityComplete: _AssertSessionRecordEqualityComplete = true;
void _sessionRecordEqualityComplete;

function sessionRecordsEqual(left: SessionRecord | null, right: SessionRecord | null): boolean {
  if (left === right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  for (const key of SESSION_RECORD_STRUCTURED_KEYS) {
    if (!structuredFieldEqual(left[key], right[key])) {
      return false;
    }
  }

  for (const key of SESSION_RECORD_SCALAR_KEYS) {
    if (left[key] !== right[key]) {
      return false;
    }
  }

  return true;
}

export type { MapStyle } from "../domain/map/basemap";
export type { MapTool } from "../domain/map/tools/mapToolTypes";
export { useAnnotationStore } from "./annotationStore";
export { type LayerVisibility, useMapStore } from "./mapStore";

interface SessionState {
  session: SessionRecord | null;
  myUid: string | null;
  myRole: PlayerRole | null;
  pendingWrites: number;
  syncInFlight: number;
  lastSyncError: string | null;
  remoteUpdateNotice: string | null;
  networkReachable: boolean | null;
  sessionFromCache: boolean;
  /** Heal secret keyed by session id: one entry, the latest session. Persisted with myUid. */
  healSecrets: Record<string, string>;
  setSession: (session: SessionRecord | null, myUid?: string | null) => void;
  setMyUid: (uid: string | null) => void;
  setGameArea: (gameArea: GameArea) => void;
  setPendingWrites: (count: number) => void;
  incrementPendingWrites: () => void;
  decrementPendingWrites: () => void;
  incrementSyncInFlight: () => void;
  decrementSyncInFlight: () => void;
  setLastSyncError: (message: string | null) => void;
  setRemoteUpdateNotice: (message: string | null) => void;
  setNetworkReachable: (reachable: boolean | null) => void;
  setSessionFromCache: (fromCache: boolean) => void;
  setHealSecret: (sessionId: string, secret: string) => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      session: null,
      myUid: null,
      myRole: null,
      pendingWrites: 0,
      syncInFlight: 0,
      lastSyncError: null,
      remoteUpdateNotice: null,
      networkReachable: null,
      sessionFromCache: false,
      healSecrets: {},
      setSession: (session, myUid) =>
        set((state) => {
          const uid = myUid === undefined ? state.myUid : myUid;
          let nextSession = session;
          if (
            session &&
            state.session &&
            session.id === state.session.id &&
            session.endGameStartedAt &&
            session.endGameTruthAnchors === undefined &&
            state.session.endGameTruthAnchors
          ) {
            nextSession = {
              ...session,
              endGameTruthAnchors: state.session.endGameTruthAnchors,
            };
          } else if (session && !session.endGameStartedAt && session.endGameTruthAnchors) {
            nextSession = { ...session, endGameTruthAnchors: undefined };
          }

          if (sessionRecordsEqual(nextSession, state.session) && uid === state.myUid) {
            return state;
          }

          const sessionChanged =
            nextSession?.id !== state.session?.id ||
            (nextSession === null && state.session !== null);

          return {
            session: nextSession,
            myUid: uid,
            myRole: nextSession && uid ? resolvePlayerRole(nextSession.memberRoles, uid) : null,
            ...(sessionChanged ? { remoteUpdateNotice: null, lastSyncError: null } : {}),
            ...(uid === null ? { healSecrets: {} } : {}),
          };
        }),
      setMyUid: (myUid) =>
        set((state) => ({
          myUid,
          myRole:
            state.session && myUid
              ? resolvePlayerRole(state.session.memberRoles, myUid)
              : state.myRole,
          ...(myUid === null ? { healSecrets: {} } : {}),
        })),
      setGameArea: (gameArea) =>
        set((state) =>
          state.session
            ? {
                session: {
                  ...state.session,
                  gameArea,
                },
              }
            : state,
        ),
      setPendingWrites: (pendingWrites) => set({ pendingWrites }),
      incrementPendingWrites: () => set((state) => ({ pendingWrites: state.pendingWrites + 1 })),
      decrementPendingWrites: () =>
        set((state) => ({
          pendingWrites: Math.max(0, state.pendingWrites - 1),
        })),
      incrementSyncInFlight: () => set((state) => ({ syncInFlight: state.syncInFlight + 1 })),
      decrementSyncInFlight: () =>
        set((state) => ({
          syncInFlight: Math.max(0, state.syncInFlight - 1),
        })),
      setLastSyncError: (lastSyncError) => set({ lastSyncError }),
      setRemoteUpdateNotice: (remoteUpdateNotice) => set({ remoteUpdateNotice }),
      setNetworkReachable: (networkReachable) => set({ networkReachable }),
      setSessionFromCache: (sessionFromCache) =>
        set((state) =>
          state.sessionFromCache === sessionFromCache ? state : { sessionFromCache },
        ),
      setHealSecret: (sessionId, secret) => set({ healSecrets: { [sessionId]: secret } }),
    }),
    {
      name: "jetlag-session",
      partialize: (state) => ({
        session: state.session,
        myUid: state.myUid,
        myRole: state.myRole,
        healSecrets: state.healSecrets,
      }),
    },
  ),
);
