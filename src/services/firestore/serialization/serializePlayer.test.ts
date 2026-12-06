import { describe, expect, it } from "vitest";
import type { PendingQuestionRecord } from "../../../domain/session/activity/sessionChat";
import {
  buildPendingQuestionDocument,
  deserializeGameResultFromFirestore,
  deserializePendingQuestionFromFirestore,
} from "./serializePlayer";

describe("serializePlayer", () => {
  it("deserializes game results from Firestore documents", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "large",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 3_600_000,
      hidingPhaseMs: 600_000,
      seekPhaseMs: 3_000_000,
      seekTimeMs: 2_400_000,
      players: [
        {
          uid: "seeker-1",
          role: "seeker",
          distanceMeters: 1200,
          maxDistanceFromStartMeters: 400,
          questionsAsked: 5,
          won: true,
        },
      ],
    });

    expect(result.sessionId).toBe("session-1");
    expect(result.gameSize).toBe("large");
    expect(result.players).toHaveLength(1);
    expect(result.players[0]?.won).toBe(true);
    expect(result.seekTimeMs).toBe(2_400_000);
  });

  it("realigns legacy seekTimeMs when deriving missing phases", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "medium",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 3_900_000,
      seekTimeMs: 3_900_000,
      players: [],
    });
    expect(result.hidingPhaseMs).toBe(3_600_000);
    expect(result.seekPhaseMs).toBe(300_000);
    expect(result.seekTimeMs).toBe(300_000);
  });

  it("derives missing phase fields from duration and gameSize", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "medium",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 3_900_000,
      players: [],
    });
    expect(result.hidingPhaseMs).toBe(3_600_000);
    expect(result.seekPhaseMs).toBe(300_000);
    expect(result.seekTimeMs).toBe(300_000);
  });

  it("keeps explicit zero seek phase when written", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "medium",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 120_000,
      hidingPhaseMs: 120_000,
      seekPhaseMs: 0,
      seekTimeMs: 0,
      players: [],
    });
    expect(result.hidingPhaseMs).toBe(120_000);
    expect(result.seekPhaseMs).toBe(0);
  });

  it("complements a lone hidingPhaseMs from duration remainder", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "medium",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 900_000,
      hidingPhaseMs: 600_000,
      players: [],
    });
    expect(result.hidingPhaseMs).toBe(600_000);
    expect(result.seekPhaseMs).toBe(300_000);
    expect(result.seekTimeMs).toBe(300_000);
  });

  it("uses hidingPeriodMinutes on the result doc when deriving both phases", () => {
    const result = deserializeGameResultFromFirestore("result-1", "session-1", {
      roundNumber: 1,
      gameSize: "medium",
      outcome: "found",
      endedAt: "2026-05-14T02:00:00.000Z",
      durationMs: 900_000,
      hidingPeriodMinutes: 10,
      players: [],
    });
    expect(result.hidingPhaseMs).toBe(600_000);
    expect(result.seekPhaseMs).toBe(300_000);
    expect(result.seekTimeMs).toBe(300_000);
  });
});

describe("deserializePendingQuestionFromFirestore randomizedTo", () => {
  const base = {
    toolType: "radar",
    createdByUid: "seeker-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "cancelled",
    placement: { geometryJson: "{}", metadata: {} },
    replyOptions: [],
    promptText: "Q",
  };

  it("reads a well-formed roll", () => {
    const record = deserializePendingQuestionFromFirestore("pq-1", "s-1", {
      ...base,
      randomizedTo: { optionKey: "airport", label: "Airport" },
    });
    expect(record.randomizedTo).toEqual({ optionKey: "airport", label: "Airport" });
  });

  it("reads a numeric option key", () => {
    const record = deserializePendingQuestionFromFirestore("pq-1", "s-1", {
      ...base,
      randomizedTo: { optionKey: 1609.344, label: "1 mi" },
    });
    expect(record.randomizedTo).toEqual({ optionKey: 1609.344, label: "1 mi" });
  });

  it("drops a malformed roll", () => {
    const record = deserializePendingQuestionFromFirestore("pq-1", "s-1", {
      ...base,
      randomizedTo: { optionKey: true, label: 3 },
    });
    expect(record.randomizedTo).toBeUndefined();
  });
});

describe("pending question cardReward", () => {
  const record: PendingQuestionRecord = {
    id: "pq-1",
    sessionId: "s-1",
    toolType: "radar",
    createdByUid: "seeker-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "answered",
    placement: { geometryJson: "{}", metadata: {} },
    replyOptions: [],
    promptText: "Q",
  };

  it("round-trips owed, granted, and skipped and drops unknown values", () => {
    for (const cardReward of ["owed", "granted", "skipped"] as const) {
      const built = buildPendingQuestionDocument({ ...record, cardReward });
      expect(built.cardReward).toBe(cardReward);
      expect(deserializePendingQuestionFromFirestore("pq-1", "s-1", built).cardReward).toBe(
        cardReward,
      );
    }

    expect(
      deserializePendingQuestionFromFirestore("pq-1", "s-1", {
        ...record,
        cardReward: "nope",
      }).cardReward,
    ).toBeUndefined();
  });
});

describe("pending question cardSpend", () => {
  const record: PendingQuestionRecord = {
    id: "pq-1",
    sessionId: "s-1",
    toolType: "radar",
    createdByUid: "seeker-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "cancelled",
    placement: { geometryJson: "{}", metadata: {} },
    replyOptions: [],
    promptText: "Q",
  };

  it("round-trips owed, granted, and skipped and drops unknown values", () => {
    for (const cardSpend of ["owed", "granted", "skipped"] as const) {
      const built = buildPendingQuestionDocument({ ...record, cardSpend });
      expect(built.cardSpend).toBe(cardSpend);
      expect(deserializePendingQuestionFromFirestore("pq-1", "s-1", built).cardSpend).toBe(
        cardSpend,
      );
    }

    expect(
      deserializePendingQuestionFromFirestore("pq-1", "s-1", {
        ...record,
        cardSpend: "nope",
      }).cardSpend,
    ).toBeUndefined();
  });

  it("round-trips veto and randomize kinds and drops an unknown kind", () => {
    for (const cardSpendKind of ["veto", "randomize"] as const) {
      const built = buildPendingQuestionDocument({
        ...record,
        cardSpend: "owed",
        cardSpendKind,
      });
      expect(built.cardSpendKind).toBe(cardSpendKind);
      expect(deserializePendingQuestionFromFirestore("pq-1", "s-1", built).cardSpendKind).toBe(
        cardSpendKind,
      );
    }

    expect(
      deserializePendingQuestionFromFirestore("pq-1", "s-1", {
        ...record,
        cardSpend: "owed",
        cardSpendKind: "duplicate",
      }).cardSpendKind,
    ).toBeUndefined();
  });
});
