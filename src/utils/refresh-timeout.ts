export const DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS = 30;
export const MIN_FEED_REFRESH_TIMEOUT_SECONDS = 5;
export const MAX_FEED_REFRESH_TIMEOUT_SECONDS = 120;

/** Zero disables the deadline; nonzero refresh timeouts are whole seconds. */
export function normalizeFeedRefreshTimeoutSeconds(
  seconds: number,
): number | undefined {
  if (!Number.isInteger(seconds)) return undefined;
  if (seconds === 0) return 0;
  if (
    seconds < MIN_FEED_REFRESH_TIMEOUT_SECONDS ||
    seconds > MAX_FEED_REFRESH_TIMEOUT_SECONDS
  ) {
    return undefined;
  }
  return seconds;
}
