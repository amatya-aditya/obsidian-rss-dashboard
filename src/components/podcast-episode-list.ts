import { Menu, setIcon, setTooltip } from "obsidian";
import type { FeedItem } from "../types/types";
import type { PodcastDownloadProgress } from "../services/podcast-download-transfer";
import { resolveDisplayDate } from "../services/feed-parser/feed-retention";
import { createIconButton } from "../utils/icon-button";
import {
  describeLength,
  isPlayedToEnd,
  isStarted,
} from "../utils/media-length";
import {
  applyTagAppearance,
  DEFAULT_TAG_APPEARANCE_SETTINGS,
  type TagAppearanceSettings,
} from "../utils/tag-colors";
import {
  attachLocalDownloadCaveat,
  describePodcastAudioAction,
  describePodcastAudioTransfer,
} from "./podcast-audio-state";

const EPISODE_BATCH_SIZE = 20;

export interface PodcastEpisodeListOptions {
  episodes: FeedItem[];
  activeEpisodeGuid?: string;
  theme: string;
  sortOrder: "recent" | "oldest";
  useFirstSeenDateFallback?: boolean;
  isAutoplayEnabled?: boolean;
  hidesPlayed?: boolean;
  visibleCount?: number;
  progressData?: ReadonlyMap<string, { position: number; duration: number }>;
  tagAppearanceSettings?: TagAppearanceSettings;
  getAudioDownloadState?: (
    episode: FeedItem,
  ) => "not-downloaded" | "available" | "deletion-pending";
  getAudioDownloadProgress?: (
    episode: FeedItem,
  ) => PodcastDownloadProgress | null;
  onCancelDownloadRequested?: (episode: FeedItem) => void;
  onUndoDeleteRequested?: (episode: FeedItem) => void;
  onEpisodeSelected: (episode: FeedItem) => void;
  /** Adds "Add all" beside the title (#2316). It takes every episode. */
  onHeaderRendered?: (
    headerEl: HTMLElement,
    episodes: readonly FeedItem[],
  ) => void;
  /** Adds the queue button and the article menu to a row (#2295). */
  onRowRendered?: (rowEl: HTMLElement, episode: FeedItem) => void;
  onSortRequested: (order: "recent" | "oldest") => void;
  onAutoplayChanged?: (enabled: boolean) => void;
  onHidesPlayedChanged?: (hidesPlayed: boolean) => void;
  onVisibleCountChanged?: (count: number) => void;
}

/** Such as "Dec 17", with the year when it is not this one. */
function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year:
      date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

/** Renders a bounded, read-only episode list for one podcast feed. */
export class PodcastEpisodeList {
  private visibleCount: number;
  private hidesPlayed: boolean;
  private isAutoplayEnabled: boolean;
  /** Tags on every episode, such as "Podcast". On each row they say nothing. */
  private readonly sharedTags: ReadonlySet<string>;
  private section: HTMLElement | null = null;
  private readonly rowContainers = new Map<string, HTMLElement>();

  constructor(
    private readonly container: HTMLElement,
    private readonly options: PodcastEpisodeListOptions,
  ) {
    this.visibleCount = Math.min(
      options.visibleCount ?? EPISODE_BATCH_SIZE,
      options.episodes.length,
    );
    this.hidesPlayed = options.hidesPlayed ?? false;
    this.isAutoplayEnabled = options.isAutoplayEnabled ?? false;
    const [first, ...others] = options.episodes;
    this.sharedTags = new Set(
      (first?.tags ?? [])
        .map(({ name }) => name)
        .filter((name) =>
          others.every(({ tags }) => tags?.some((tag) => tag.name === name)),
        ),
    );
  }

  render(): void {
    this.rowContainers.clear();
    const { episodes } = this.options;
    if (episodes.length <= 1) {
      this.container.createDiv({
        cls: "episode-list-empty",
        text: "No other episodes available in this feed",
      });
      return;
    }

    const section = this.container.createDiv({
      cls: "podcast-episode-list-section",
    });
    this.section = section;
    section.setAttribute("data-podcast-theme", this.options.theme);
    const shown = this.shownEpisodes();
    this.renderHeader(section, shown);

    const list = section.createDiv({ cls: "episode-list" });
    shown
      .slice(0, this.visibleCount)
      .forEach((episode) => this.renderRow(list, episode));

    if (this.visibleCount < shown.length) {
      const button = section.createEl("button", {
        cls: "episode-list-load-more",
        text: `Load ${Math.min(EPISODE_BATCH_SIZE, shown.length - this.visibleCount)} more episodes`,
      });
      button.onclick = () =>
        this.setVisibleCount(this.visibleCount + EPISODE_BATCH_SIZE);
    }
  }

