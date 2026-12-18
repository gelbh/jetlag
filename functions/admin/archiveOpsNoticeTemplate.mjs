import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { archiveOpsNoticeTemplate } from "./opsNoticeTemplates.mjs";

export const adminArchiveOpsNoticeTemplate = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);
    return archiveOpsNoticeTemplate(getFirestore(), request.data?.id, request.auth.uid);
  }),
);
