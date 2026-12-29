import { httpsCallable } from "firebase/functions";
import { BULK_BOARD_OP_CAP } from "@/domain/admin/applyBoardOpPreview";
import { getFirebaseFunctions, isFirebaseConfigured } from "../core/firebase/firebase";

export type AdminBoardBulkAction = "softDeleteAnnotations" | "restoreAnnotations";

export type AdminBoardOpsAction =
  | "listAnnotations"
  | "softDeleteAnnotation"
  | "restoreAnnotation"
  | "recomputeThermometerFromHide"
  | AdminBoardBulkAction;

export interface AdminBoardAnnotationSummary {
  id: string;
  type: string;
  status: string;
  createdAt: string | null;
  answerSummary: string | null;
  hotterTowards: string | null;
  radiusMeters: number | null;
}

interface AdminSessionBoardOpsRequest {
  sessionId: string;
  action: AdminBoardOpsAction;
  annotationId?: string;
}

interface ListAnnotationsResponse {
  annotations: AdminBoardAnnotationSummary[];
}

interface MutateAnnotationResponse {
  ok: true;
  annotationId: string;
  status: string;
  thermometerAnswer?: string;
  hotterTowards?: string;
}

interface BulkBoardOpsRequest {
  sessionId: string;
  action: AdminBoardBulkAction;
  annotationIds: string[];
}

interface BulkBoardOpsResponse {
  ok: true;
  annotationIds: string[];
  status: string;
}

export async function adminListBoardAnnotations(
  sessionId: string,
): Promise<AdminBoardAnnotationSummary[]> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<AdminSessionBoardOpsRequest, ListAnnotationsResponse>(
    functions,
    "adminSessionBoardOps",
  );

  const result = await callable({ sessionId, action: "listAnnotations" });
  return result.data.annotations ?? [];
}

export async function adminSessionBoardOps(
  sessionId: string,
  action: Exclude<AdminBoardOpsAction, "listAnnotations" | AdminBoardBulkAction>,
  annotationId: string,
): Promise<MutateAnnotationResponse> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<AdminSessionBoardOpsRequest, MutateAnnotationResponse>(
    functions,
    "adminSessionBoardOps",
  );

  const result = await callable({ sessionId, action, annotationId });
  return result.data;
}

export async function adminBulkSessionBoardOps(
  sessionId: string,
  action: AdminBoardBulkAction,
  annotationIds: readonly string[],
): Promise<BulkBoardOpsResponse> {
  if (annotationIds.length < 1 || annotationIds.length > BULK_BOARD_OP_CAP) {
    throw new Error("annotationIds must contain 1 to 20 ids.");
  }
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<BulkBoardOpsRequest, BulkBoardOpsResponse>(
    functions,
    "adminSessionBoardOps",
  );
  const result = await callable({
    sessionId,
    action,
    annotationIds: [...annotationIds],
  });
  return result.data;
}

export async function adminUndoSessionOp(sessionId: string, opId: string) {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<
    { sessionId: string; action: "undoSessionOp"; opId: string },
    { ok: true; opId: string; annotationIds: string[] }
  >(functions, "adminSessionBoardOps");
  const result = await callable({ sessionId, action: "undoSessionOp", opId });
  return result.data;
}
