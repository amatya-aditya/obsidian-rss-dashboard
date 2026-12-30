import { Menu, Notice, setIcon } from "obsidian";
import type { App } from "obsidian";
import { renderFeedIcon } from "../components/article-list/utils/feed-icon";
import { attachRowSwipe } from "../components/article-list/utils/article-row-swipe";
import type {
  PlaybackQueueService,
  QueuedMedia,
} from "../services/playback-queue-service";
import { queuedMediaKind } from "../services/playback-queue-service";
import type { PodcastDownloadService } from "../services/podcast-download-service";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { createIconButton, getIconButtonAction } from "../utils/icon-button";
import { attachLongPress } from "../utils/long-press";
import {
  describeLength,
  formatLength,
  mediaLengthSeconds,
} from "../utils/media-length";
import {
  filterQueue,
  hasMenuFilters,
  isQueueFiltered,
  NO_QUEUE_FILTERS,
  QUEUE_SORTS,
  queueLength,
  type QueueFilters,
} from "../utils/queue-list";
import { setCssProps } from "../utils/platform-utils";
import { playableEpisodes } from "../services/queue-export";
import { areSwipePanelsEnabled, isInPanelEdge } from "../utils/swipe-gesture";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import { addQueuePlaceItems, type QueuePlace } from "./queue-tab";
import {
  addDownloadAllMenuItem,
  addPodcastAudioMenuItem,
} from "./podcast-download-menu";
import { showQueueUndo } from "./queue-playback";
import { attachQueueRowDrag } from "./queue-row-drag";
import { QueueNowPlaying } from "./queue-now-playing";
import { exportQueueNote, exportQueuePlaylist } from "./queue-export";
import { PlayingTimeView } from "./playing-time-view";
import { QueueSelection } from "./queue-selection";

const LOCK_STORAGE_KEY = "rss-dashboard-queue-locked";

export interface QueueViewHost {
  app: App;
  queue: PlaybackQueueService;
  getSettings: () => RssDashboardSettings;
  play: (item: FeedItem) => void;
  /** Absent where the queue has no sidebar beside it. */
  toggleSidebar?: () => void;
  /** Absent in the queue's own tab. */
  openIn?: (place: QueuePlace) => void;
  /** Opens the settings page with the Queue group. */
  openSettings: () => void;
  turnOnStatistics: () => Promise<void>;
  downloads?: PodcastDownloadService;
  /** Rows take a swipe on phones and tablets only. */
  isMobile: boolean;
}

/** The dashboard's list of what is in the playback queue (#2295). */
export class QueueView {
  private filters: QueueFilters = { ...NO_QUEUE_FILTERS };
  private isLocked: boolean;
  private rootEl: HTMLElement | null = null;
  private summaryEl!: HTMLElement;
  private noteEl!: HTMLElement;
  private listEl!: HTMLElement;
  private nowPlaying: QueueNowPlaying | null = null;
  private readonly statistics: PlayingTimeView | null;
  private isShowingStatistics = false;
  private filterButton!: HTMLButtonElement;
  private selectButton: HTMLButtonElement | null = null;
  private readonly selection = new QueueSelection({
    shownKeys: () => this.rowEls().map(({ dataset }) => dataset.queueKey ?? ""),
    onChange: () => this.showSelected(),
    remove: (keys) => this.removeSelected(keys),
    cancel: () => this.setSelecting(false),
  });
  private isDragging = false;
  private needsRedraw = false;
  private readonly stopListening: () => void;
  private stopWatchingDownloads: (() => void) | null = null;
  private isDownloading = false;

  constructor(private readonly host: QueueViewHost) {
    this.isLocked = loadVaultLocalStorage(host.app, LOCK_STORAGE_KEY) === true;
    this.stopListening = host.queue.subscribe(() => this.redraw());
    const time = host.queue.records?.time;
    this.statistics = time
      ? new PlayingTimeView({
          app: host.app,
          time,
          getFeeds: () => host.getSettings().feeds,
          goBack: () => this.showStatistics(false),
          turnOn: () => host.turnOnStatistics(),
        })
      : null;
  }

