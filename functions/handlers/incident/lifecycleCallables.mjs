import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { isAdminAuth, requireAdminAuth, resolveAdminEmail } from "../../admin/adminAccess.mjs";
import { cancelOpenPendingQuestions, moderateSession } from "../../admin/moderateSession.mjs";
import { applyIncidentMitigationHandler } from "../../incident/applyIncidentMitigation.mjs";
import { createIncidentHandler } from "../../incident/createIncident.mjs";
import { launchCursorHotfixForIncident } from "../../incident/launchCursorHotfix.mjs";
import { launchIncidentCursorAgentHandler } from "../../incident/launchIncidentCursorAgent.mjs";
import { notifyReporterResolved } from "../../incident/notifyReporterResolved.mjs";
import { patchPosthogIssueStatus } from "../../incident/posthogIssueStatus.mjs";
import { postIncidentMessageHandler } from "../../incident/postIncidentMessage.mjs";
import { publishIncidentHotfixHandler } from "../../incident/publishIncidentHotfix.mjs";
import { sendIncidentEmail } from "../../incident/sendIncidentEmail.mjs";
import { updateIncidentStatusHandler } from "../../incident/updateIncidentStatus.mjs";
import { enforceAppCheck } from "../../lib/appCheck.mjs";
import { consumeRateLimit } from "../../lib/firestoreRateLimit.mjs";
import { withFunctionsExceptionHandler } from "../../lib/functionsException.mjs";
import {
  cursorApiKey,
  cursorHotfixRepoUrl,
  cursorHotfixStartingRef,
  incidentEmailSecret,
  incidentWorkerBaseUrl,
  mapIncidentError,
  posthogPersonalApiKey,
  posthogProjectApiKey,
} from "./shared.mjs";

export const createIncident = onCall(
  {
    secrets: [posthogProjectApiKey, incidentEmailSecret, cursorApiKey],
    enforceAppCheck,
  },
  withFunctionsExceptionHandler(async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }

    const db = getFirestore();
    const workerBaseUrl = incidentWorkerBaseUrl.value();
    const secret = incidentEmailSecret.value();
    const adminEmail = resolveAdminEmail();

    try {
      return await createIncidentHandler(
        db,
        {
          uid: request.auth.uid,
          reporterRole: request.data?.reporterRole ?? null,
          playerNote: request.data?.playerNote ?? null,
          diagnostics: request.data?.diagnostics,
        },
        {
          rateLimit: (options) => consumeRateLimit(db, options),
          sendEmail: ({ subject, text, incidentUrl }) =>
            sendIncidentEmail({
              workerBaseUrl,
              secret,
              adminEmail,
              subject,
              text,
              incidentUrl,
            }),
          incidentUrlBase: workerBaseUrl,
          launchCursorHotfix: (payload) =>
            launchCursorHotfixForIncident(db, payload, {
              apiKey: cursorApiKey.value(),
              repositoryUrl: cursorHotfixRepoUrl.value(),
              startingRef: cursorHotfixStartingRef.value(),
            }),
        },
      );
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);

export const postIncidentMessage = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }

    const db = getFirestore();
    try {
      return await postIncidentMessageHandler(
        db,
        {
          incidentId: request.data?.incidentId,
          uid: request.auth.uid,
          isAdmin: isAdminAuth(request.auth),
          text: request.data?.text,
        },
        {
          rateLimit: (options) => consumeRateLimit(db, options),
        },
      );
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);

export const applyIncidentMitigation = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const db = getFirestore();
    try {
      return await applyIncidentMitigationHandler(
        db,
        {
          incidentId: request.data?.incidentId,
          type: request.data?.type,
          uid: request.auth.uid,
          note: request.data?.note,
        },
        {
          moderate: (sessionId, action, adminUid) =>
            moderateSession(db, sessionId, action, adminUid),
          clearPendingQuestions: (sessionId) => cancelOpenPendingQuestions(db, sessionId),
        },
      );
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);

export const updateIncidentStatus = onCall(
  {
    secrets: [posthogProjectApiKey, posthogPersonalApiKey, incidentEmailSecret],
    enforceAppCheck,
  },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const db = getFirestore();
    const workerBaseUrl = incidentWorkerBaseUrl.value();
    const secret = incidentEmailSecret.value();
    const homeUrl =
      (typeof workerBaseUrl === "string" && workerBaseUrl.length > 0
        ? `${workerBaseUrl.replace(/\/+$/, "")}/`
        : null) || "https://jetlag.gelbhart.dev/";
    try {
      return await updateIncidentStatusHandler(
        db,
        {
          incidentId: request.data?.incidentId,
          status: request.data?.status,
          uid: request.auth.uid,
        },
        {
          posthogSync: {
            patch: patchPosthogIssueStatus,
            apiKey: posthogPersonalApiKey.value(),
          },
          notifyReporterResolved: (args) =>
            notifyReporterResolved(db, args, {
              getUserEmail: async (uid) => {
                try {
                  const user = await getAuth().getUser(uid);
                  return user.email || null;
                } catch {
                  return null;
                }
              },
              sendEmail: ({ subject, text, audience, to }) =>
                sendIncidentEmail({
                  workerBaseUrl,
                  secret,
                  subject,
                  text,
                  audience,
                  to,
                }),
              homeUrl,
            }),
        },
      );
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);

export const publishIncidentHotfix = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const db = getFirestore();
    try {
      return await publishIncidentHotfixHandler(db, {
        incidentId: request.data?.incidentId,
        toVersion: request.data?.toVersion,
        graceSeconds: request.data?.graceSeconds,
        uid: request.auth.uid,
      });
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);

export const launchIncidentCursorAgent = onCall(
  {
    secrets: [posthogProjectApiKey, cursorApiKey],
    enforceAppCheck,
  },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);

    const db = getFirestore();
    try {
      return await launchIncidentCursorAgentHandler(
        db,
        {
          incidentId: request.data?.incidentId,
          uid: request.auth.uid,
        },
        {
          launchDeps: {
            apiKey: cursorApiKey.value(),
            repositoryUrl: cursorHotfixRepoUrl.value(),
            startingRef: cursorHotfixStartingRef.value(),
          },
        },
      );
    } catch (error) {
      mapIncidentError(error);
    }
  }),
);
