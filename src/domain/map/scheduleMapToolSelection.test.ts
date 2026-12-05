import { describe, expect, it, vi } from "vitest";
import {
  cancelPendingMapToolSelection,
  deferMapToolAnalytics,
  scheduleMapToolSelection,
} from "./scheduleMapToolSelection";

describe("scheduleMapToolSelection", () => {
  it("runs the selection update through the provided scheduler", () => {
    const apply = vi.fn();
    const schedule = vi.fn((callback: () => void) => {
      callback();
    });

    scheduleMapToolSelection(apply, schedule);

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("defaults to after-next-paint scheduling, not a sync apply", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        frames.push(callback);
        return frames.length;
      }),
    );
    const apply = vi.fn();

    scheduleMapToolSelection(apply);

    expect(apply).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);

    frames[0]?.(0);
    expect(apply).not.toHaveBeenCalled();
    expect(frames).toHaveLength(2);

    frames[1]?.(0);
    expect(apply).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("skips a deferred apply after cancelPendingMapToolSelection", () => {
    let run: (() => void) | undefined;
    const apply = vi.fn();

    scheduleMapToolSelection(apply, (callback) => {
      run = callback;
    });
    cancelPendingMapToolSelection();
    run?.();

    expect(apply).not.toHaveBeenCalled();
  });
});

describe("deferMapToolAnalytics", () => {
  it("does not run capture synchronously", () => {
    const capture = vi.fn();
    const defer = vi.fn((_callback: () => void) => {
      // intentionally do not run yet
    });

    deferMapToolAnalytics(capture, defer);

    expect(defer).toHaveBeenCalledTimes(1);
    expect(capture).not.toHaveBeenCalled();
  });

  it("skips capture when selection was cancelled after schedule", () => {
    let run: (() => void) | undefined;
    const capture = vi.fn();

    scheduleMapToolSelection(
      () => {},
      (callback) => {
        run = callback;
      },
    );
    deferMapToolAnalytics(capture, (callback) => {
      run = callback;
    });
    cancelPendingMapToolSelection();
    run?.();

    expect(capture).not.toHaveBeenCalled();
  });
});