  /** Every episode, or without the played ones. The current one always stays. */
  private shownEpisodes(): FeedItem[] {
    const { episodes, activeEpisodeGuid } = this.options;
    if (!this.hidesPlayed) return episodes;
    return episodes.filter(
      (episode) =>
        episode.guid === activeEpisodeGuid ||
        !isPlayedToEnd(this.withProgress(episode)),
    );
  }

  /** The episode with the position that the player holds for it. */
  private withProgress(episode: FeedItem): FeedItem {
    const progress = this.options.progressData?.get(episode.guid);
    return {
      ...episode,
      playbackProgress: progress && { ...progress, lastUpdated: 0 },
    };
  }

  private renderHeader(section: HTMLElement, shown: FeedItem[]): void {
    const { episodes } = this.options;
    const header = section.createDiv({ cls: "episode-list-header" });
    const title = header.createDiv({
      cls: "episode-list-title",
      text: "More episodes ",
    });
    title.createSpan({
      cls: "episode-list-count",
      text: String(shown.length),
    });
    const rangeStatus = header.createDiv({
      cls: "episode-list-range rss-dashboard-visually-hidden",
      attr: { role: "status" },
    });
    // A live region reads out only what changes after it is on the page.
    const updateRangeStatus = () => {
      if (!rangeStatus.isConnected) return;
      const visible = Math.min(this.visibleCount, shown.length);
      rangeStatus.setText(`Showing ${visible} of ${shown.length}`);
    };
    const ownerWindow = rangeStatus.ownerDocument.defaultView;
    if (ownerWindow) ownerWindow.setTimeout(updateRangeStatus, 0);
    else updateRangeStatus();

    this.options.onHeaderRendered?.(header, episodes);
    createIconButton({
      parent: header,
      cls: "episode-list-menu clickable-icon",
      label: "Episode list menu",
      icon: "menu",
      hasPopup: "menu",
      onClick: (event) => this.showListMenu(event),
    });
  }

  private showListMenu(event: MouseEvent): void {
    const { sortOrder, activeEpisodeGuid } = this.options;
    const menu = new Menu();
    const add = (
      title: string,
      icon: string,
      checked: boolean | null,
      run: () => void,
    ): void => {
      menu.addItem((entry) => {
        entry.setTitle(title).setIcon(icon).onClick(run);
        if (checked !== null) entry.setChecked(checked);
      });
    };
    add("Newest first", "arrow-down-wide-narrow", sortOrder === "recent", () =>
      this.options.onSortRequested("recent"),
    );
    add("Oldest first", "arrow-up-narrow-wide", sortOrder === "oldest", () =>
      this.options.onSortRequested("oldest"),
    );
    menu.addSeparator();
    add("Hide played", "eye-off", this.hidesPlayed, () => {
      this.hidesPlayed = !this.hidesPlayed;
      this.options.onHidesPlayedChanged?.(this.hidesPlayed);
      this.setVisibleCount(EPISODE_BATCH_SIZE);
    });
    add("Autoplay next episode", "list-video", this.isAutoplayEnabled, () => {
      this.isAutoplayEnabled = !this.isAutoplayEnabled;
      this.options.onAutoplayChanged?.(this.isAutoplayEnabled);
    });
    if (this.options.episodes.some(({ guid }) => guid === activeEpisodeGuid)) {
      menu.addSeparator();
      add("Go to current episode", "locate", null, () =>
        this.showCurrentEpisode(),
      );
    }
    const button = event.currentTarget as HTMLElement;
    const { left, bottom } = button.getBoundingClientRect();
    menu.showAtPosition({ x: left, y: bottom }, button.ownerDocument);
  }

  private showCurrentEpisode(): void {
    const { activeEpisodeGuid } = this.options;
    if (!activeEpisodeGuid) return;
    const index = this.shownEpisodes().findIndex(
      ({ guid }) => guid === activeEpisodeGuid,
    );
    if (index >= this.visibleCount) this.setVisibleCount(index + 1);
    const container = this.rowContainers.get(activeEpisodeGuid);
    container?.scrollIntoView({ block: "center" });
    container
      ?.querySelector<HTMLElement>(".episode-list-row")
      ?.focus({ preventScroll: true });
  }

