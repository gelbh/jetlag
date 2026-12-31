import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { bindLiveAuth, resetLiveAuthUidForTests } from "@/services/core/firebase/liveAuthUid";
import { useLiveAuthUid } from "./useLiveAuthUid";

describe("useLiveAuthUid", () => {
  afterEach(() => {
    resetLiveAuthUidForTests();
  });

  it("returns undefined after live auth signs out", () => {
    const auth = { currentUser: { uid: "uid-1" } as { uid: string } | null };
    let emit: (user: { uid: string } | null) => void = () => {};
    bindLiveAuth(auth, (_auth, next) => {
      emit = next;
      return () => {};
    });

    const { result } = renderHook(() => useLiveAuthUid());
    expect(result.current).toBe("uid-1");

    act(() => {
      auth.currentUser = null;
      emit(null);
    });

    expect(result.current).toBeUndefined();
  });
});
