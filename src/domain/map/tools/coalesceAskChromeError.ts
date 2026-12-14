export function coalesceAskChromeError(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const candidate of candidates) {
    if (candidate != null) {
      return candidate;
    }
  }
  return null;
}
