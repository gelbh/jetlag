import { httpsCallable } from "firebase/functions";
import type { SessionNoticeTone } from "@/domain/session/opsNotice";
import type { OpsNoticeTemplateRecord } from "@/domain/session/opsNoticeTemplates";
import { getFirebaseFunctions, isFirebaseConfigured } from "../core/firebase/firebase";

interface ListOpsNoticeTemplatesResponse {
  templates: OpsNoticeTemplateRecord[];
}

interface UpsertOpsNoticeTemplateRequest {
  id: string;
  label: string;
  text: string;
  tone: SessionNoticeTone;
  ttlSeconds: number;
}

export async function adminListOpsNoticeTemplates(options?: {
  includeArchived?: boolean;
}): Promise<OpsNoticeTemplateRecord[]> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<{ includeArchived?: boolean }, ListOpsNoticeTemplatesResponse>(
    functions,
    "adminListOpsNoticeTemplates",
  );
  const result = await callable({
    includeArchived: options?.includeArchived === true,
  });
  return result.data.templates ?? [];
}

export async function adminUpsertOpsNoticeTemplate(
  input: UpsertOpsNoticeTemplateRequest,
): Promise<OpsNoticeTemplateRecord> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<UpsertOpsNoticeTemplateRequest, OpsNoticeTemplateRecord>(
    functions,
    "adminUpsertOpsNoticeTemplate",
  );
  const result = await callable(input);
  return result.data;
}

export async function adminArchiveOpsNoticeTemplate(id: string): Promise<OpsNoticeTemplateRecord> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<{ id: string }, OpsNoticeTemplateRecord>(
    functions,
    "adminArchiveOpsNoticeTemplate",
  );
  const result = await callable({ id });
  return result.data;
}

export async function adminReorderOpsNoticeTemplates(
  orderedIds: readonly string[],
): Promise<{ ok: true }> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<{ orderedIds: string[] }, { ok: true }>(
    functions,
    "adminReorderOpsNoticeTemplates",
  );
  const result = await callable({ orderedIds: [...orderedIds] });
  return result.data;
}
