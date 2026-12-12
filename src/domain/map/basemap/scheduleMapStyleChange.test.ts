import { describe, expect, it, vi } from "vitest";
import { cancelPendingMapStyleChange, scheduleMapStyleChange } from "./scheduleMapStyleChange";

describe("scheduleMapStyleChange", () => {
  it("runs the style update through the provided scheduler", () => {
    const apply = vi.fn();
    const schedule = vi.fn((callback: () => void) => {
      callback();
    });

    scheduleMapStyleChange(apply, schedule);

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

    scheduleMapStyleChange(apply);

    expect(apply).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);

    frames[0]?.(0);
    expect(apply).not.toHaveBeenCalled();
    expect(frames).toHaveLength(2);

    frames[1]?.(0);
    expect(apply).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("skips a deferred apply after cancelPendingMapStyleChange", () => {
    let run: (() => void) | undefined;
    const apply = vi.fn();

    scheduleMapStyleChange(apply, (callback) => {
      run = callback;
    });
    cancelPendingMapStyleChange();
    run?.();

    expect(apply).not.toHaveBeenCalled();
  });
});
