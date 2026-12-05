type Scheduler = (callback: () => void) => void;

/** After the next paint; Zustand store updates stay sync inside startTransition. */
function afterNextPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(callback);
  });
}

let toolSelectEpoch = 0;

/** Drop a deferred selection/analytics pair when a later overlay or tool wins. */
export function cancelPendingMapToolSelection(): void {
  toolSelectEpoch += 1;
}

/** Yield paint before heavy tool-host mount and draft-reset re-renders (map INP). */
export function scheduleMapToolSelection(
  apply: () => void,
  schedule: Scheduler = afterNextPaint,
): void {
  const epoch = ++toolSelectEpoch;
  schedule(() => {
    if (epoch !== toolSelectEpoch) {
      return;
    }
    apply();
  });
}

/** Keep analytics off the tool-slot click path until after paint. */
export function deferMapToolAnalytics(
  capture: () => void,
  defer: Scheduler = afterNextPaint,
): void {
  const epoch = toolSelectEpoch;
  defer(() => {
    if (epoch !== toolSelectEpoch) {
      return;
    }
    capture();
  });
}
