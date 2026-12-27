import type { FeedItem, RssDashboardSettings } from "../types/types";
import type { TFile } from "obsidian";
import type { FinishedItems } from "./finished-items";
import type { FinishedMediaNotes } from "./finished-media-notes";
import type { QueuedMediaKind } from "./playback-queue-service";
import { dayKey } from "./playing-time";
import type { PlayingTimeService } from "./playing-time-service";

/** What the plugin notes about playing: hours, finished items, notes (#2296). */
export class PlaybackRecords {
  constructor(
    readonly time: PlayingTimeService,
    private readonly notes: FinishedMediaNotes,
    private readonly finishedItems: FinishedItems,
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

  /** `key` names the item in the queue. Returns what takes the entries back. */
  finished(item: FeedItem, kind: QueuedMediaKind, key: string): () => void {
    // Twitch reports no playing time, so it is left out of the totals.
    const isCounted = kind !== "twitch" && this.time.isCounting();
    const countedOn = isCounted ? dayKey(new Date()) : undefined;
    // Finished again on one day, an item keeps its one history line.
    const before = this.finishedItems.take(key)?.line;
    this.finishedItems.add(key, {
      ...(countedOn && { countedOn }),
      ...(before?.line.startsWith(`- ${dayKey(new Date())}`) && {
        line: before,
      }),
    });
    const removeNotes = this.notes.finished(item, kind, (entries) =>
      this.finishedItems.update(key, entries),
    );
    if (countedOn) this.count(item, kind, 1, countedOn);
    return () => {
      this.finishedItems.take(key);
      if (countedOn) this.count(item, kind, -1, countedOn);
      removeNotes();
    };
  }

  private count(
    item: FeedItem,
    kind: QueuedMediaKind,
    by: 1 | -1,
    day: string,
  ): void {
    this.time.countFinished(
      this.feedIdOf(item),
      kind === "podcast" ? "podcasts" : "videos",
      by,
      day,
    );
  }

  /** Whether the item finished on this device, as far as it remembers. */
  hasFinished(key: string): boolean {
    return this.finishedItems.has(key);
  }

  /** Takes a finish back later. The hours stay, because they were played. */
  async notFinished(
    item: FeedItem,
    kind: QueuedMediaKind,
    key: string,
  ): Promise<void> {
    // Its history line may still be on its way.
    await this.notes.settled();
    const entry = this.finishedItems.take(key);
    if (!entry) return;
    if (entry.countedOn) this.count(item, kind, -1, entry.countedOn);
    this.notes.notFinished(item, entry);
  }

  historyNote(): TFile | null {
    return this.notes.currentHistoryNote();
  }
}
