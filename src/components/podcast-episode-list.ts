import { setTooltip } from "obsidian";
import type { FeedItem } from "../types/types";
import { resolveDisplayDate } from "../services/feed-parser/feed-retention";
import {
  applyTagAppearance,
  DEFAULT_TAG_APPEARANCE_SETTINGS,
  type TagAppearanceSettings,
} from "../utils/tag-colors";

const EPISODE_BATCH_SIZE = 20;
const LOCAL_DOWNLOAD_CAVEAT =
  "Downloaded audio is stored on this device and may not sync to other devices.";
let downloadTooltipId = 0;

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
  onDownloadRequested?: (episode: FeedItem) => void;
  onDeleteRequested?: (episode: FeedItem) => void;
  onUndoDeleteRequested?: (episode: FeedItem) => void;
  onEpisodeSelected: (episode: FeedItem) => void;
  onSortRequested: (order: "recent" | "oldest") => void;
  onAutoplayChanged?: (enabled: boolean) => void;
  onVisibleCountChanged?: (count: number) => void;
}

/** Renders a bounded, read-only episode list for one podcast feed. */
export class PodcastEpisodeList {
  private visibleCount: number;
  private section: HTMLElement | null = null;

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
    info.createDiv({ cls: "episode-list-row-title", text: episode.title });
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
    this.renderAudioDownloadState(meta, row, rowContainer, episode);
    this.keepRowTallEnoughForItsContent(rowContainer, row);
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
    meta: HTMLElement,
    row: HTMLElement,
    rowContainer: HTMLElement,
    episode: FeedItem,
  ): void {
    if (!this.options.getAudioDownloadState) return;
    const state = this.options.getAudioDownloadState(episode);
    const label =
      state === "available"
        ? "Available offline on this device; may not sync to other devices"
        : state === "deletion-pending"
          ? "Deletion queued; audio remains available until Obsidian closes and may not sync to other devices"
          : "Not downloaded on this device";
    const status = meta.createSpan({
      cls: "episode-list-audio-status",
      text: state === "available" ? "Downloaded" : label,
    });
    if (state !== "not-downloaded") {
      setTooltip(status, LOCAL_DOWNLOAD_CAVEAT);
      this.addLocalDownloadTooltip(row);
    }

    const hasAudio = Boolean(episode.audioUrl || episode.enclosure?.url);
    const action =
      state === "available"
        ? "Delete"
        : state === "deletion-pending"
          ? "Undo"
          : "Download";
    const callback =
      state === "available"
        ? this.options.onDeleteRequested
        : state === "deletion-pending"
          ? this.options.onUndoDeleteRequested
          : this.options.onDownloadRequested;
    if (!hasAudio && state === "not-downloaded") return;
    if (!callback) return;

    const button = rowContainer.createEl("button", {
      cls: "episode-list-audio-action",
      text: action,
      attr: {
        type: "button",
        "aria-label": `${action} audio for ${episode.title}`,
      },
    });
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      callback(episode);
    });
  }

  private addLocalDownloadTooltip(row: HTMLElement): void {
    const ownerDocument = row.ownerDocument;
    const ownerWindow = ownerDocument.defaultView;
    if (!ownerWindow) return;

    const tooltipId = `rss-podcast-download-caveat-${++downloadTooltipId}`;
    const tooltip = ownerDocument.win.createDiv({
      cls: "rss-reader-podcast-container rss-podcast-download-caveat",
      text: LOCAL_DOWNLOAD_CAVEAT,
      attr: { id: tooltipId, role: "tooltip" },
    });
    let isFocused = false;
    let dismissed = false;
    let cleanupObserver: MutationObserver | null = null;
    const hide = () => {
      cleanupObserver?.disconnect();
      cleanupObserver = null;
      tooltip.remove();
      row.removeAttribute("aria-describedby");
    };
    const position = (anchor: HTMLElement) => {
      const bounds = anchor.getBoundingClientRect();
      const tooltipBounds = tooltip.getBoundingClientRect();
      const left = Math.max(
        8,
        Math.min(bounds.left, ownerWindow.innerWidth - tooltipBounds.width - 8),
      );
      const below =
        bounds.bottom + tooltipBounds.height + 8 <= ownerWindow.innerHeight;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${below ? bounds.bottom + 8 : Math.max(8, bounds.top - tooltipBounds.height - 8)}px`;
    };
    const show = () => {
      if (dismissed || !row.isConnected) return;
      if (!tooltip.isConnected) {
        ownerDocument.body.appendChild(tooltip);
        cleanupObserver = new ownerWindow.MutationObserver(() => {
          if (!row.isConnected) hide();
        });
        cleanupObserver.observe(ownerDocument.body, {
          childList: true,
          subtree: true,
        });
      }
      position(row);
      if (isFocused) row.setAttribute("aria-describedby", tooltipId);
    };
    row.addEventListener("focus", () => {
      isFocused = true;
      show();
    });
    row.addEventListener("blur", () => {
      isFocused = false;
      hide();
      dismissed = false;
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !tooltip.isConnected) return;
      dismissed = true;
      hide();
    });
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
