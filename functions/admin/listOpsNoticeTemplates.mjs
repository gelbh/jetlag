import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { enforceAppCheck } from "../lib/appCheck.mjs";
import { posthogProjectApiKey, withFunctionsExceptionHandler } from "../lib/functionsException.mjs";
import { requireAdminAuth } from "./adminAccess.mjs";
import { listOpsNoticeTemplates, seedOpsNoticeTemplatesIfEmpty } from "./opsNoticeTemplates.mjs";

export async function listAndSeedOpsNoticeTemplates(
  db,
  adminUid,
  { includeArchived = false } = {},
) {
  await seedOpsNoticeTemplatesIfEmpty(db, adminUid);
  return listOpsNoticeTemplates(db, { includeArchived });
}

export const adminListOpsNoticeTemplates = onCall(
  { secrets: [posthogProjectApiKey], enforceAppCheck },
  withFunctionsExceptionHandler(async (request) => {
    requireAdminAuth(request.auth);
    const includeArchived = request.data?.includeArchived === true;
    return listAndSeedOpsNoticeTemplates(getFirestore(), request.auth.uid, { includeArchived });
  }),
);
