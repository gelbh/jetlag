import { useEffect, useRef, useState } from "react";
import { LOCAL_SESSION_ID } from "../../../domain/map/annotations";
import type { HidingZoneRecord } from "../../../domain/session/hiding/hidingZone";
import { captureException } from "../../../services/core/analytics/clientErrors";
import { isFirebaseConfigured } from "../../../services/core/firebase/firebase";
import { writeHidingZone } from "../../../services/firestore/firestoreSessionExtras";

export const HIDING_ZONE_UID_HEAL_COOLDOWN_MS = 2000;
export const HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET = 5;

/** Payload for UID heal create. Always clear moveInProgress (rules forbid create with true). */
export function buildHidingZoneUidHealWrite(
  staleZone: HidingZoneRecord,
  uid: string,
): HidingZoneRecord {
  return {
    ...staleZone,
    hiderUid: uid,
    moveInProgress: false,
  };
}

function confirmedZoneForUid(
  hidingZones: readonly HidingZoneRecord[],
  uid: string,
): HidingZoneRecord | undefined {
  return hidingZones.find((zone) => zone.hiderUid === uid && zone.status === "confirmed");
}

export function useHidingZoneUidHeal(
  sessionId: string | undefined,
  uid: string | null,
  hidingZones: readonly HidingZoneRecord[],
  persistedUid: string | null,
): void {
  const healedKeysRef = useRef(new Set<string>());
  const inFlightRef = useRef(new Set<string>());
  const attemptsRef = useRef(new Map<string, number>());
  const exhaustedRef = useRef(new Set<string>());
  const cooldownUntilRef = useRef(new Map<string, number>());
  const zonesRef = useRef(hidingZones);
  const sessionIdRef = useRef(sessionId);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    zonesRef.current = hidingZones;
    sessionIdRef.current = sessionId;
  }, [hidingZones, sessionId]);

  useEffect(() => {
    if (
      !sessionId ||
      !uid ||
      !persistedUid ||
      uid === persistedUid ||
      sessionId === LOCAL_SESSION_ID ||
      !isFirebaseConfigured()
    ) {
      return;
    }

    const healKey = `${sessionId}:${persistedUid}->${uid}`;
    if (
      healedKeysRef.current.has(healKey) ||
      exhaustedRef.current.has(healKey) ||
      inFlightRef.current.has(healKey)
    ) {
      return;
    }

    const remainingMs = (cooldownUntilRef.current.get(healKey) ?? 0) - Date.now();
    if (remainingMs > 0) {
      const timer = setTimeout(() => {
        setRetryTick((tick) => tick + 1);
      }, remainingMs);
      return () => clearTimeout(timer);
    }

    const zones = zonesRef.current;
    const staleZone = confirmedZoneForUid(zones, persistedUid);
    if (zones.some((zone) => zone.hiderUid === uid)) {
      healedKeysRef.current.add(healKey);
      return;
    }
    if (!staleZone) {
      return;
    }

    inFlightRef.current.add(healKey);
    const attempt = (attemptsRef.current.get(healKey) ?? 0) + 1;
    attemptsRef.current.set(healKey, attempt);
    const claimSessionId = sessionId;

    void writeHidingZone(sessionId, buildHidingZoneUidHealWrite(staleZone, uid)).then(
      () => {
        inFlightRef.current.delete(healKey);
        if (sessionIdRef.current !== claimSessionId) {
          return;
        }
        healedKeysRef.current.add(healKey);
      },
      (error: unknown) => {
        inFlightRef.current.delete(healKey);
        captureException(error, { firestore_op: "write:hidingZoneUidHeal" });
        if (sessionIdRef.current !== claimSessionId) {
          return;
        }
        if (attempt >= HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET) {
          exhaustedRef.current.add(healKey);
          return;
        }
        const latest = zonesRef.current;
        if (latest.some((zone) => zone.hiderUid === uid)) {
          healedKeysRef.current.add(healKey);
          return;
        }
        if (!confirmedZoneForUid(latest, persistedUid)) {
          return;
        }
        cooldownUntilRef.current.set(healKey, Date.now() + HIDING_ZONE_UID_HEAL_COOLDOWN_MS);
        setRetryTick((tick) => tick + 1);
      },
    );
  }, [hidingZones, persistedUid, retryTick, sessionId, uid]);
}
