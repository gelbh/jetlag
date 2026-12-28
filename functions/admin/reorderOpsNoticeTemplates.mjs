import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { reorderOpsNoticeTemplates } from "./opsNoticeTemplates.mjs";

export const adminReorderOpsNoticeTemplates = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);
    return reorderOpsNoticeTemplates(getFirestore(), request.data?.orderedIds, request.auth.uid);
  }),
);
