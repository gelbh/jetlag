import { z } from "zod";
import { TRANSIT_ROUTE_MODES } from "@/domain/map/transit";
import { SESSION_ACTIVITY_TYPES } from "@/domain/session/activity/sessionActivityLog";

export const firestoreGameAreaSchema = z
  .object({
    south: z.number().finite(),
    west: z.number().finite(),
    north: z.number().finite(),
    east: z.number().finite(),
    geometryJson: z.string().optional(),
  })
  .passthrough();

export const sessionDocumentSchema = z
  .object({
    code: z.string().optional(),
    gameArea: z.unknown(),
    hostUid: z.string().optional(),
    createdAt: z.unknown(),
    memberUids: z.array(z.string()).optional(),
    memberRoles: z.record(z.string(), z.enum(["seeker", "hider", "observer", "admin"])).optional(),
    gameSize: z.enum(["small", "medium", "large"]).optional(),
    distanceUnit: z.enum(["imperial", "metric"]).optional(),
    hidingZoneRadiusMeters: z.number().finite().optional(),
    hidingPeriodMinutes: z.number().finite().optional(),
    photoAnswerDeadlineMinutes: z.number().finite().optional(),
    questionAnswerDeadlineMinutes: z.number().finite().optional(),
    disabledTools: z.array(z.string()).optional(),
    tentaclesEnabled: z.boolean().optional(),
    thermometerPresetMiles: z.array(z.number().finite()).optional(),
    thermometerPresetMeters: z.array(z.number().finite()).optional(),
    tentacleMediumRadiusMeters: z.number().finite().optional(),
    tentacleLargeRadiusMeters: z.number().finite().optional(),
    customMatchingAreas: z.record(z.string(), z.unknown()).optional(),
    customCategories: z.array(z.unknown()).optional(),
    customLocationPins: z.array(z.unknown()).optional(),
    customMeasureGeometries: z.array(z.unknown()).optional(),
    regionPackId: z.string().optional(),
    regionPackSubregionId: z.string().optional(),
    bundledGeoRevision: z.number().int().positive().optional(),
    playAreaFromPack: z.boolean().optional(),
    expansionPackEnabled: z.boolean().optional(),
    boardEconomyEnabled: z.boolean().optional(),
    customQuestionPackEnabled: z.boolean().optional(),
    previewQuestionBeforeSend: z.boolean().optional(),
    tier: z.enum(["free", "premium"]).optional(),
    transitMetroId: z.string().optional(),
    transitStationFilter: z
      .union([
        z.literal("all"),
        z.enum(TRANSIT_ROUTE_MODES),
        // Recoverable: empty / unknown tokens → normalizeTransitStationFilter
        z.array(z.string()),
      ])
      .optional(),
    endedAt: z.string().optional(),
    status: z.enum(["active", "ended"]).optional(),
    timerAccumulatedMs: z.number().finite().optional(),
    timerRunningSince: z.union([z.string(), z.null()]).optional(),
    sessionResetAt: z.string().optional(),
    lastActiveAt: z.string().optional(),
    endGameStartedAt: z.string().optional(),
    endGameStartedByUid: z.string().optional(),
    endGameRequestedAt: z.string().optional(),
    endGameRequestedByUid: z.string().optional(),
    foundRequestedAt: z.string().optional(),
    foundRequestedByUid: z.string().optional(),
    foundConfirmedAt: z.string().optional(),
    foundConfirmedByUid: z.string().optional(),
    gameOutcome: z.enum(["found", "ended_early", "abandoned"]).optional(),
    gameResultId: z.string().optional(),
    roundNumber: z.number().int().nonnegative().optional(),
    hostAppVersion: z.string().optional(),
    memberAppVersions: z.record(z.string(), z.string()).optional(),
    gameAreaLabel: z.string().optional(),
    opsMitigation: z
      .object({
        id: z.string(),
        type: z.enum(["soft_reload", "reset_board", "clear_pending_questions", "end_session"]),
        appliedAt: z.string(),
        appliedByUid: z.string(),
        incidentId: z.string(),
        note: z.string().optional(),
      })
      .passthrough()
      .optional(),
    requiredMinAppVersion: z.string().optional(),
    requiredMinAppVersionSetAt: z.string().optional(),
    requiredMinAppVersionGraceSeconds: z.number().finite().optional(),
    mode: z.enum(["classic", "castleSiege"]).optional(),
    castleSiegeRoles: z
      .record(z.string(), z.enum(["teamA", "teamB", "referee", "observer"]))
      .optional(),
    seriesLength: z.union([z.literal(1), z.literal(3)]).optional(),
    gameIndex: z.number().int().positive().optional(),
    score: z
      .object({
        teamA: z.number().int().nonnegative(),
        teamB: z.number().int().nonnegative(),
      })
      .optional(),
    seriesOutcome: z.enum(["complete", "abandoned"]).optional(),
    setupMode: z.enum(["pregame", "fairSplit"]).optional(),
    arena: z.record(z.string(), z.unknown()).optional(),
    border: z.object({ geometryJson: z.string() }).passthrough().optional(),
    neutralBelt: z.object({ geometryJson: z.string() }).passthrough().optional(),
    dials: z.record(z.string(), z.unknown()).optional(),
    coinAssignment: z
      .object({
        teamA: z.enum(["left", "right"]),
        teamB: z.enum(["left", "right"]),
      })
      .optional(),
  })
  .passthrough()
  .refine((value) => value.gameArea !== undefined && value.gameArea !== null, {
    message: "Session game area is missing or invalid.",
  });

