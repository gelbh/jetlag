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
});

describe("deferMapToolAnalytics", () => {
  it("does not run capture synchronously", async () => {
    const capture = vi.fn();
    const defer = vi.fn((callback: () => void) => {
      queueMicrotask(callback);
    });

    deferMapToolAnalytics(capture, defer);

    expect(defer).toHaveBeenCalledTimes(1);
    expect(capture).not.toHaveBeenCalled();

    await new Promise<void>((resolve) => {
      queueMicrotask(resolve);
    });

    expect(capture).toHaveBeenCalledTimes(1);
  });
});
