type Scheduler = (callback: () => void) => void;

function afterNextPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(callback);
  });
}

let styleChangeEpoch = 0;

export function cancelPendingMapStyleChange(): void {
  styleChangeEpoch += 1;
}

/** Yield paint before basemap style swap (map-style control INP). */
export function scheduleMapStyleChange(
  apply: () => void,
  schedule: Scheduler = afterNextPaint,
): void {
  const epoch = ++styleChangeEpoch;
  schedule(() => {
    if (epoch !== styleChangeEpoch) {
      return;
    }
    apply();
  });
}
