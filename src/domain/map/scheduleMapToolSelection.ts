type Scheduler = (callback: () => void) => void;

/** After the next paint; Zustand store updates stay sync inside startTransition. */
function afterNextPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(callback);
  });
}

/** Yield paint before heavy tool-host mount and draft-reset re-renders (map INP). */
export function scheduleMapToolSelection(
  apply: () => void,
  schedule: Scheduler = afterNextPaint,
): void {
  schedule(apply);
}

/** Keep analytics off the tool-slot click path until after paint. */
export function deferMapToolAnalytics(
  capture: () => void,
  defer: Scheduler = afterNextPaint,
): void {
  defer(capture);
}