  private renderRow(list: HTMLElement, episode: FeedItem): void {
    const isActive = episode.guid === this.options.activeEpisodeGuid;
    const rowContainer = list.createDiv({ cls: "episode-list-row-container" });
    this.rowContainers.set(episode.guid, rowContainer);
    rowContainer.classList.toggle("active", isActive);
    rowContainer.setAttribute("data-episode-guid", episode.guid);
    const row = rowContainer.createEl("button", {
      cls: "episode-list-row",
      attr: { type: "button", "data-episode-guid": episode.guid },
    });
    row.classList.toggle("active", isActive);
    if (isActive) row.setAttribute("aria-current", "true");
    row.onclick = () => this.options.onEpisodeSelected(episode);

    const measured = this.withProgress(episode);
    const isPlayed = isPlayedToEnd(measured);
    rowContainer.classList.toggle("is-played", isPlayed);

    const placeholder = row.createDiv({
      cls: "episode-list-cover-placeholder",
      text: "🎧",
    });
    const cover =
      episode.coverImage || episode.image || episode.itunes?.image?.href || "";
    if (cover && activeDocument.defaultView) {
      const image = new activeDocument.defaultView.Image();
      image.classList.add("episode-list-cover");
      image.alt = "";
      image.onload = () => placeholder.replaceWith(image);
      image.src = cover;
    }

    const info = row.createDiv({ cls: "episode-list-row-info" });
    // Keep the full title as the accessible name and hover tooltip while CSS
    // clamps its visual lines to the available row width.
    const title = info.createDiv({
      cls: "episode-list-row-title",
      text: episode.title,
    });
    if (episode.title) setTooltip(title, episode.title);
    const meta = info.createDiv({ cls: "episode-list-row-meta" });
    if (isActive) {
      meta.createSpan({ cls: "episode-list-row-current", text: "Playing" });
    }
    if (isPlayed) {
      meta.createSpan({ cls: "episode-list-row-played", text: "Played" });
    }
    const displayDate = resolveDisplayDate(
      episode,
      this.options.useFirstSeenDateFallback,
    );
    if (displayDate) {
      meta.createSpan({
        cls: "episode-list-row-date",
        text: formatDate(displayDate),
      });
    }
    const length =
      describeLength(measured) || episode.duration || episode.itunes?.duration;
    if (length) {
      meta.createSpan({ cls: "episode-list-row-duration", text: length });
    }
    this.renderTags(
      meta,
      episode.tags?.filter(({ name }) => !this.sharedTags.has(name)),
    );
    if (isStarted(measured)) this.renderProgress(info, measured);
    this.options.onRowRendered?.(rowContainer, episode);
    this.renderAudioDownloadState(row, rowContainer, episode);
  }

  private renderProgress(info: HTMLElement, episode: FeedItem): void {
    const { position = 0, duration = 0 } = episode.playbackProgress ?? {};
    if (duration <= 0) return;
    info
      .createDiv({ cls: "episode-list-row-progress" })
      .style.setProperty(
        "--progress-width",
        `${Math.min(100, (position / duration) * 100)}%`,
      );
  }

  refreshAudioDownloadState(episode: FeedItem): void {
    const rowContainer = this.rowContainers.get(episode.guid);
    const row = rowContainer?.querySelector<HTMLElement>(".episode-list-row");
    if (!rowContainer || !row) return;
    this.renderAudioDownloadState(row, rowContainer, episode);
  }

  private renderAudioDownloadState(
    row: HTMLElement,
    rowContainer: HTMLElement,
    episode: FeedItem,
  ): void {
    const progress = this.options.getAudioDownloadProgress?.(episode);
    const progressGroup = rowContainer.querySelector<HTMLElement>(
      ".episode-list-audio-transfer",
    );
    const actionButton = rowContainer.querySelector<HTMLButtonElement>(
      ":scope > .episode-list-audio-action",
    );
    if (progress) {
      const transfer =
        progressGroup ?? this.createDownloadProgress(rowContainer, episode);
      this.updateDownloadProgress(transfer, episode, progress);
      if (actionButton === row.ownerDocument.activeElement) {
        transfer.querySelector<HTMLButtonElement>("button")?.focus();
      }
      actionButton?.remove();
      return;
    }

    const restoreFocus = progressGroup?.contains(
      row.ownerDocument.activeElement,
    );
    progressGroup?.remove();
    actionButton?.remove();
    const state =
      this.options.getAudioDownloadState?.(episode) ?? "not-downloaded";

    if (state !== "not-downloaded") {
      attachLocalDownloadCaveat(row);
    }
    this.renderDownloadedMark(row, state === "available");

    // Download and Delete are in the row's menu. A pending deletion keeps its
    // way back in sight, because it ends when Obsidian closes.
    const undo = this.options.onUndoDeleteRequested;
    if (state !== "deletion-pending" || !undo) {
      if (restoreFocus) row.focus();
      return;
    }
    const { label, icon } = describePodcastAudioAction(state);
    const button = this.renderAudioAction(rowContainer, episode, {
      label,
      icon,
      callback: undo,
    });
    if (restoreFocus) button.focus();
  }

