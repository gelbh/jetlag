import { httpsCallable } from "firebase/functions";
import type { BoardReceiptEntry } from "@/domain/admin/applyBoardOpPreview";
import { getFirebaseFunctions, isFirebaseConfigured } from "../core/firebase/firebase";

export type AdminOpUndoState = "available" | "undone" | "stale" | "none";

export interface AdminSessionOp {
  id: string;
  kind: string;
  action: string;
  at: string;
  byUid: string;
  annotationIds?: string[];
  noticeId?: string;
  summary?: string;
  before?: BoardReceiptEntry[];
  after?: BoardReceiptEntry[];
  undoneAt?: string;
  undoneByUid?: string;
  undoOfOpId?: string;
  undoState?: AdminOpUndoState;
  undoBlockedReason?: string;
}

interface ListSessionOpsResponse {
  ops: AdminSessionOp[];
}

export async function adminListSessionOps(sessionId: string): Promise<AdminSessionOp[]> {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase is not configured.");
  }

  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<{ sessionId: string }, ListSessionOpsResponse>(
    functions,
    "adminListSessionOps",
  );
  const result = await callable({ sessionId });
  return result.data.ops ?? [];
}
