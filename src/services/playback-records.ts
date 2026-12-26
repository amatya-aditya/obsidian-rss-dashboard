import type { FeedItem, RssDashboardSettings } from "../types/types";
import type { FinishedMediaNotes } from "./finished-media-notes";
import type { QueuedMediaKind } from "./playback-queue-service";
import type { PlayingTimeService } from "./playing-time-service";

/** What the plugin notes about playing: hours, finished items, notes (#2296). */
export class PlaybackRecords {
  constructor(
    readonly time: PlayingTimeService,
    private readonly notes: FinishedMediaNotes,
    private readonly getSettings: () => Pick<RssDashboardSettings, "feeds">,
  ) {}

  private feedIdOf(item: FeedItem): string {
    const feed = this.getSettings().feeds.find(
      ({ url }) => url === item.feedUrl,
    );
    return feed?.feedId ?? "";
  }

  /** `content` is how much of the item played in those seconds. */
  played(
    item: FeedItem,
    kind: QueuedMediaKind | null,
    seconds: number,
    content: number,
  ): void {
    this.time.add(
      this.feedIdOf(item),
      kind === "podcast"
        ? { listened: seconds, saved: Math.max(0, content - seconds) }
        : { watched: seconds },
    );
  }

  paused(): void {
    this.time.writeSoon();
  }

  /** Returns what takes the entries back. */
  finished(item: FeedItem, kind: QueuedMediaKind): () => void {
    const removeNotes = this.notes.finished(item, kind);
    // Twitch reports no playing time, so it is left out of the totals.
    if (kind === "twitch" || !this.time.isCounting()) return removeNotes;
    const feedId = this.feedIdOf(item);
    const count = (by: 1 | -1): void => {
      this.time.add(feedId, {
        [kind === "podcast" ? "podcasts" : "videos"]: by,
      });
      this.time.writeSoon();
    };
    count(1);
    return () => {
      count(-1);
      removeNotes();
    };
  }
}
