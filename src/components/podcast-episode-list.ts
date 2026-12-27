import { setIcon, setTooltip } from "obsidian";
import type { FeedItem } from "../types/types";
import type { PodcastDownloadProgress } from "../services/podcast-download-transfer";
import { resolveDisplayDate } from "../services/feed-parser/feed-retention";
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
  visibleCount?: number;
  progressData?: ReadonlyMap<string, { position: number; duration: number }>;
  tagAppearanceSettings?: TagAppearanceSettings;
  getAudioDownloadState?: (
    episode: FeedItem,
  ) => "not-downloaded" | "available" | "deletion-pending";
  getAudioDownloadProgress?: (
    episode: FeedItem,
  ) => PodcastDownloadProgress | null;
  onDownloadRequested?: (episode: FeedItem) => void;
  onCancelDownloadRequested?: (episode: FeedItem) => void;
  onDeleteRequested?: (episode: FeedItem) => void;
  onUndoDeleteRequested?: (episode: FeedItem) => void;
  onEpisodeSelected: (episode: FeedItem) => void;
  /** Adds the queue button and the article menu to a row (#2295). */
  onRowRendered?: (rowEl: HTMLElement, episode: FeedItem) => void;
  onSortRequested: (order: "recent" | "oldest") => void;
  onAutoplayChanged?: (enabled: boolean) => void;
  onVisibleCountChanged?: (count: number) => void;
}

