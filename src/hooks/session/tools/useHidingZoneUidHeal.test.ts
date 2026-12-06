import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HidingZoneRecord } from "@/domain/session/hiding/hidingZone";
import {
  buildHidingZoneUidHealWrite,
  HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET,
  HIDING_ZONE_UID_HEAL_COOLDOWN_MS,
  useHidingZoneUidHeal,
} from "./useHidingZoneUidHeal";

const writeHidingZone = vi.hoisted(() => vi.fn());
const captureException = vi.hoisted(() => vi.fn());
const isFirebaseConfigured = vi.hoisted(() => vi.fn(() => true));

vi.mock("@/services/firestore/firestoreSessionExtras", () => ({
  writeHidingZone,
}));

vi.mock("@/services/core/analytics/clientErrors", () => ({
  captureException,
}));

vi.mock("@/services/core/firebase/firebase", () => ({
  isFirebaseConfigured,
}));

const baseZone: HidingZoneRecord = {
  hiderUid: "old-uid",
  sessionId: "sess-1",
  stationId: "st-1",
  stationName: "Central",
  center: { lat: 53.3, lng: -6.2 },
  radiusMeters: 500,
  geometryJson: "{}",
  status: "confirmed",
  confirmedAt: "2026-01-01T00:00:00.000Z",
  moveInProgress: true,
};

const healProps = {
  sessionId: "sess-1",
  uid: "new-uid",
  hidingZones: [baseZone] as readonly HidingZoneRecord[],
  persistedUid: "old-uid",
};

function renderHeal(
  overrides: Partial<{
    sessionId: string;
    uid: string;
    hidingZones: readonly HidingZoneRecord[];
    persistedUid: string;
  }> = {},
) {
  return renderHook(
    (props: typeof healProps) =>
      useHidingZoneUidHeal(props.sessionId, props.uid, props.hidingZones, props.persistedUid),
    { initialProps: { ...healProps, ...overrides } },
  );
}

describe("buildHidingZoneUidHealWrite", () => {
  it("retargets hiderUid and forces moveInProgress false", () => {
    const healed = buildHidingZoneUidHealWrite(baseZone, "new-uid");
    expect(healed.hiderUid).toBe("new-uid");
    expect(healed.moveInProgress).toBe(false);
    expect(healed.stationId).toBe(baseZone.stationId);
  });

  it("forces moveInProgress false even when stale zone omitted the flag", () => {
    const { moveInProgress: _omit, ...withoutFlag } = baseZone;
    const healed = buildHidingZoneUidHealWrite(withoutFlag, "new-uid");
    expect(healed.moveInProgress).toBe(false);
  });
});

describe("useHidingZoneUidHeal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeHidingZone.mockReset();
    isFirebaseConfigured.mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries a rejected heal after the cooldown while the stale zone remains", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    writeHidingZone.mockRejectedValue(new Error("write failed"));

    renderHeal();

    await act(async () => {
      await Promise.resolve();
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(1);
    expect(writeHidingZone).toHaveBeenCalledWith(
      "sess-1",
      expect.objectContaining({ hiderUid: "new-uid", moveInProgress: false }),
    );
    expect(captureException).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(HIDING_ZONE_UID_HEAL_COOLDOWN_MS - 1);
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenCalledTimes(2);
  });

  it("does not write again after a successful heal while the stale zone remains", async () => {
    writeHidingZone.mockResolvedValue(undefined);
    const hook = renderHeal();

    await act(async () => {
      await Promise.resolve();
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(1);

    hook.rerender({
      ...healProps,
      hidingZones: [{ ...baseZone }],
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("does not start a second write while the first heal is in flight", async () => {
    writeHidingZone.mockReturnValue(new Promise(() => {}));
    const hook = renderHeal();

    await act(async () => {
      await Promise.resolve();
    });
    hook.rerender({
      ...healProps,
      hidingZones: [{ ...baseZone }],
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(writeHidingZone).toHaveBeenCalledTimes(1);
  });

  it("stops after the attempt budget and does not resume until the session changes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    writeHidingZone.mockRejectedValue(new Error("write failed"));
    const hook = renderHeal();

    await act(async () => {
      await Promise.resolve();
    });
    for (let attempt = 1; attempt < HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET; attempt += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(HIDING_ZONE_UID_HEAL_COOLDOWN_MS);
      });
    }

    expect(writeHidingZone).toHaveBeenCalledTimes(HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET);
    expect(captureException).toHaveBeenCalledTimes(HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(HIDING_ZONE_UID_HEAL_COOLDOWN_MS);
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET);

    hook.rerender({ ...healProps, sessionId: "sess-2" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(HIDING_ZONE_UID_HEAL_ATTEMPT_BUDGET + 1);
  });

  it("does not retry after the listener shows a zone for the current uid", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let rejectWrite: (error: Error) => void = () => {};
    writeHidingZone.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectWrite = reject;
        }),
    );
    const hook = renderHeal();

    await act(async () => {
      await Promise.resolve();
    });
    expect(writeHidingZone).toHaveBeenCalledTimes(1);

    hook.rerender({
      ...healProps,
      hidingZones: [baseZone, { ...baseZone, hiderUid: "new-uid", moveInProgress: false }],
    });
    await act(async () => {
      rejectWrite(new Error("write failed"));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HIDING_ZONE_UID_HEAL_COOLDOWN_MS);
    });

    expect(writeHidingZone).toHaveBeenCalledTimes(1);
  });
});
