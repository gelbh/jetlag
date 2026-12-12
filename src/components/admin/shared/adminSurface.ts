export const RAISED_BG = "color-mix(in oklch, var(--color-canvas) 94%, var(--color-ink))";

/** Desk row/panel borders (comp hairline over `--color-rule`). */
export const DESK_HAIRLINE = "0.5px solid color-mix(in oklch, var(--color-rule) 65%, transparent)";

/** Default raised desk button fill (pair with `DESK_HAIRLINE`). */
export const DESK_RAISED_BUTTON = {
  background: RAISED_BG,
  color: "var(--color-ink)",
  border: DESK_HAIRLINE,
} as const;

/** Selected desk fill (pair with `DESK_SELECTED_RING`; no left-rail accent). */
export const DESK_SELECTED_BG = "var(--color-flag-soft)";

/** Soft inset outline for selected desk surfaces. */
export const DESK_SELECTED_RING =
  "inset 0 0 0 1px color-mix(in oklch, var(--color-flag) 50%, transparent)";
