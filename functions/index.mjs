import { getApps, initializeApp } from "firebase-admin/app";

if (getApps().length === 0) {
  initializeApp();
}

export { adminArchiveOpsNoticeTemplate } from "./admin/archiveOpsNoticeTemplate.mjs";
export { listActiveSessions } from "./admin/listActiveSessions.mjs";
export { adminListOpsNoticeTemplates } from "./admin/listOpsNoticeTemplates.mjs";
export { adminListSessionOps } from "./admin/listSessionOps.mjs";
export { adminModerateSession } from "./admin/moderateSession.mjs";
export { adminPublishSessionNotice } from "./admin/publishSessionNotice.mjs";
export { adminReorderOpsNoticeTemplates } from "./admin/reorderOpsNoticeTemplates.mjs";
export { adminSessionBoardOps } from "./admin/sessionBoardOps.mjs";
export { adminUpsertOpsNoticeTemplate } from "./admin/upsertOpsNoticeTemplate.mjs";
export {
  createBillingPortalSession,
  createCheckoutSession,
  createPremiumSession,
  getPremiumEntitlements,
  recoverPremiumByStripeEmail,
  startPremiumTrial,
  stripeWebhook,
} from "./handlers/billing.mjs";
export {
  applyIncidentMitigation,
  approveHostConfirm,
  createIncident,
  denyHostConfirm,
  launchIncidentCursorAgent,
  posthogErrorAlert,
  postIncidentMessage,
  postSupportAgentTurn,
  publishIncidentHotfix,
  sessionOpsMcp,
  updateIncidentStatus,
} from "./handlers/incident.mjs";
export {
  createPreloadRequest,
  updatePreloadRequestStatus,
} from "./handlers/preloadRequest.mjs";
export { claimUsername, profileFriends } from "./handlers/profile.mjs";
export { grantAccess, proxy } from "./handlers/proxies.mjs";
export {
  answerCastleSiegeOracleAsk,
  cancelRoleJoinRequest,
  continueCastleSiegeSeries,
  controlSessionTimerForMove,
  declareCastleSiege,
  endSession,
  forfeitCastleSiege,
  initSessionRoleGates,
  joinSessionWithRole,
  leaveHostSession,
  leaveSessionMembership,
  recomputeCastleSiegePressure,
  regenerateRolePasscode,
  repairGhostHost,
  requestRoleJoin,
  resetSessionForRematch,
  resolveCastleSiegeGame,
  resolveRoleJoinRequest,
  revealRolePasscode,
} from "./handlers/session.mjs";
export {
  captureStartingLocations,
  finalizeGameResult,
  pollSessionOpsAgentRuns,
  processSessionIntent,
  purgeStaleSessions,
  sendPosthogIncidentEmail,
  sweepPosthogIncidents,
  warmPremiumOverpassPreload,
} from "./handlers/triggers.mjs";
