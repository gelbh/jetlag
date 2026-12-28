import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { upsertOpsNoticeTemplate } from "./opsNoticeTemplates.mjs";

export const adminUpsertOpsNoticeTemplate = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);
    return upsertOpsNoticeTemplate(
      getFirestore(),
      {
        id: request.data?.id,
        label: request.data?.label,
        text: request.data?.text,
        tone: request.data?.tone,
        ttlSeconds: request.data?.ttlSeconds,
      },
      request.auth.uid,
    );
  }),
);