  private renderDownloadedMark(row: HTMLElement, isDownloaded: boolean): void {
    const meta = row.querySelector<HTMLElement>(".episode-list-row-meta");
    const mark = meta?.querySelector<HTMLElement>(
      ".episode-list-row-downloaded",
    );
    if (!isDownloaded) {
      mark?.remove();
      return;
    }
    if (!meta || mark) return;
    const icon = meta.createSpan({
      cls: "episode-list-row-downloaded",
      attr: { role: "img", "aria-label": "Downloaded" },
    });
    setIcon(icon, "download");
    meta.prepend(icon);
  }

  private createDownloadProgress(
    rowContainer: HTMLElement,
    episode: FeedItem,
  ): HTMLElement {
    const group = rowContainer.createDiv({
      cls: "episode-list-audio-transfer",
    });
    group.createDiv({
      cls: "episode-list-audio-progress",
      attr: { role: "status" },
    });
    if (this.options.onCancelDownloadRequested) {
      this.renderAudioAction(group, episode, {
        label: "Cancel",
        icon: "x",
        callback: this.options.onCancelDownloadRequested,
      });
    }
    return group;
  }

  private updateDownloadProgress(
    group: HTMLElement,
    episode: FeedItem,
    progress: PodcastDownloadProgress,
  ): void {
    const { label, disabled } = describePodcastAudioTransfer(progress);
    const status = group.querySelector<HTMLElement>(
      ".episode-list-audio-progress",
    );
    if (status && status.textContent !== label) {
      status.setText(label);
      status.setAttribute("aria-label", `${label} for ${episode.title}`);
    }
    group
      .querySelector("button")
      ?.setAttribute("aria-disabled", String(disabled));
  }

  private renderAudioAction(
    rowContainer: HTMLElement,
    episode: FeedItem,
    action: {
      label: string;
      icon: string;
      callback: (episode: FeedItem) => void;
    },
  ): HTMLButtonElement {
    const button = rowContainer.createEl("button", {
      cls: "episode-list-audio-action",
      attr: {
        type: "button",
        "aria-label": `${action.label} audio for ${episode.title}`,
      },
    });
    setIcon(button, action.icon);
    button.createSpan({ text: action.label });
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (button.getAttribute("aria-disabled") !== "true") {
        action.callback(episode);
      }
    });
    return button;
  }

  private renderTags(
    meta: HTMLElement,
    tags: Array<{ name: string; color?: string }> | undefined,
  ): void {
    if (!tags || tags.length === 0) return;
    const tagsWrap = meta.createDiv({ cls: "episode-list-row-tags" });
    tags.slice(0, 3).forEach((tag) => {
      const tagEl = tagsWrap.createSpan({
        cls: "episode-list-row-tag",
        text: tag.name,
      });
      applyTagAppearance(
        tagEl,
        tag,
        this.options.tagAppearanceSettings ?? DEFAULT_TAG_APPEARANCE_SETTINGS,
      );
    });
    if (tags.length > 3) {
      const remainingTags = tags
        .slice(3)
        .map((tag) => tag.name)
        .join("\n");
      tagsWrap.createSpan({
        cls: "episode-list-row-tag episode-list-row-tag-more",
        text: `+${tags.length - 3}`,
        attr: { "aria-label": remainingTags },
      });
    }
  }

  private setVisibleCount(count: number): void {
    this.visibleCount = Math.min(
      Math.ceil(count / EPISODE_BATCH_SIZE) * EPISODE_BATCH_SIZE,
      this.options.episodes.length,
    );
    this.options.onVisibleCountChanged?.(this.visibleCount);
    this.section?.remove();
    this.section = null;
    this.render();
  }
}
