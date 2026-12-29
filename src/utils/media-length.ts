import type { Feed, FeedItem } from "../types/types";

/** The episodes a podcast player lists beside the one it plays. */
export function podcastEpisodesOf(
  feed: Pick<Feed, "items"> | undefined,
): FeedItem[] | undefined {
  return feed?.items.filter(({ mediaType }) => mediaType === "podcast");
}

/** A position this close to the end counts as played to the end. */
const END_TOLERANCE_SECONDS = 5;

/** Reads "3600", "62:05" or "1:02:05", the forms feeds give a length in. */
export function parseLengthSeconds(text: string | undefined): number | null {
  const parts = (text ?? "").trim().split(":");
  if (parts.length > 3 || !parts.every((part) => /^\d+(\.\d+)?$/.test(part))) {
    return null;
  }
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return seconds > 0 ? seconds : null;
}

/** What the player measured, else what the feed says, else null. */
export function mediaLengthSeconds(item: FeedItem): number | null {
  const measured = item.playbackProgress?.duration;
  return measured && measured > 0
    ? measured
    : parseLengthSeconds(item.duration ?? item.itunes?.duration);
}

/** Whether the saved position is at the end, so there is nothing to resume. */
export function isPlayedToEnd(item: FeedItem): boolean {
  const { position = 0, duration = 0 } = item.playbackProgress ?? {};
  return duration > 0 && position >= duration - END_TOLERANCE_SECONDS;
}

/** Whether playback was left part of the way through. */
export function isStarted(item: FeedItem): boolean {
  return (item.playbackProgress?.position ?? 0) > 0 && !isPlayedToEnd(item);
}

export function remainingSeconds(item: FeedItem): number | null {
  const length = mediaLengthSeconds(item);
  if (length === null || !isStarted(item)) return length;
  return Math.max(0, length - (item.playbackProgress?.position ?? 0));
}

/** "42 min", "1 h" or "1 h 5 min". Less than a minute reads as "1 min". */
export function formatLength(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "30m15s", or "1h05m" from an hour on, for places with little room. */
export function formatShortLength(seconds: number): string {
  const whole = Math.round(seconds);
  const pad = (value: number): string => String(value).padStart(2, "0");
  const minutes = Math.floor(whole / 60);
  return minutes < 60
    ? `${minutes}m${pad(whole % 60)}s`
    : `${Math.floor(minutes / 60)}h${pad(minutes % 60)}m`;
}

/** What is left after the position a player reported, or after the saved one. */
export function describeTimeLeft(
  item: FeedItem,
  position: number | null,
): string {
  const length = mediaLengthSeconds(item);
  if (position === null || length === null) return describeLength(item);
  return `${formatLength(Math.max(0, length - position))} left`;
}

/** "42 min left" for a started item, its length otherwise, "" when unknown. */
export function describeLength(item: FeedItem): string {
  const seconds = remainingSeconds(item);
  if (seconds === null) return "";
  return isStarted(item)
    ? `${formatLength(seconds)} left`
    : formatLength(seconds);
}
