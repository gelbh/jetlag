import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions, isFirebaseConfigured } from "../core/firebase/firebase";

export interface AdminSessionOp {
  id: string;
  kind: string;
  action: string;
  at: string;
  byUid: string;
  annotationIds?: string[];
  noticeId?: string;
  summary?: string;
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
