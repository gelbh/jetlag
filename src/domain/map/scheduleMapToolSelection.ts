import { startTransition } from "react";

type Scheduler = (callback: () => void) => void;

/** Yield paint before heavy tool-host mount and draft-reset re-renders (map INP). */
export function scheduleMapToolSelection(
  apply: () => void,
  schedule: Scheduler = startTransition,
): void {
  schedule(apply);
}

/** Keep analytics off the tool-slot click path. */
export function deferMapToolAnalytics(
  capture: () => void,
  defer: Scheduler = queueMicrotask,
): void {
  defer(capture);
}
