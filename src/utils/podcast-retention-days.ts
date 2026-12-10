/**
 * The retention window Media settings offers for podcast audio (#1915).
 *
 * A leaf module on purpose: the settings control and the retention service
 * both clamp through it, so the offered range exists once. Zero is not a
 * window — turning the setting off is the only way to disable the rule.
 */

export const PODCAST_RETENTION_MIN_DAYS = 1;
export const PODCAST_RETENTION_MAX_DAYS = 365;
export const PODCAST_RETENTION_DEFAULT_DAYS = 30;

/**
 * A usable window: whole days inside the offered range. Anything that is not a
 * finite number — a hand-edited settings file, an older import, a missing key —
 * falls back to the default rather than to zero days.
 */
export function clampPodcastRetentionDays(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return PODCAST_RETENTION_DEFAULT_DAYS;
  }
  return Math.min(
    PODCAST_RETENTION_MAX_DAYS,
    Math.max(PODCAST_RETENTION_MIN_DAYS, Math.round(value)),
  );
}

/**
 * What a typed field means. A blank or unparsable entry is null, which tells
 * the caller to restore the stored value instead of writing a new one.
 */
export function parsePodcastRetentionDays(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return clampPodcastRetentionDays(parsed);
}