  destroy(): void {
    this.stopListening();
    this.stopWatchingDownloads?.();
    this.nowPlaying?.destroy();
    this.rootEl = null;
  }

  private isDownloaded(item: FeedItem): boolean {
    return Boolean(this.host.downloads?.findDownloadedEpisode(item));
  }

  private describeDownload(item: FeedItem): string {
    if (this.host.downloads?.getDownloadProgress(item)) return "Downloading";
    return this.isDownloaded(item) ? "Downloaded" : "";
  }

  /** Redraws when a download starts or ends, not for each part of it. */
  private onDownloadChange(item?: FeedItem): void {
    const isDownloading = Boolean(
      item && this.host.downloads?.getDownloadProgress(item),
    );
    if (isDownloading && this.isDownloading) return;
    this.isDownloading = isDownloading;
    this.redraw();
  }

  render(parent: HTMLElement): void {
    this.stopWatchingDownloads ??=
      this.host.downloads?.subscribe((item) => this.onDownloadChange(item)) ??
      null;
    const scrollTop = (this.listEl as HTMLElement | undefined)?.scrollTop ?? 0;
    this.isDragging = false;
    this.nowPlaying?.destroy();
    this.nowPlaying = null;
    this.rootEl = parent.createDiv("rss-dashboard-queue");
    if (this.isShowingStatistics && this.statistics) {
      this.statistics.render(this.rootEl);
      return;
    }
    this.renderHeader(this.rootEl);
    this.nowPlaying = new QueueNowPlaying(
      this.rootEl,
      this.host.queue.nowPlaying,
    );
    this.summaryEl = this.rootEl.createDiv("rss-dashboard-queue-summary");
    this.renderSearch(this.rootEl);
    this.noteEl = this.rootEl.createDiv("rss-dashboard-queue-note");
    const bar = this.rootEl.createDiv();
    this.listEl = this.rootEl.createDiv({
      cls: "rss-dashboard-queue-list",
      attr: { role: "list", "aria-label": "Queue" },
    });
    this.selection.renderBar(bar);
    this.rootEl.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !this.selection.isOn) return;
      event.preventDefault();
      event.stopPropagation();
      this.setSelecting(false);
    });
    this.redraw();
    this.listEl.scrollTop = scrollTop;
  }

  /** The next render shows the list, also after the Statistics page. */
  resetToList(): void {
    this.isShowingStatistics = false;
    this.selection.turn(false);
  }

  /** Returns from the Statistics page to the list; false when it is not open. */
  closeStatistics(): boolean {
    if (!this.isShowingStatistics) return false;
    this.showStatistics(false);
    return true;
  }

  /** Changes between the list and the Statistics page. */
  private showStatistics(isShown: boolean): void {
    const parent = this.rootEl?.parentElement;
    if (!parent) return;
    this.isShowingStatistics = isShown;
    this.rootEl?.remove();
    this.render(parent);
    this.rootEl
      ?.querySelector<HTMLElement>(
        isShown ? "button" : '[aria-label="Queue options"]',
      )
      ?.focus();
  }

  focusSearch(): void {
    this.rootEl?.querySelector("input")?.select();
  }

  private renderHeader(parent: HTMLElement): void {
    const header = parent.createDiv("rss-dashboard-queue-header");
    const { toggleSidebar } = this.host;
    if (toggleSidebar) {
      createIconButton({
        parent: header,
        cls: "clickable-icon",
        label: "Toggle sidebar",
        icon: "panel-left",
        onClick: () => toggleSidebar(),
      });
    }
    header.createEl("h2", { text: "Queue" });
    if (this.host.queue.canEdit()) {
      createIconButton({
        parent: header,
        cls: "clickable-icon",
        label: "Sort",
        icon: "arrow-up-down",
        hasPopup: "menu",
        onClick: (event) => this.openSortMenu(event),
      });
    }
    this.filterButton = createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Filter",
      icon: "filter",
      hasPopup: "menu",
      onClick: (event) => this.openFilterMenu(event),
    });
    if (!this.host.queue.canEdit()) return;
    this.selectButton = createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Select items",
      icon: "check-square",
      pressed: this.selection.isOn,
      onClick: () => this.setSelecting(!this.selection.isOn),
    });
    const lockButton = createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Lock the order",
      icon: this.isLocked ? "lock" : "lock-open",
      pressed: this.isLocked,
      onClick: () => {
        this.isLocked = !this.isLocked;
        saveVaultLocalStorage(this.host.app, LOCK_STORAGE_KEY, this.isLocked);
        lockButton.setAttribute("aria-pressed", String(this.isLocked));
        setIcon(lockButton, this.isLocked ? "lock" : "lock-open");
        this.redraw();
      },
    });
    createIconButton({
      parent: header,
      cls: "clickable-icon",
      label: "Queue options",
      icon: "more-vertical",
      hasPopup: "menu",
      onClick: (event) => this.openQueueMenu(event),
    });
  }

  private renderSearch(parent: HTMLElement): void {
    const input = parent.createEl("input", {
      cls: "rss-dashboard-queue-search",
      type: "search",
      placeholder: "Search titles and feeds",
      attr: { "aria-label": "Search the queue" },
    });
    input.value = this.filters.text;
    input.addEventListener("input", () => {
      this.filters.text = input.value;
      this.redraw();
    });
  }

  /** Draws the list again and keeps the scroll position and the focus. */
  private redraw(): void {
    if (!this.rootEl || this.isShowingStatistics) return;
    if (this.isDragging) {
      this.needsRedraw = true;
      return;
    }
    this.needsRedraw = false;
    const { queue } = this.host;
    const all = queue.items();
    const shown = filterQueue(all, this.filters, (item) =>
      this.isDownloaded(item),
    );
    const isFiltered = isQueueFiltered(this.filters);
    this.filterButton.toggleClass("is-active", hasMenuFilters(this.filters));
    this.renderSummary(all);

    this.noteEl.empty();
    this.noteEl.hidden = !isFiltered;
    if (isFiltered) {
      this.noteEl.createSpan({
        text: `Showing ${shown.length} of ${all.length}. Playback still follows the whole queue.`,
      });
      this.noteEl
        .createEl("button", { text: "Clear", attr: { type: "button" } })
        .addEventListener("click", () => this.clearFilters());
    }

    const scrollTop = this.listEl.scrollTop;
    const focused = this.focusedControl();
    this.listEl.empty();
    this.listEl.toggleClass("is-selecting", this.selection.isOn);
    const canMove =
      queue.canEdit() && !this.isLocked && !isFiltered && !this.selection.isOn;
    const inPlayers = queue.keysInPlayers();
    for (const entry of shown) {
      this.renderRow(entry, canMove, inPlayers.has(entry.key));
    }
    if (shown.length === 0) {
      this.listEl.createDiv({
        cls: "rss-dashboard-queue-empty",
        text:
          all.length > 0
            ? "Nothing in the queue matches."
            : 'The queue is empty. Open the menu of a podcast or video and choose "Add to queue".',
      });
    }
    this.selection.keepOnly(new Set(shown.map(({ key }) => key)));
    this.showSelected();
    this.listEl.scrollTop = scrollTop;
    if (focused) this.focusControl(...focused);
  }

  private rowEls(): HTMLElement[] {
    return Array.from(
      this.listEl.querySelectorAll<HTMLElement>("[data-queue-key]"),
    );
  }

  /** Puts a checkbox on every row, or takes them away again (#2324). */
  private setSelecting(isOn: boolean): void {
    this.selection.turn(isOn);
    this.selectButton?.setAttribute("aria-pressed", String(isOn));
    this.redraw();
    this.selectButton?.focus({ preventScroll: true });
  }

  private showSelected(): void {
    for (const row of this.rowEls()) {
      const isSelected = this.selection.has(row.dataset.queueKey ?? "");
      row.toggleClass("is-selected", isSelected);
      const checkbox = row.querySelector("input");
      if (checkbox) checkbox.checked = isSelected;
    }
  }

  private removeSelected(keys: ReadonlySet<string>): void {
    const items = this.host.queue
      .items()
      .filter(({ key }) => keys.has(key))
      .map(({ item }) => item);
    this.setSelecting(false);
    showQueueUndo(
      `Removed ${items.length} item${items.length === 1 ? "" : "s"} from the queue`,
      this.host.queue.remove(items),
    );
  }

  private renderSummary(all: readonly QueuedMedia[]): void {
    const { queue } = this.host;
    this.summaryEl.setText(this.describeQueue(all));
    const count = queue.unavailableCount();
    if (count === 0) return;
    this.summaryEl.appendText(` · ${count} unavailable`);
    if (!queue.canEdit()) return;
    const items = `${count} unavailable item${count === 1 ? "" : "s"}`;
    const button = this.summaryEl.createEl("button", {
      text: "Remove",
      attr: { type: "button", "aria-label": `Remove ${items}` },
    });
    button.addEventListener("click", () => {
      const change = queue.removeUnavailable();
      showQueueUndo(`Removed ${items} from the queue`, change);
      // The button is gone now.
      this.filterButton.focus({ preventScroll: true });
    });
  }

  private describeQueue(all: readonly QueuedMedia[]): string {
    const parts = [`${all.length} item${all.length === 1 ? "" : "s"}`];
    const { seconds, unknown } = queueLength(all);
    if (seconds > 0) parts.push(`${formatLength(seconds)} left`);
    if (unknown > 0) parts.push(`${unknown} of unknown length`);
    const missing = this.host.queue.missingCount();
    if (missing > 0) parts.push(`${missing} not on this device yet`);
    return parts.join(" · ");
  }

  private clearFilters(): void {
    this.filters = { ...NO_QUEUE_FILTERS };
    const input = this.rootEl?.querySelector("input");
    if (input) input.value = "";
    this.redraw();
    input?.focus();
  }

  /** The row and the control in it that has the focus. */
  private focusedControl(): [string, string, number] | null {
    const active = this.listEl.doc.activeElement;
    const row = active?.closest<HTMLElement>("[data-queue-key]");
    const button = active?.closest<HTMLElement>("button");
    if (!row || !this.listEl.contains(row)) return null;
    return [
      row.dataset.queueKey ?? "",
      (button && getIconButtonAction(button)) ?? "",
      Array.from(this.listEl.children).indexOf(row),
    ];
  }

  /** Focuses the same control, or the row now in place of a removed one. */
  private focusControl(key: string, action: string, index: number): void {
    const rows = this.rowEls();
    const row =
      rows.find(({ dataset }) => dataset.queueKey === key) ??
      rows[Math.min(index, rows.length - 1)];
    const control =
      Array.from(row?.querySelectorAll<HTMLElement>("button") ?? []).find(
        (button) => getIconButtonAction(button) === action,
      ) ??
      row?.querySelector<HTMLElement>(
        "button.rss-dashboard-queue-row-main, input",
      ) ??
      this.rootEl?.querySelector<HTMLElement>("input");
    control?.focus({ preventScroll: true });
  }

  private renderRow(
    entry: QueuedMedia,
    canMove: boolean,
    isInPlayer: boolean,
  ): void {
    const { item, feed, key } = entry;
    const { queue, isMobile } = this.host;
    const row = this.listEl.createDiv({
      cls: "rss-dashboard-queue-row",
      attr: { role: "listitem", "data-queue-key": key },
    });
    row.toggleClass("is-current", isInPlayer);
    const content = row.createDiv("rss-dashboard-queue-row-content");
    const isSelecting = this.selection.isOn;
    if (isSelecting) this.addCheckbox(content, entry);
    if (canMove) this.addHandle(row, content, entry);
    renderFeedIcon(content, item.feedUrl, item.mediaType, {
      feeds: this.host.getSettings().feeds,
      display: this.host.getSettings().display,
    });

    // While selecting, the checkbox is the control and the row its target.
    const main = content.createEl(isSelecting ? "div" : "button", {
      cls: "rss-dashboard-queue-row-main",
    });
    main.createSpan({ cls: "rss-dashboard-queue-title", text: item.title });
    main.createSpan({
      cls: "rss-dashboard-queue-meta",
      text: [
        isInPlayer ? "In the player" : "",
        describeLength(item),
        this.describeDownload(item),
        // Last, because a narrow row cuts the end off.
        feed.title,
      ]
        .filter(Boolean)
        .join(" · "),
    });
    this.addProgress(main, item);
    if (isSelecting) return;
    main.setAttribute("type", "button");
    main.addEventListener("click", () => this.host.play(item));

    if (queue.canEdit() && !isMobile) {
      createIconButton({
        parent: content,
        cls: "clickable-icon",
        label: `Remove ${item.title}`,
        icon: "x",
        action: "remove",
        onClick: () => this.remove(item),
      });
    }
    createIconButton({
      parent: content,
      cls: "clickable-icon",
      label: `More actions for ${item.title}`,
      icon: "more-vertical",
      action: "menu",
      hasPopup: "menu",
      onClick: (event) => this.openRowMenu(event, entry),
    });
    this.attachRowGestures(row, content, entry);
  }

  private addCheckbox(content: HTMLElement, { item, key }: QueuedMedia): void {
    content.createEl("input", {
      type: "checkbox",
      attr: { "aria-label": `Select ${item.title}` },
    });
    content.addEventListener("click", (event) =>
      this.selection.toggle(key, event.shiftKey),
    );
  }

  private attachRowGestures(
    row: HTMLElement,
    content: HTMLElement,
    entry: QueuedMedia,
  ): void {
    const isMenuOpen = attachLongPress(row, (event) =>
      this.openRowMenu(event, entry),
    );
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.openRowMenu(event, entry);
    });
    if (!this.host.isMobile || !this.host.queue.canEdit()) return;
    attachRowSwipe(row, {
      slidingEl: content,
      isBlocked: () => isMenuOpen() || this.isDragging,
      isPanelSwipeStart: (x) =>
        areSwipePanelsEnabled(this.host.getSettings()) &&
        isInPanelEdge(x, row.closest(".workspace-leaf-content") ?? row),
      left: "remove",
      describe: () => ({ icon: "trash-2", label: "Remove", undoes: false }),
      onAction: () => this.remove(entry.item),
    });
  }

  private addProgress(parent: HTMLElement, item: FeedItem): void {
    const length = mediaLengthSeconds(item);
    const position = item.playbackProgress?.position ?? 0;
    if (!length || position <= 0) return;
    const bar = parent.createSpan("rss-dashboard-queue-progress");
    setCssProps(bar.createSpan(), {
      width: `${Math.min(100, (position / length) * 100)}%`,
    });
  }

  private addHandle(
    row: HTMLElement,
    content: HTMLElement,
    { item, key }: QueuedMedia,
  ): void {
    const handle = createIconButton({
      parent: content,
      cls: "rss-dashboard-queue-handle clickable-icon",
      label: `Move ${item.title}. Use the up and down arrow keys.`,
      icon: "grip-vertical",
      action: "move",
    });
    attachQueueRowDrag(row, {
      handleEl: handle,
      listEl: this.listEl,
      scrollEl: this.listEl,
      onStart: () => {
        this.isDragging = true;
      },
      onEnd: (moved) => {
        this.isDragging = false;
        if (moved) this.storeShownOrder();
        else if (this.needsRedraw) this.redraw();
      },
    });
    handle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      event.stopPropagation();
      this.moveBy(key, event.key === "ArrowUp" ? -1 : 1);
    });
  }

  private storeShownOrder(): void {
    const entries = new Map(
      this.host.queue.items().map(({ key, item }) => [key, item]),
    );
    const order = this.rowEls().flatMap(
      ({ dataset }) => entries.get(dataset.queueKey ?? "") ?? [],
    );
    showQueueUndo("Order changed", this.host.queue.reorder(order));
  }

  private moveBy(key: string, step: 1 | -1): void {
    const entries = this.host.queue.items();
    const from = entries.findIndex((entry) => entry.key === key);
    const [moved] = entries.slice(from, from + 1);
    if (from < 0 || !moved || !entries[from + step]) return;
    entries.splice(from, 1);
    entries.splice(from + step, 0, moved);
    showQueueUndo(
      `Moved to place ${from + step + 1} of ${entries.length}`,
      this.host.queue.reorder(entries.map(({ item }) => item)),
    );
    this.listEl.doc.activeElement?.scrollIntoView({ block: "nearest" });
  }

  private remove(item: FeedItem): void {
    showQueueUndo("Removed from the queue", this.host.queue.remove([item]));
  }

  private openRowMenu(event: MouseEvent, { item }: QueuedMedia): void {
    const { queue, downloads } = this.host;
    const menu = new Menu();
    menu.addItem((entry) =>
      entry
        .setTitle("Play now")
        .setIcon("play")
        .onClick(() => this.host.play(item)),
    );
    // A read-only vault takes no changes to the queue and no downloads.
    if (queue.canEdit()) {
      addQueueMenuItems(menu, queue, item);
      if (downloads) addPodcastAudioMenuItem(menu, downloads, item);
    }
    showMenu(menu, event);
  }

  private openSortMenu(event: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((entry) =>
      entry.setTitle("Reorders the queue once").setIsLabel(true),
    );
    for (const { label, compare } of QUEUE_SORTS) {
      menu.addItem((entry) =>
        entry.setTitle(label).onClick(() => {
          const sorted = this.host.queue.items().sort(compare);
          showQueueUndo(
            `Sorted: ${label.toLowerCase()}`,
            this.host.queue.reorder(sorted.map(({ item }) => item)),
          );
        }),
      );
    }
    showMenu(menu, event);
  }

  private openFilterMenu(event: MouseEvent): void {
    const menu = new Menu();
    const entries = this.host.queue.items();
    const add = (title: string, change: Partial<QueueFilters>): void => {
      const isOn = Object.entries(change).every(
        ([key, value]) => this.filters[key as keyof QueueFilters] === value,
      );
      // Choosing an active filter again takes it off.
      const off = Object.fromEntries(
        Object.keys(change).map((key) => [
          key,
          NO_QUEUE_FILTERS[key as keyof QueueFilters],
        ]),
      );
      menu.addItem((entry) =>
        entry
          .setTitle(title)
          .setChecked(isOn)
          .onClick(() => {
            this.filters = { ...this.filters, ...(isOn ? off : change) };
            this.redraw();
          }),
      );
    };
    const addLabel = (title: string): void => {
      menu.addItem((entry) => entry.setTitle(title).setIsLabel(true));
    };

    addLabel("Type");
    add("Podcasts and videos", { kind: "all" });
    add("Podcasts", { kind: "podcast" });
    add("Videos", { kind: "video" });
    menu.addSeparator();
    addLabel("Progress");
    add("Started", { progress: "started" });
    add("Not started", { progress: "unstarted" });
    add("Downloaded", { downloaded: true });

    const byName = (left: string, right: string) => left.localeCompare(right);
    const tags = new Set(
      entries.flatMap(({ item }) => (item.tags ?? []).map(({ name }) => name)),
    );
    if (this.filters.tag) tags.add(this.filters.tag);
    if (tags.size > 0) {
      menu.addSeparator();
      addLabel("Tag");
      for (const tag of [...tags].sort(byName)) add(tag, { tag });
    }
    const feeds = new Map(
      entries.map(({ feed }) => [feed.feedId ?? "", feed.title]),
    );
    if (feeds.size > 0) {
      menu.addSeparator();
      addLabel("Feed");
      for (const [feedId, title] of [...feeds].sort((left, right) =>
        byName(left[1], right[1]),
      )) {
        add(title, { feedId });
      }
    }
    showMenu(menu, event);
  }

  private openHistoryNote(): void {
    const note = this.host.queue.records?.historyNote();
    if (note) void this.host.app.workspace.getLeaf("tab").openFile(note);
    else {
      new Notice("No history this month yet. Finish a podcast or video first.");
    }
  }

  private openQueueMenu(event: MouseEvent): void {
    const menu = new Menu();
    const { app, queue, downloads } = this.host;
    if (this.statistics) {
      menu.addItem((entry) =>
        entry
          .setTitle("Statistics")
          .setIcon("bar-chart-2")
          .onClick(() => this.showStatistics(true)),
      );
    }
    if (this.host.getSettings().media.writeHistoryNote) {
      menu.addItem((entry) =>
        entry
          .setTitle("History note")
          .setIcon("history")
          .onClick(() => this.openHistoryNote()),
      );
    }
    const entries = queue.items();
    menu.addItem((entry) =>
      entry
        .setTitle("Export as a note")
        .setIcon("file-text")
        .setDisabled(entries.length === 0)
        .onClick(() => void exportQueueNote(app, entries)),
    );
    menu.addItem((entry) =>
      entry
        .setTitle("Export podcasts as M3U")
        .setIcon("file-audio")
        .setDisabled(playableEpisodes(entries).length === 0)
        .onClick(() => void exportQueuePlaylist(app, entries)),
    );
    if (downloads && queue.canEdit()) {
      const items = entries.map(({ item }) => item);
      addDownloadAllMenuItem(menu, downloads, items);
    }
    const { openIn } = this.host;
    if (openIn) {
      menu.addSeparator();
      addQueuePlaceItems(menu, openIn);
    }
    menu.addSeparator();
    menu.addItem((entry) =>
      entry
        .setTitle("Queue settings")
        .setIcon("settings")
        .onClick(() => this.host.openSettings()),
    );
    menu.addItem((entry) =>
      entry
        .setTitle("Clear queue")
        .setIcon("trash-2")
        .onClick(() => showQueueUndo("Queue cleared", this.host.queue.clear())),
    );
    showMenu(menu, event);
  }
}

