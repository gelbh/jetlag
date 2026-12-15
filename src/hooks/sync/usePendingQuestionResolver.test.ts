import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnnotationRecord, GameArea } from "../../domain/map/annotations";
import type { PendingQuestionRecord } from "../../domain/session/activity/sessionChat";
import {
  PENDING_RACE_SERVER_STATUS_TIMEOUT_MS,
  usePendingQuestionResolver,
} from "./usePendingQuestionResolver";

const updatePendingQuestion = vi.fn();
const getPendingQuestionStatus = vi.fn();
const getPendingQuestionStatusFromServer = vi.fn();
const createAnnotation = vi.fn();
const emitPhotoAnsweredActivity = vi.fn();
const emitQuestionAnsweredActivity = vi.fn();
const capturePendingResolveFailure = vi.fn();

vi.mock("../../services/firestore/firestoreSessionExtras", () => ({
  updatePendingQuestion: (...args: unknown[]) => updatePendingQuestion(...args),
  getPendingQuestionStatus: (...args: unknown[]) => getPendingQuestionStatus(...args),
  getPendingQuestionStatusFromServer: (...args: unknown[]) =>
    getPendingQuestionStatusFromServer(...args),
}));

vi.mock("../../services/core/analytics/clientErrors", () => ({
  capturePendingResolveFailure: (...args: unknown[]) => capturePendingResolveFailure(...args),
}));

vi.mock("../../services/session/chrome/emitSessionActivity", async () => {
  const actual = await vi.importActual<
    typeof import("../../services/session/chrome/emitSessionActivity")
  >("../../services/session/chrome/emitSessionActivity");
  return {
    ...actual,
    emitPhotoAnsweredActivity: (...args: unknown[]) => emitPhotoAnsweredActivity(...args),
    emitQuestionAnsweredActivity: (...args: unknown[]) => emitQuestionAnsweredActivity(...args),
  };
});

const gameArea: GameArea = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ],
};

const photoPending: PendingQuestionRecord = {
  id: "pq-photo",
  sessionId: "session-1",
  toolType: "photo",
  createdByUid: "seeker-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  status: "answered",
  placement: {
    geometryJson: "{}",
    metadata: { photoCategoryId: "tree" },
  },
  replyOptions: [],
  promptText: "Send me a photo of a tree.",
  answer: {
    kind: "photo",
    storagePath: "sessions/session-1/photoAnswers/pq-photo/photo.jpg",
  },
};

