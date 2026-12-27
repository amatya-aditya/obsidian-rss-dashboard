import { Notice, setIcon } from "obsidian";
import type {
  PlaybackQueueService,
  QueueChange,
  QueuedMedia,
} from "../services/playback-queue-service";
import { queuedMediaKind } from "../services/playback-queue-service";
import type { FeedItem } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import {
  describeLength,
  formatLength,
  remainingSeconds,
} from "../utils/media-length";
import { PlayClock } from "../utils/play-clock";

const UNDO_NOTICE_MS = 6000;
/** How many waiting items the player lists. The queue itself shows them all. */
const UP_NEXT_COUNT = 4;

let shownNotice: Notice | null = null;

/**
 * Says what happened to the queue and offers the way back. It replaces the one
 * before it, whose Undo would also take back what was done since. Pass
 * `openQueue` where the queue is out of sight, to offer the way there too.
 */
export function showQueueUndo(
  message: string,
  change: QueueChange | null,
  openQueue?: () => void,
): void {
  if (!change) return;
  shownNotice?.hide();
  shownNotice = new Notice(
    createFragment((fragment) => {
      fragment.createSpan({ text: message });
      const addButton = (text: string, onClick: () => void): void =>
        fragment
          .createEl("button", {
            cls: "rss-dashboard-queue-notice-button",
            text,
            attr: { type: "button" },
          })
          .addEventListener("click", onClick);
      addButton("Undo", () => change.undo());
      if (openQueue) addButton("Show queue", openQueue);
    }),
    UNDO_NOTICE_MS,
  );
}

export function queuedMediaIcon(kind: QueuedMedia["kind"]): string {
  return kind === "podcast" ? "headphones" : "play-circle";
}

/** Such as "3 items · 1 h 5 min left". */
export function describeQueue(entries: readonly QueuedMedia[]): string {
  const parts = [`${entries.length} item${entries.length === 1 ? "" : "s"}`];
  const lengths = entries.map(({ item }) => remainingSeconds(item));
  const total = lengths.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  if (total > 0) parts.push(`${formatLength(total)} left`);
  const unknown = lengths.filter((length) => length === null).length;
  if (unknown > 0) parts.push(`${unknown} of unknown length`);
  return parts.join(" · ");
}

/** What a player asks of the playback queue. */
export interface PlayerQueueHooks {
  /** Draws the "Up next" list below the controls. */
  render: (parent: HTMLElement, item: FeedItem) => void;
  /** Returns true when the queue decided what follows `item`. */
  handleEnded: (item: FeedItem, canStartNext?: boolean) => boolean;
  /** Reports the position while `item` plays, for the playing time (#2296). */
  notePlaying: (item: FeedItem, position: number, rate: number) => void;
  /** Playing stopped, for now or for good. */
  notePaused: () => void;
}

export interface QueuePlaybackHost {
  /** Shows an item in this host's player and starts it. */
  play: (item: FeedItem) => void;
  openQueue: () => void;
  /** The setting "Start the next item automatically". */
  startsNext: () => boolean;
}

/**
 * The queue's side of one player place, the Reader or the dashboard's own
 * reader pane: what happens when an item ends, and the "Up next" list (#2295).
 */
export class QueuePlayback implements PlayerQueueHooks {
  private upNextEl: HTMLElement | null = null;
  private current: FeedItem | null = null;
  private readonly stopListening: () => void;
  private playing: FeedItem | null = null;
  private readonly clock = new PlayClock((seconds, content) => {
    const { playing, queue } = this;
    if (!playing) return;
    queue.records?.played(playing, queuedMediaKind(playing), seconds, content);
  });

  constructor(
    private readonly queue: PlaybackQueueService,
    private readonly host: QueuePlaybackHost,
  ) {
    this.stopListening = queue.subscribe(() => this.redraw());
  }

  /** Whether the player that opens `item` should start it at once. */
  takeStartRequest(item: FeedItem): boolean {
    return this.queue.takeStartRequest(item);
  }

  notePlaying(item: FeedItem, position: number, rate: number): void {
    if (this.playing?.guid !== item.guid) this.notePaused();
    this.playing = item;
    this.clock.sample(position, rate);
  }

  notePaused(): void {
    if (!this.playing) return;
    this.clock.stop();
    this.playing = null;
    this.queue.records?.paused();
  }

  /**
   * Called when an item played to its end. Returns false when the queue has no
   * part in it, so that the player goes on as it does without a queue.
   */
  handleEnded(item: FeedItem, canStartNext = true): boolean {
    this.notePaused();
    if (!this.queue.isQueued(item) && this.queue.upNext(item).length === 0) {
      this.queue.finish(item);
      return false;
    }
    this.finish(item, canStartNext);
    return true;
  }

  private finish(item: FeedItem, canStartNext: boolean): void {
    const next = this.queue.upNext(item)[0];
    const change = this.queue.finish(item);
    const starts = canStartNext && this.host.startsNext() && next !== undefined;
    showQueueUndo(
      next
        ? starts
          ? "Finished. Playing the next item."
          : "Finished and removed from the queue"
        : "Finished. The queue is empty.",
      change,
    );
    if (starts) this.play(next.item);
  }

  private play(item: FeedItem): void {
    this.queue.requestStart(item);
    this.host.play(item);
  }