/** Opens at the pointer, or below the button for the keyboard. */
function showMenu(menu: Menu, event: MouseEvent): void {
  const target = event.currentTarget as HTMLElement | null;
  if (event.type === "click" && target) {
    const { left, bottom } = target.getBoundingClientRect();
    menu.showAtPosition({ x: left, y: bottom }, target.ownerDocument);
    return;
  }
  menu.showAtMouseEvent(event);
}

/** The menu of an item in a player while no dashboard is open. */
export function showQueueItemMenu(
  event: MouseEvent,
  queue: PlaybackQueueService,
  item: FeedItem,
  open: () => void,
  openQueue: () => void,
  downloads?: PodcastDownloadService,
): void {
  const menu = new Menu();
  menu.addItem((entry) =>
    entry.setTitle("Open article").setIcon("book-open").onClick(open),
  );
  if (queue.canEdit() && queuedMediaKind(item)) {
    addQueueMenuItems(menu, queue, item, openQueue);
  }
  if (downloads) addPodcastAudioMenuItem(menu, downloads, item);
  menu.showAtMouseEvent(event);
}

/**
 * The queue's actions for one item, in its row menu and in article menus.
 * Article menus pass `openQueue`, because the queue is not on screen there.
 */
export function addQueueMenuItems(
  menu: Menu,
  queue: PlaybackQueueService,
  item: FeedItem,
  openQueue?: () => void,
): void {
  const add = (title: string, icon: string, run: () => void): void => {
    menu.addItem((entry) => entry.setTitle(title).setIcon(icon).onClick(run));
  };
  add("Play next", "list-start", () =>
    showQueueUndo("Plays next", queue.add(item, "next"), openQueue),
  );
  if (!queue.isQueued(item)) {
    add("Add to queue", "list-end", () =>
      showQueueUndo("Added to the queue", queue.add(item, "end"), openQueue),
    );
    if (queue.hasFinished(item)) {
      add("Mark as not finished", "rotate-ccw", () => {
        void queue.markNotFinished(item);
        new Notice("Marked as not finished");
      });
    }
    return;
  }
  add("Move to the end", "list-end", () =>
    showQueueUndo("Moved to the end", queue.add(item, "end"), openQueue),
  );
  add("Mark as finished", "check-circle", () =>
    showQueueUndo("Finished and removed from the queue", queue.finish(item)),
  );
  add("Remove from queue", "x", () =>
    showQueueUndo("Removed from the queue", queue.remove([item])),
  );
}