/** Renders a bounded, read-only episode list for one podcast feed. */
export class PodcastEpisodeList {
  private visibleCount: number;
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
  }

  render(): void {
    this.rowContainers.clear();
    if (this.options.episodes.length <= 1) {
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
    const header = section.createDiv({ cls: "episode-list-header" });
    header.createDiv({
      cls: "episode-list-title",
      text: `More episodes from ${this.options.episodes[0]?.feedTitle || "this feed"}`,
    });
    const autoplayRow = section.createDiv({ cls: "episode-list-autoplay-row" });
    const autoplayLabel = autoplayRow.createEl("label", {
      cls: "podcast-autoplay-container",
      attr: {
        "aria-label":
          "Continues in the current feed and selected episode order",
      },
    });
    const autoplayCheckbox = autoplayLabel.createEl("input", {
      type: "checkbox",
      cls: "podcast-autoplay-checkbox",
    });
    autoplayCheckbox.checked = this.options.isAutoplayEnabled ?? false;
    autoplayCheckbox.onchange = () =>
      this.options.onAutoplayChanged?.(autoplayCheckbox.checked);
    autoplayLabel.createSpan({ text: "Autoplay next episode" });

    const statusRow = section.createDiv({ cls: "episode-list-status-row" });
    const rangeStatus = statusRow.createDiv({
      cls: "episode-list-range",
      attr: { role: "status" },
    });
    const updateRangeStatus = () => {
      if (!rangeStatus.isConnected) return;
      rangeStatus.setText(
        `Showing ${this.visibleCount} of ${this.options.episodes.length}`,
      );
    };
    const ownerWindow = rangeStatus.ownerDocument.defaultView;
    if (ownerWindow) ownerWindow.setTimeout(updateRangeStatus, 0);
    else updateRangeStatus();
    this.renderControls(statusRow);

    const list = section.createDiv({ cls: "episode-list" });
    this.options.episodes
      .slice(0, this.visibleCount)
      .forEach((episode) => this.renderRow(list, episode));

    if (this.visibleCount < this.options.episodes.length) {
      const button = section.createEl("button", {
        cls: "episode-list-load-more",
        text: `Load ${Math.min(EPISODE_BATCH_SIZE, this.options.episodes.length - this.visibleCount)} more episodes`,
      });
      button.onclick = () =>
        this.setVisibleCount(this.visibleCount + EPISODE_BATCH_SIZE);
    }
  }

  private renderControls(header: HTMLElement): void {
    const controls = header.createDiv({ cls: "episode-list-controls" });
    const sort = controls.createEl("select", {
      cls: "episode-list-sort",
      attr: { "aria-label": "Episode order" },
    });
    sort.createEl("option", { value: "recent", text: "Sort: Newest" });
    sort.createEl("option", { value: "oldest", text: "Sort: Oldest" });
    sort.value = this.options.sortOrder;
    sort.onchange = () =>
      this.options.onSortRequested(sort.value as "recent" | "oldest");

    const activeIndex = this.options.episodes.findIndex(
      (episode) => episode.guid === this.options.activeEpisodeGuid,
    );
    if (activeIndex >= this.visibleCount) {
      const currentEpisode = controls.createEl("button", {
        cls: "episode-list-current",
        text: "Current episode",
      });
      currentEpisode.onclick = () => this.setVisibleCount(activeIndex + 1);
    }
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

    const progress = this.options.progressData?.get(episode.guid);
    if (progress && progress.position > 0 && progress.duration > 0) {
      rowContainer.addClass("has-progress");
      row.addClass("has-progress");
      row.style.setProperty(
        "--progress-width",
        `${Math.min(100, (progress.position / progress.duration) * 100)}%`,
      );
    }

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
    const displayDate = resolveDisplayDate(
      episode,
      this.options.useFirstSeenDateFallback,
    );
    if (displayDate) {
      meta.createSpan({
        cls: "episode-list-row-date",
        text: displayDate.toLocaleDateString(),
      });
    }
    const duration = episode.duration || episode.itunes?.duration;
    if (duration) {
      meta.createSpan({ cls: "episode-list-row-duration", text: duration });
    }
    this.renderTags(meta, episode.tags);
    this.options.onRowRendered?.(rowContainer, episode);
    this.renderAudioDownloadState(row, rowContainer, episode);
    this.keepRowTallEnoughForItsContent(rowContainer, row);
  }

  refreshAudioDownloadState(episode: FeedItem): void {
    const rowContainer = this.rowContainers.get(episode.guid);
    const row = rowContainer?.querySelector<HTMLElement>(".episode-list-row");
    if (!rowContainer || !row) return;
    this.renderAudioDownloadState(row, rowContainer, episode);
  }

  private keepRowTallEnoughForItsContent(
    rowContainer: HTMLElement,
    row: HTMLElement,
  ): void {
    const ownerWindow = row.ownerDocument.defaultView;
    if (!ownerWindow?.ResizeObserver) return;

    const updateHeight = () => {
      if (!rowContainer.isConnected) return;
      const containerStyle = ownerWindow.getComputedStyle(rowContainer);
      const verticalSpacing = [
        containerStyle.paddingTop,
        containerStyle.paddingBottom,
        containerStyle.borderTopWidth,
        containerStyle.borderBottomWidth,
      ].reduce((total, value) => total + Number.parseFloat(value || "0"), 0);
      const contentHeight = Math.max(
        row.getBoundingClientRect().height,
        row.scrollHeight,
      );
      rowContainer.style.minHeight = `${Math.max(86, contentHeight + verticalSpacing)}px`;
    };
    const resizeObserver = new ownerWindow.ResizeObserver(updateHeight);
    const lifecycleObserver = new ownerWindow.MutationObserver(() => {
      if (rowContainer.isConnected) return;
      resizeObserver.disconnect();
      lifecycleObserver.disconnect();
    });
    resizeObserver.observe(row);
    lifecycleObserver.observe(row.ownerDocument.body, {
      childList: true,
      subtree: true,
    });
    updateHeight();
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

    const hasAudio = Boolean(episode.audioUrl || episode.enclosure?.url);
    if (!hasAudio && state === "not-downloaded") return;
    const action = this.getAudioAction(state);
    if (!action.callback) return;
    const button = this.renderAudioAction(rowContainer, episode, action);
    if (restoreFocus) button.focus();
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
        isDelete: false,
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

  private getAudioAction(
    state: "not-downloaded" | "available" | "deletion-pending",
  ): {
    label: string;
    icon: string;
    isDelete: boolean;
    callback?: (episode: FeedItem) => void;
  } {
    const { label, icon, destructive } = describePodcastAudioAction(state);
    const callback =
      state === "available"
        ? this.options.onDeleteRequested
        : state === "deletion-pending"
          ? this.options.onUndoDeleteRequested
          : this.options.onDownloadRequested;
    return { label, icon, isDelete: destructive, callback };
  }

  private renderAudioAction(
    rowContainer: HTMLElement,
    episode: FeedItem,
    action: {
      label: string;
      icon: string;
      isDelete: boolean;
      callback?: (episode: FeedItem) => void;
    },
  ): HTMLButtonElement {
    const button = rowContainer.createEl("button", {
      cls: `episode-list-audio-action${action.isDelete ? " is-delete" : ""}`,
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
        action.callback?.(episode);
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