describe("usePendingQuestionResolver", () => {
  beforeEach(() => {
    updatePendingQuestion.mockReset();
    getPendingQuestionStatus.mockReset();
    getPendingQuestionStatusFromServer.mockReset();
    createAnnotation.mockReset();
    emitPhotoAnsweredActivity.mockReset();
    emitQuestionAnsweredActivity.mockReset();
    capturePendingResolveFailure.mockReset();
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("answered");
  });

  it("resolves photo questions without creating annotations", async () => {
    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockResolvedValue({ id: "ann-1" } as AnnotationRecord);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-photo", {
        status: "resolved",
      });
    });

    expect(createAnnotation).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(emitPhotoAnsweredActivity).toHaveBeenCalledTimes(1);
    });
  });

  it("treats permission-denied as success when photo already resolved (JETLAG-2)", async () => {
    const { FirebaseError } = await import("firebase/app");
    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("resolved");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(getPendingQuestionStatusFromServer).toHaveBeenCalledWith("session-1", "pq-photo");
    });

    expect(getPendingQuestionStatus).toHaveBeenCalledTimes(2);
    expect(getPendingQuestionStatusFromServer).toHaveBeenCalledWith("session-1", "pq-photo");
    expect(createAnnotation).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(emitPhotoAnsweredActivity).toHaveBeenCalledTimes(1);
    });
  });

  it("does not emit photo answered when permission-denied race lost to cancel", async () => {
    const { FirebaseError } = await import("firebase/app");
    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("cancelled");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(getPendingQuestionStatusFromServer).toHaveBeenCalledWith("session-1", "pq-photo");
    });

    expect(createAnnotation).not.toHaveBeenCalled();
    expect(emitPhotoAnsweredActivity).not.toHaveBeenCalled();
  });

  it("uses server status in race fallback when cache would still show answered", async () => {
    const { FirebaseError } = await import("firebase/app");
    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("resolved");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(emitPhotoAnsweredActivity).toHaveBeenCalledTimes(1);
    });

    expect(getPendingQuestionStatusFromServer).toHaveBeenCalledTimes(1);
    expect(capturePendingResolveFailure).not.toHaveBeenCalled();
  });

  it("uses terminal cache status before server race read so cancel cleanup still runs", async () => {
    const { FirebaseError } = await import("firebase/app");
    const deleteAnnotation = vi.fn().mockResolvedValue(undefined);
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-cache-terminal",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    createAnnotation.mockResolvedValue({
      id: "pq-radar-cache-terminal",
    } as AnnotationRecord);
    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValueOnce("answered").mockResolvedValueOnce("cancelled");
    getPendingQuestionStatusFromServer.mockRejectedValue(new Error("unavailable"));

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        deleteAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(deleteAnnotation).toHaveBeenCalledWith("pq-radar-cache-terminal");
    });

    expect(getPendingQuestionStatus).toHaveBeenCalledTimes(2);
    expect(getPendingQuestionStatusFromServer).not.toHaveBeenCalled();
    expect(emitQuestionAnsweredActivity).not.toHaveBeenCalled();
  });

  it("captures original write error when race cache is answered and server read fails", async () => {
    const { FirebaseError } = await import("firebase/app");
    const writeError = new FirebaseError(
      "permission-denied",
      "Missing or insufficient permissions.",
    );
    updatePendingQuestion.mockRejectedValue(writeError);
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockRejectedValue(new Error("unavailable"));

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(capturePendingResolveFailure).toHaveBeenCalledWith(writeError, {
        toolType: "photo",
        pendingQuestionId: "pq-photo",
        firestore_op: "write:pendingResolve",
      });
    });

    expect(getPendingQuestionStatusFromServer).toHaveBeenCalled();
    expect(emitPhotoAnsweredActivity).not.toHaveBeenCalled();
  });

  it("tags create_annotation when annotation write fails", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-tag",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };
    const boom = new Error("annotation write failed");
    createAnnotation.mockRejectedValue(boom);
    updatePendingQuestion.mockResolvedValue(undefined);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(capturePendingResolveFailure).toHaveBeenCalledWith(boom, {
        toolType: "radar",
        pendingQuestionId: "pq-radar-tag",
        firestore_op: "write:pendingAnnotation",
      });
    });
  });

  it("skips answered questions created before session reset", async () => {
    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockResolvedValue({ id: "ann-1" } as AnnotationRecord);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
        sessionResetAt: "2026-01-02T00:00:00.000Z",
      }),
    );

    await waitFor(() => {
      expect(createAnnotation).not.toHaveBeenCalled();
    });

    expect(updatePendingQuestion).not.toHaveBeenCalled();
    expect(getPendingQuestionStatus).not.toHaveBeenCalled();
  });

  it("skips create when the pending question is no longer answered", async () => {
    getPendingQuestionStatus.mockResolvedValue("resolved");
    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockResolvedValue({ id: "ann-1" } as AnnotationRecord);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [photoPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(getPendingQuestionStatus).toHaveBeenCalledWith("session-1", "pq-photo");
    });

    expect(createAnnotation).not.toHaveBeenCalled();
    expect(updatePendingQuestion).not.toHaveBeenCalled();
  });

  it("creates radar annotations with the pending question id", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-1",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockResolvedValue({
      id: "pq-radar-1",
    } as AnnotationRecord);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(createAnnotation).toHaveBeenCalledTimes(1);
    });

    expect(createAnnotation.mock.calls[0]?.[0]).toMatchObject({
      id: "pq-radar-1",
      type: "radar",
    });
    expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-1", {
      status: "resolved",
      resolvedAnnotationId: "pq-radar-1",
    });
  });

  it("emits Null label for legacy JS null matching answers", async () => {
    const matchingPending: PendingQuestionRecord = {
      id: "pq-matching-null",
      sessionId: "session-1",
      toolType: "matching",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: {
          matchingNullAnswer: true,
          matchingFeaturesJson: "[]",
        },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
        { id: "null", label: "Null (not in play area)" },
      ],
      promptText: "Matching?",
      answer: null,
    };

    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockResolvedValue({
      id: "pq-matching-null",
    } as AnnotationRecord);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [matchingPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(emitQuestionAnsweredActivity).toHaveBeenCalledTimes(1);
    });

    expect(emitQuestionAnsweredActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        answerSummary: "Null (not in play area)",
      }),
    );
  });

  it("cancels pending when resolve throws and does not retry", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-fail",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockResolvedValue(undefined);
    createAnnotation.mockRejectedValue(new Error("resolve boom"));

    const { rerender } = renderHook(
      ({ pendingQuestions }) =>
        usePendingQuestionResolver({
          sessionId: "session-1",
          enabled: true,
          pendingQuestions,
          createAnnotation,
          gameArea,
        }),
      { initialProps: { pendingQuestions: [radarPending] } },
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-fail", {
        status: "cancelled",
      });
    });

    expect(createAnnotation).toHaveBeenCalledTimes(1);

    rerender({ pendingQuestions: [{ ...radarPending }] });

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });

    expect(createAnnotation).toHaveBeenCalledTimes(1);
    expect(
      updatePendingQuestion.mock.calls.filter((call) => call[2]?.status === "cancelled"),
    ).toHaveLength(1);
  });

  it("retries resolve when soft-fail terminal write rejects", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-lease",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockRejectedValue(new Error("terminal boom"));
    createAnnotation.mockRejectedValue(new Error("resolve boom"));

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-lease", {
        status: "cancelled",
      });
    });

    await waitFor(() => {
      expect(createAnnotation.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("completes to resolved when annotation id already known", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-known",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockResolvedValue(undefined);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
        knownAnnotationIdsKey: "pq-radar-known",
        knownAnnotationIds: new Set(["pq-radar-known"]),
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-known", {
        status: "resolved",
        resolvedAnnotationId: "pq-radar-known",
      });
    });

    expect(createAnnotation).not.toHaveBeenCalled();
  });

  it("does not soft-delete known annotation on cache-only cancel", async () => {
    const { FirebaseError } = await import("firebase/app");
    const deleteAnnotation = vi.fn().mockResolvedValue(undefined);
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-known-cache-cancel",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValueOnce("answered").mockResolvedValueOnce("cancelled");
    getPendingQuestionStatusFromServer.mockResolvedValue("resolved");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        deleteAnnotation,
        gameArea,
        knownAnnotationIdsKey: "pq-radar-known-cache-cancel",
        knownAnnotationIds: new Set(["pq-radar-known-cache-cancel"]),
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalled();
    });

    expect(getPendingQuestionStatusFromServer).not.toHaveBeenCalled();
    expect(deleteAnnotation).not.toHaveBeenCalled();
    expect(createAnnotation).not.toHaveBeenCalled();
  });

  it("soft-deletes known annotation only after server confirms cancel", async () => {
    const { FirebaseError } = await import("firebase/app");
    const deleteAnnotation = vi.fn().mockResolvedValue(undefined);
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-known-server-cancel",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("cancelled");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        deleteAnnotation,
        gameArea,
        knownAnnotationIdsKey: "pq-radar-known-server-cancel",
        knownAnnotationIds: new Set(["pq-radar-known-server-cancel"]),
      }),
    );

    await waitFor(() => {
      expect(deleteAnnotation).toHaveBeenCalledWith("pq-radar-known-server-cancel");
    });

    expect(getPendingQuestionStatusFromServer).toHaveBeenCalledTimes(1);
    expect(getPendingQuestionStatusFromServer).toHaveBeenCalledWith(
      "session-1",
      "pq-radar-known-server-cancel",
    );
    expect(createAnnotation).not.toHaveBeenCalled();
  });

  it("captures denied write when server race read exceeds timeout", async () => {
    const { FirebaseError } = await import("firebase/app");
    const writeError = new FirebaseError(
      "permission-denied",
      "Missing or insufficient permissions.",
    );
    updatePendingQuestion.mockRejectedValue(writeError);
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockImplementation(() => new Promise(() => {}));

    vi.useFakeTimers();
    try {
      renderHook(() =>
        usePendingQuestionResolver({
          sessionId: "session-1",
          enabled: true,
          pendingQuestions: [photoPending],
          createAnnotation,
          gameArea,
        }),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(PENDING_RACE_SERVER_STATUS_TIMEOUT_MS);
      });

      expect(capturePendingResolveFailure).toHaveBeenCalledWith(writeError, {
        toolType: "photo",
        pendingQuestionId: "pq-photo",
        firestore_op: "write:pendingResolve",
      });
      expect(emitPhotoAnsweredActivity).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("completes to resolved when known-id status write fails", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-known-fail",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    updatePendingQuestion
      .mockRejectedValueOnce(new Error("short-circuit boom"))
      .mockResolvedValue(undefined);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
        knownAnnotationIdsKey: "pq-radar-known-fail",
        knownAnnotationIds: new Set(["pq-radar-known-fail"]),
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-known-fail", {
        status: "resolved",
        resolvedAnnotationId: "pq-radar-known-fail",
      });
    });

    expect(createAnnotation).not.toHaveBeenCalled();
    expect(
      updatePendingQuestion.mock.calls.filter((call) => call[2]?.status === "cancelled"),
    ).toHaveLength(0);
  });

  it("short-circuits after status when annotations hydrate mid-flight", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-hydrate",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    let releaseStatus: (status: string) => void = () => {};
    getPendingQuestionStatus.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseStatus = resolve;
        }),
    );
    updatePendingQuestion.mockResolvedValue(undefined);

    const { rerender } = renderHook(
      ({ knownAnnotationIds, knownAnnotationIdsKey }) =>
        usePendingQuestionResolver({
          sessionId: "session-1",
          enabled: true,
          pendingQuestions: [radarPending],
          createAnnotation,
          gameArea,
          knownAnnotationIds,
          knownAnnotationIdsKey,
        }),
      {
        initialProps: {
          knownAnnotationIds: new Set<string>(),
          knownAnnotationIdsKey: "",
        },
      },
    );

    await waitFor(() => {
      expect(getPendingQuestionStatus).toHaveBeenCalled();
    });

    rerender({
      knownAnnotationIds: new Set(["pq-radar-hydrate"]),
      knownAnnotationIdsKey: "pq-radar-hydrate",
    });
    releaseStatus("answered");

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-hydrate", {
        status: "resolved",
        resolvedAnnotationId: "pq-radar-hydrate",
      });
    });

    expect(createAnnotation).not.toHaveBeenCalled();
  });

  it("completes to resolved when status update fails after annotation create", async () => {
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-postwrite",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    createAnnotation.mockResolvedValue({
      id: "pq-radar-postwrite",
    } as AnnotationRecord);
    updatePendingQuestion
      .mockRejectedValueOnce(new Error("status boom"))
      .mockResolvedValue(undefined);

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(updatePendingQuestion).toHaveBeenCalledWith("session-1", "pq-radar-postwrite", {
        status: "resolved",
        resolvedAnnotationId: "pq-radar-postwrite",
      });
    });

    expect(createAnnotation).toHaveBeenCalledTimes(1);
    expect(
      updatePendingQuestion.mock.calls.filter((call) => call[2]?.status === "cancelled"),
    ).toHaveLength(0);
    expect(updatePendingQuestion).toHaveBeenCalledTimes(2);
  });

  it("soft-deletes annotation when resolve write loses to cancel after create", async () => {
    const { FirebaseError } = await import("firebase/app");
    const deleteAnnotation = vi.fn().mockResolvedValue(undefined);
    const radarPending: PendingQuestionRecord = {
      id: "pq-radar-cancel-race",
      sessionId: "session-1",
      toolType: "radar",
      createdByUid: "seeker-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      status: "answered",
      placement: {
        geometryJson: JSON.stringify({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [-0.15, 51.45] },
        }),
        metadata: { radiusKm: 1 },
      },
      replyOptions: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ],
      promptText: "Radar?",
      answer: "yes",
    };

    createAnnotation.mockResolvedValue({
      id: "pq-radar-cancel-race",
    } as AnnotationRecord);
    updatePendingQuestion.mockRejectedValue(
      new FirebaseError("permission-denied", "Missing or insufficient permissions."),
    );
    getPendingQuestionStatus.mockResolvedValue("answered");
    getPendingQuestionStatusFromServer.mockResolvedValue("cancelled");

    renderHook(() =>
      usePendingQuestionResolver({
        sessionId: "session-1",
        enabled: true,
        pendingQuestions: [radarPending],
        createAnnotation,
        deleteAnnotation,
        gameArea,
      }),
    );

    await waitFor(() => {
      expect(deleteAnnotation).toHaveBeenCalledWith("pq-radar-cancel-race");
    });

    expect(getPendingQuestionStatusFromServer).toHaveBeenCalledWith(
      "session-1",
      "pq-radar-cancel-race",
    );
    expect(emitQuestionAnsweredActivity).not.toHaveBeenCalled();
  });
});
