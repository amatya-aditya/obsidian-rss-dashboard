import { Notice, setIcon } from "obsidian";
import type {
  PlaybackQueueService,
  QueueChange,
  QueuedMedia,
} from "../services/playback-queue-service";
import { queuedMediaKind } from "../services/playback-queue-service";
import { attachArticleMenu } from "../components/article-list/utils/article-row-gestures";
import type { FeedItem } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import {
  describeLength,
  describeTimeLeft,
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

/** Queues all of these that are addable, and says how many. */
export function addAllToQueue(
  queue: PlaybackQueueService,
  items: readonly FeedItem[],
  openQueue?: () => void,
  withFinished = false,
): void {
  const count = queue.addable(items, withFinished).length;
  showQueueUndo(
    `Added ${count} item${count === 1 ? "" : "s"} to the queue`,
    queue.addAll(items, withFinished),
    openQueue,
  );
}

export function queuedMediaIcon(kind: QueuedMedia["kind"]): string {
  return kind === "podcast" ? "headphones" : "play-circle";
}

/** Such as "3 items · 1 h 5 min". The time is left out unless all are known. */
function describeWaiting(waiting: readonly QueuedMedia[]): string {
  const count = `${waiting.length} item${waiting.length === 1 ? "" : "s"}`;
  let total = 0;
  for (const { item } of waiting) {
    const seconds = remainingSeconds(item);
    if (seconds === null) return count;
    total += seconds;
  }
  return total > 0 ? `${count} · ${formatLength(total)}` : count;
}

/** What a player asks of the playback queue. */
export interface PlayerQueueHooks {
  /** Draws the "Up next" list below the controls. `toggle` plays or pauses. */
  render: (
    parent: HTMLElement,
    item: FeedItem,
    toggle?: () => void,
    podcastTheme?: string,
  ) => void;
  /** Returns true when the queue decided what follows `item`. */
  handleEnded: (item: FeedItem, canStartNext?: boolean) => boolean;
  /** Reports the position while `item` plays, for the playing time (#2296). */
  notePlaying: (item: FeedItem, position: number, rate: number) => void;
  /** Playing stopped, for now or for good. */
  notePaused: () => void;
  /** Gives an item in the player's own list a queue button and its menu. */
  attachListItem: (
    itemEl: HTMLElement,
    buttonParent: HTMLElement,
    item: FeedItem,
    open: () => void,
  ) => void;
  /** Gives the player's own list a button that queues all of it (#2316). */
  attachAddAll: (parent: HTMLElement, items: readonly FeedItem[]) => void;
}

/** Opens the article menu for an item that a player lists. */
export type ShowPlayerItemMenu = (
  event: MouseEvent,
  item: FeedItem,
  itemEl: HTMLElement,
  open: () => void,
) => void;

export interface QueuePlaybackHost {
  /** Shows an item in this host's player and starts it. */
  play: (item: FeedItem) => void;
  openQueue: () => void;
  /** The setting "Start the next item automatically". */
  startsNext: () => boolean;
  showItemMenu?: ShowPlayerItemMenu;
  /** Brings the player to the front. */
  showPlayer?: () => void;
}

/**
 * The queue's side of one player place, the Reader or the dashboard's own
 * reader pane: what happens when an item ends, and the "Up next" list (#2295).
 */
export class QueuePlayback implements PlayerQueueHooks {
  private upNextEl: HTMLElement | null = null;
  private current: FeedItem | null = null;
  /** What is left of the current item, in "Now playing". */
  private nowPlayingLengthEl: HTMLElement | null = null;
  private readonly stopListening: () => void;
  private playing: FeedItem | null = null;
  private readonly clock = new PlayClock((seconds, content) => {
    const { playing, queue } = this;
    if (!playing) return;
    queue.records?.played(playing, queuedMediaKind(playing), seconds, content);
  });
  /** Redraws the queue button of each item in the player's list. */
  private readonly listButtons = new Map<HTMLElement, () => void>();

  constructor(
    private readonly queue: PlaybackQueueService,
    private readonly host: QueuePlaybackHost,
  ) {
    this.stopListening = queue.subscribe(() => {
      this.redraw();
      this.redrawListButtons();
    });
  }

  /** Whether the player that opens `item` should start it at once. */
  takeStartRequest(item: FeedItem): boolean {
    return this.queue.takeStartRequest(item);
  }

  notePlaying(item: FeedItem, position: number, rate: number): void {
    if (this.playing?.guid !== item.guid) this.notePaused();
    this.playing = item;
    this.clock.sample(position, rate);
    if (item.guid !== this.current?.guid) return;
    this.queue.nowPlaying.played(this, position);
    this.showTimeLeft(item);
  }

  /** The saved position is written now and then only, so this one is live. */
  private showTimeLeft(item: FeedItem): void {
    const el = this.nowPlayingLengthEl;
    const position = this.queue.nowPlaying.positionOf(this);
    const text = describeTimeLeft(item, position);
    if (el && el.textContent !== text) el.setText(text);
  }

  notePaused(): void {
    if (!this.playing) return;
    this.clock.stop();
    this.playing = null;
    this.queue.nowPlaying.paused(this);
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

  /**
   * Draws "Up next" for the item a player shows. The player calls it again for
   * each. Without a podcast theme it takes the colors of the Obsidian theme.
   */
  render(
    parent: HTMLElement,
    item: FeedItem,
    toggle?: () => void,
    podcastTheme?: string,
  ): void {
    this.upNextEl?.remove();
    this.current = item;
    this.queue.nowPlaying.open(this, item, toggle, this.host.showPlayer);
    this.queue.notePlayer(this, item);
    this.upNextEl = parent.createDiv({
      cls: "rss-dashboard-up-next",
      attr: { role: "group", "aria-label": "Up next" },
    });
    if (podcastTheme) {
      this.upNextEl.setAttribute("data-podcast-theme", podcastTheme);
    }
    this.redraw();
  }

  attachListItem(
    itemEl: HTMLElement,
    buttonParent: HTMLElement,
    item: FeedItem,
    open: () => void,
  ): void {
    const { showItemMenu } = this.host;
    if (showItemMenu) {
      itemEl.addClass("rss-player-list-item");
      const wasOpenedByPress = attachArticleMenu(itemEl, item, {
        showArticleContextMenu: (event) =>
          showItemMenu(event, item, itemEl, open),
      });
      // Lifting the finger after a long press must not also play the item.
      // A click from the keyboard has no detail.
      itemEl.addEventListener(
        "click",
        (event) => {
          if (event.detail === 0 || !wasOpenedByPress()) return;
          event.preventDefault();
          event.stopPropagation();
        },
        true,
      );
    }
    if (queuedMediaKind(item) && this.queue.canEdit()) {
      this.addListButton(buttonParent, item);
    }
  }

  private addListButton(parent: HTMLElement, item: FeedItem): void {
    const button = createIconButton({
      parent,
      cls: "rss-player-list-queue-button clickable-icon",
      label: `Add ${item.title} to the queue`,
      icon: "list-plus",
      onClick: (event) => {
        event.stopPropagation();
        if (this.queue.isQueued(item)) {
          showQueueUndo("Removed from the queue", this.queue.remove([item]));
          return;
        }
        showQueueUndo("Added to the queue", this.queue.add(item, "end"), () =>
          this.host.openQueue(),
        );
      },
    });
    const redraw = (): void => {
      const isQueued = this.queue.isQueued(item);
      setIcon(button, isQueued ? "list-check" : "list-plus");
      button.setAttribute(
        "aria-label",
        isQueued
          ? `Remove ${item.title} from the queue`
          : `Add ${item.title} to the queue`,
      );
      button.toggleClass("is-queued", isQueued);
    };
    redraw();
    this.listButtons.set(button, redraw);
  }

  attachAddAll(parent: HTMLElement, items: readonly FeedItem[]): void {
    if (!this.queue.canEdit()) return;
    const button = parent.createEl("button", {
      cls: "rss-player-list-add-all",
      attr: { type: "button" },
    });
    const icon = button.createSpan({ attr: { "aria-hidden": "true" } });
    const label = button.createSpan();
    // Finished episodes stay out at first; the button offers them on their own.
    const onlyFinishedLeft = (): boolean =>
      this.queue.addable(items).length === 0;
    button.addEventListener("click", () =>
      addAllToQueue(
        this.queue,
        items,
        () => this.host.openQueue(),
        onlyFinishedLeft(),
      ),
    );
    const redraw = (): void => {
      const left = this.queue.addable(items, true).length;
      const isAllAdded = left === 0;
      setIcon(icon, isAllAdded ? "list-check" : "list-plus");
      label.setText(
        isAllAdded
          ? "All added"
          : onlyFinishedLeft()
            ? `Add ${left} finished`
            : "Add all",
      );
      button.disabled = isAllAdded;
    };
    redraw();
    this.listButtons.set(button, redraw);
  }

  private redrawListButtons(): void {
    for (const [button, redraw] of this.listButtons) {
      if (button.isConnected) redraw();
      else this.listButtons.delete(button);
    }
  }

  /** The player closed, or shows something that is not audio or video. */
  clear(): void {
    this.notePaused();
    this.upNextEl?.remove();
    this.upNextEl = null;
    this.nowPlayingLengthEl = null;
    this.listButtons.clear();
    this.current = null;
    this.queue.nowPlaying.close(this);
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

    // Alone, it would only repeat the title of the player above it.
    this.nowPlayingLengthEl =
      waiting.length > 0 ? this.renderNowPlaying(upNextEl, current) : null;
    this.showTimeLeft(current);

    const header = upNextEl.createDiv("rss-dashboard-up-next-header");
    setIcon(header.createSpan("rss-dashboard-up-next-icon"), "list-music");
    header.createEl("h4", { text: "Up next" });
    header.createSpan({
      cls: "rss-dashboard-up-next-summary",
      text: waiting.length > 0 ? describeWaiting(waiting) : "",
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
    // An item outside the queue has nothing before it, and needs the room.
    if (isQueued) addStep("Previous in the queue", "skip-back", previous);
    if (canEdit) this.renderActions(row, current, kind, isQueued);
    addStep("Next in the queue", "skip-forward", next);
  }

  /** The item in the player, above those that follow it (#2318). */
  private renderNowPlaying(parent: HTMLElement, item: FeedItem): HTMLElement {
    parent
      .createDiv("rss-dashboard-up-next-header")
      .createEl("h4", { text: "Now playing" });
    const row = parent.createDiv("rss-dashboard-now-playing");
    setIcon(row.createSpan("rss-dashboard-up-next-icon"), "volume-2");
    return this.renderItemText(row, item, item.feedTitle);
  }

  /** Title, feed and length of a row. Returns the element with the length. */
  private renderItemText(
    row: HTMLElement,
    item: FeedItem,
    feedTitle: string,
  ): HTMLElement {
    const text = row.createSpan("rss-dashboard-up-next-text");
    text.createSpan({ cls: "rss-dashboard-up-next-title", text: item.title });
    text.createSpan({ cls: "rss-dashboard-up-next-feed", text: feedTitle });
    return row.createSpan({
      cls: "rss-dashboard-up-next-length",
      text: describeLength(item),
    });
  }

  private renderWaiting(parent: HTMLElement, waiting: QueuedMedia[]): void {
    const list = parent.createEl("ol", { cls: "rss-dashboard-up-next-list" });
    for (const { item, kind, feed } of waiting.slice(0, UP_NEXT_COUNT)) {
      const button = list.createEl("li").createEl("button", {
        cls: "rss-dashboard-up-next-item",
        attr: { type: "button" },
      });
      setIcon(
        button.createSpan(
          `rss-dashboard-up-next-icon ${kind === "podcast" ? "is-podcast" : "is-video"}`,
        ),
        queuedMediaIcon(kind),
      );
      this.renderItemText(button, item, feed.title);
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