export const annotationDocumentSchema = z
  .object({
    type: z.string().min(1),
    geometryJson: z.string().optional(),
    geometry: z.unknown().optional(),
    metadata: z.unknown().optional(),
    status: z.string().optional(),
    updatedAt: z.unknown().optional(),
  })
  .passthrough()
  .refine((value) => Boolean(value.geometryJson || value.geometry), {
    message: "Annotation geometry is missing.",
  });

export const pendingQuestionDocumentSchema = z
  .object({
    toolType: z.string().min(1),
    createdByUid: z.string().optional(),
    createdAt: z.unknown().optional(),
    status: z.enum(["walking", "pending", "answered", "resolved", "cancelled"]).optional(),
    placement: z
      .object({
        geometryJson: z.string().optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough()
      .optional(),
    replyOptions: z.array(z.unknown()).optional(),
    promptText: z.string().optional(),
    answer: z.unknown().optional(),
    answerableAt: z.string().optional(),
    receivedAt: z.unknown().optional(),
    deadlineExpiredAt: z.string().optional(),
    answeredLate: z.boolean().optional(),
    resolvedAnnotationId: z.string().optional(),
    cardDraw: z.number().finite().optional(),
    cardKeep: z.number().finite().optional(),
    /** Filtered in the deserializer so an unknown marker never drops the question. */
    cardReward: z.unknown().optional(),
    /** Filtered in the deserializer so an unknown marker never drops the question. */
    cardSpend: z.unknown().optional(),
    cardSpendKind: z.unknown().optional(),
    /** Validated in the deserializer so a malformed roll never fails the whole document. */
    randomizedTo: z.unknown().optional(),
  })
  .passthrough();

export const activityLogDocumentSchema = z
  .object({
    type: z.enum(SESSION_ACTIVITY_TYPES),
    createdAt: z.string().min(1),
    payload: z.record(z.string(), z.unknown()),
    createdByUid: z.string().optional(),
  })
  .passthrough();

export type SessionDocument = z.infer<typeof sessionDocumentSchema>;
export type AnnotationDocument = z.infer<typeof annotationDocumentSchema>;
export type PendingQuestionDocument = z.infer<typeof pendingQuestionDocumentSchema>;
export type ActivityLogDocument = z.infer<typeof activityLogDocumentSchema>;

export const userEntitlementsDocumentSchema = z
  .object({
    stripeCustomerId: z.string().optional(),
    premiumSessionCredits: z.number().finite().optional(),
    lifetimePremium: z.boolean().optional(),
    subscription: z
      .object({
        status: z.string().optional(),
        plan: z.enum(["monthly", "yearly"]).optional(),
        currentPeriodEnd: z.unknown().optional(),
        stripeSubscriptionId: z.string().optional(),
      })
      .optional(),
    trialUsedAt: z.unknown().optional(),
    trialEndsAt: z.unknown().optional(),
    updatedAt: z.unknown().optional(),
  })
  .passthrough();

export type UserEntitlementsDocument = z.infer<typeof userEntitlementsDocumentSchema>;
