import { describe, expect, it, vi } from "vitest";
import { deferMapToolAnalytics, scheduleMapToolSelection } from "./scheduleMapToolSelection";

describe("scheduleMapToolSelection", () => {
  it("runs the selection update through the provided scheduler", () => {
    const apply = vi.fn();
    const schedule = vi.fn((callback: () => void) => {
      callback();
    });

    scheduleMapToolSelection(apply, schedule);

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith(apply);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("defaults to after-next-paint scheduling, not a sync apply", () => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        callback(0);
        return 1;
      }),
    );
    const apply = vi.fn();

    scheduleMapToolSelection(apply);

    expect(requestAnimationFrame).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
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
});