  /** Draws "Up next" for the item a player shows. The player calls it again for each. */
  render(parent: HTMLElement, item: FeedItem): void {
    this.upNextEl?.remove();
    this.current = item;
    this.queue.notePlayer(this, item);
    this.upNextEl = parent.createDiv({
      cls: "rss-dashboard-up-next",
      attr: { role: "group", "aria-label": "Up next" },
    });
    this.redraw();
  }

  /** The player closed, or shows something that is not audio or video. */
  clear(): void {
    this.notePaused();
    this.upNextEl?.remove();
    this.upNextEl = null;
    this.current = null;
    this.queue.notePlayer(this, null);
  }

  destroy(): void {
    this.clear();
    this.stopListening();
  }

  private redraw(): void {
    const { upNextEl, current } = this;
    if (!upNextEl || !current) return;
    const focused = upNextEl.contains(upNextEl.doc.activeElement);
    upNextEl.empty();
    const kind = queuedMediaKind(current);
    const isQueued = this.queue.isQueued(current);
    const waiting = this.queue.upNext(current);

    const header = upNextEl.createDiv("rss-dashboard-up-next-header");
    setIcon(header.createSpan("rss-dashboard-up-next-icon"), "list-music");
    header.createEl("h4", { text: "Up next" });
    header.createSpan({
      cls: "rss-dashboard-up-next-summary",
      text: waiting.length > 0 ? describeQueue(waiting) : "",
    });
    const open = this.addButton(header, "Open queue", () =>
      this.host.openQueue(),
    );
    open.addClass("rss-dashboard-up-next-open");
    setIcon(open.createSpan("rss-dashboard-up-next-icon"), "chevron-right");

    if (waiting.length > 0) this.renderWaiting(upNextEl, waiting);
    else {
      upNextEl.createDiv({
        cls: "rss-dashboard-up-next-note",
        text: isQueued
          ? "Playback stops after this item."
          : "The queue is empty.",
      });
    }
    if (waiting.length > 0 && !this.host.startsNext()) {
      upNextEl.createDiv({
        cls: "rss-dashboard-up-next-note",
        text: "Automatic start is off.",
      });
    }
    if (kind === "twitch" && (isQueued || waiting.length > 0)) {
      upNextEl.createDiv({
        cls: "rss-dashboard-up-next-note",
        text: "Twitch does not report when a video ends. Mark it as finished when you are done.",
      });
    }
    this.renderControls(upNextEl, current, kind, isQueued);
    if (focused) {
      upNextEl
        .querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?.focus();
    }
  }

  /**
   * The bottom row: the buttons for this item, between the two that step
   * through the queue in its own order. Stepping takes nothing out of it.
   */
  private renderControls(
    parent: HTMLElement,
    current: FeedItem,
    kind: QueuedMedia["kind"] | null,
    isQueued: boolean,
  ): void {
    const { previous, next } = this.queue.neighbors(current);
    const canEdit = kind !== null && this.queue.canEdit();
    const canStep = previous !== null || next !== null;
    if (!canEdit && !canStep) return;
    const row = parent.createDiv("rss-dashboard-up-next-actions");
    const addStep = (
      name: string,
      icon: string,
      to: QueuedMedia | null,
    ): void => {
      if (!canStep) return;
      createIconButton({
        parent: row,
        cls: "rss-dashboard-up-next-step",
        label: to ? `${name}: ${to.item.title}` : name,
        icon,
        onClick: () => to && this.play(to.item),
      }).disabled = to === null;
    };
    addStep("Previous in the queue", "skip-back", previous);
    if (canEdit) this.renderActions(row, current, kind, isQueued);
    addStep("Next in the queue", "skip-forward", next);
  }

  private renderWaiting(parent: HTMLElement, waiting: QueuedMedia[]): void {
    const list = parent.createEl("ol", { cls: "rss-dashboard-up-next-list" });
    for (const { item, kind, feed } of waiting.slice(0, UP_NEXT_COUNT)) {
      const button = list.createEl("li").createEl("button", {
        cls: "rss-dashboard-up-next-item",
        attr: { type: "button" },
      });
      setIcon(
        button.createSpan("rss-dashboard-up-next-icon"),
        queuedMediaIcon(kind),
      );
      const text = button.createSpan("rss-dashboard-up-next-text");
      text.createSpan({
        cls: "rss-dashboard-up-next-title",
        text: item.title,
      });
      text.createSpan({
        cls: "rss-dashboard-up-next-feed",
        text: feed.title,
      });
      button.createSpan({
        cls: "rss-dashboard-up-next-length",
        text: describeLength(item),
      });
      button.addEventListener("click", () => this.play(item));
    }
  }

  private renderActions(
    actions: HTMLElement,
    current: FeedItem,
    kind: QueuedMedia["kind"],
    isQueued: boolean,
  ): void {
    if (isQueued) {
      const button = this.addButton(actions, "Mark as finished", () =>
        this.finish(current, kind !== "twitch"),
      );
      const icon = createSpan("rss-dashboard-up-next-icon");
      setIcon(icon, "check");
      button.prepend(icon);
      return;
    }
    this.addButton(actions, "Play next", () =>
      showQueueUndo("Plays next", this.queue.add(current, "next"), () =>
        this.host.openQueue(),
      ),
    );
    this.addButton(actions, "Add to queue", () =>
      showQueueUndo("Added to the queue", this.queue.add(current, "end"), () =>
        this.host.openQueue(),
      ),
    );
  }

  private addButton(
    parent: HTMLElement,
    text: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      text,
      attr: { type: "button" },
    });
    button.addEventListener("click", onClick);
    return button;
  }
}
