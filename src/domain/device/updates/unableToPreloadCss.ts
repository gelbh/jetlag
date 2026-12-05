export function isUnableToPreloadCssMessage(message: string): boolean {
  return message.startsWith("Unable to preload CSS");
}
