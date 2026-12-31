import { useSyncExternalStore } from "react";
import { readLiveAuthUid, subscribeLiveAuthUid } from "@/services/core/firebase/liveAuthUid";

export function useLiveAuthUid(): string | undefined {
  return useSyncExternalStore(subscribeLiveAuthUid, readLiveAuthUid, () => undefined);
}
