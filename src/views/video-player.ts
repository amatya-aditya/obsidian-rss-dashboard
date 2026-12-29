import { Notice, Setting, setIcon, type App } from "obsidian";
import { renderReaderTagChips } from "../utils/reader-tag-chips";
import type { TagAppearanceSettings } from "../utils/tag-colors";
import { FeedItem, Tag } from "../types/types";
import { youTubeWatchUrl } from "../utils/youtube-embed";
import {
  YOUTUBE_PLAYER_ALLOW,
  YOUTUBE_PLAYER_REFERRER_POLICY,
  youTubePlayerSourceUrl,
} from "../utils/youtube-player-source";
import {
  connectYouTubePlayerChannel,
  seekYouTubePlayer,
  setYouTubePlaying,
  YouTubePlayerUpdate,
} from "../utils/youtube-player-channel";
import {
  twitchChannelWatchUrl,
  twitchLivePlayerSourceUrl,
  twitchPlayerSourceUrl,
  twitchVodWatchUrl,
} from "../utils/twitch-embed";
import {
  canEmbedTwitchPlayer,
  mountTwitchPlayer,
} from "../utils/twitch-player-element";
import { resolveVideoSource, type VideoSource } from "../utils/video-source";
import { resolveDisplayDate } from "../services/feed-parser/feed-retention";
import { moveFocusIfRemoved } from "../utils/focus-utils";
import { formatChapterTime } from "../utils/podcast-chapters";
import { isDomNode } from "../utils/dom-node";
import { SeekBarMarkerLayer } from "../components/seek-bar-marker-layer";
import { NoteMarkerList } from "../components/note-marker-list";
import type { YouTubeTimestamp } from "../utils/youtube-timestamps";
import type { YouTubeNotesActions } from "./youtube-notes";
import type { YouTubeTimestampMarker } from "../utils/youtube-timestamps";
import type { PlayerQueueHooks } from "./queue-playback";

const FRESH_PLAYING_REPORT_MS = 10000;
const SEEK_CONFIRMATION_TOLERANCE_SECONDS = 8;
const SWITCHED_VIDEO_MESSAGE =
  "The player switched videos. Reload this Reader item before capturing a timestamp.";

interface VideoPlayerOptions {
  /** The playback queue; absent where the player stands alone (#2295). */
  queue?: PlayerQueueHooks;
  notes?: YouTubeNotesActions;
  noteVault?: App["vault"];
  startSeconds?: number;
  autoplay?: boolean;
}

export class VideoPlayer {
  private container: HTMLElement;
  private currentItem: FeedItem | null = null;
  private playerEl: HTMLElement | null = null;
  private iframeEl: HTMLIFrameElement | null = null;
  private removeTwitchPlayer: (() => void) | null = null;
  private videoContainerEl: HTMLElement | null = null;
  private watchLinkEl: HTMLElement | null = null;
  private progressInterval: number | null = null;
  /** The player's last reported position; null until it reports one. */
  private reportedPosition: number | null = null;
  private lastSavedPosition: number | null = null;
  /** The video the player last said it is on, and its last state. */
  private playerVideoId: string | null = null;
  private isLiveVideo: boolean | null = null;
  private playerState: number | null = null;
  private playbackRate = 1;
  private progressTrackingEnabled: boolean;
  private onVideoSelect?: (item: FeedItem) => void;
  private onPlaybackProgress?: (
    item: FeedItem,
    position: number,
    duration: number,
    flush?: boolean,
  ) => void;
  private relatedVideos: FeedItem[] = [];
  private disconnectPlayer: (() => void) | null = null;
  private videoDuration: number | null = null;
  private useFirstSeenDateFallback: boolean;
  private focusMode: boolean;
  private relatedEl: HTMLElement | null = null;
  private tagsEl: HTMLElement | null = null;
  private tags: Tag[] | undefined;
  private tagAppearanceSettings?: TagAppearanceSettings;
  private detailsEl: HTMLElement | null = null;
  private descriptionEl: HTMLElement | null = null;
  private notes?: YouTubeNotesActions;
  private queue?: PlayerQueueHooks;
  private upNextEl: HTMLElement | null = null;
  private noteMarkersVisible = true;
  /** Hidden while the video's note has no timestamps to show. */
  private noteMarkerToggleEl: HTMLElement | null = null;
  private noteMarkersRequest = 0;
  private notesFilePath: string | null = null;
  private noteMarkerLayer: SeekBarMarkerLayer | null = null;
  private readonly noteList = new NoteMarkerList();
  private noteMarkerWrapper: HTMLElement | null = null;
  /** What the marker layer shows, so an unchanged report leaves it alone. */
  private noteMarkersKey = "";
  private timestampActionsEl: HTMLElement | null = null;
  private captureStatusEl: HTMLElement | null = null;
  private captureButtonEl: HTMLButtonElement | null = null;
  private lastPositionReportAt: number | null = null;
  private pendingSeek: {
    seconds: number;
    timer: number;
    reportSequence: number;
  } | null = null;
  private positionReportSequence = 0;
  /** The requested start of a load, judged once the player has started. */
  private cuedSeconds: number | null = null;
  private stopWatchingNotes?: () => void;
  private noteVault?: App["vault"];
  private timestampHotkeyAttached = false;
  private startAtSeconds?: number;
  private autoplay = true;
  private playerFailed = false;

  constructor(
    container: HTMLElement,
    onVideoSelect?: (item: FeedItem) => void,
    onPlaybackProgress?: (
      item: FeedItem,
      position: number,
      duration: number,
      flush?: boolean,
    ) => void,
    progressTrackingEnabled = true,
    useFirstSeenDateFallback = false,
    focusMode = false,
    options?: VideoPlayerOptions,
  ) {
    this.container = container;
    this.onVideoSelect = onVideoSelect;
    this.onPlaybackProgress = onPlaybackProgress;
    this.progressTrackingEnabled = progressTrackingEnabled;
    this.useFirstSeenDateFallback = useFirstSeenDateFallback;
    this.focusMode = focusMode;
    this.notes = options?.notes;
    this.queue = options?.queue;
    this.noteVault = options?.noteVault;
    this.startAtSeconds = options?.startSeconds;
    this.autoplay = options?.autoplay ?? true;
    if (this.notes) this.watchNoteChanges();
  }

  private formatVideoDate(item: FeedItem): string {
    const displayDate = resolveDisplayDate(item, this.useFirstSeenDateFallback);
    return displayDate ? displayDate.toLocaleDateString() : "Unknown date";
  }

  loadVideo(
    item: FeedItem,
    options?: Pick<VideoPlayerOptions, "startSeconds" | "autoplay">,
  ): void {
    if (!resolveVideoSource(item)) {
      new Notice("No video ID provided");
      return;
    }

    try {
      // Save the video being left before the player is replaced.
      this.stopTracking();
      this.disconnect();
      this.saveProgress(true);
      this.currentItem = item;
      this.reportedPosition = null;
      this.videoDuration = null;
      this.playerVideoId = null;
      this.isLiveVideo = null;
      this.playerState = null;
      this.playbackRate = 1;
      this.lastPositionReportAt = null;
      this.clearPendingSeek();
      this.cuedSeconds = options?.startSeconds ?? null;
      this.playerFailed = false;
      this.startAtSeconds = options?.startSeconds;
      this.autoplay = options?.autoplay ?? true;
      this.notesFilePath = null;
      this.lastSavedPosition = item.playbackProgress?.position ?? null;
      this.render();
    } catch (error) {
      const msg = `Error loading video: ${error instanceof Error ? error.message : "Unknown error"}`;
      new Notice(msg);
    }
  }

  private render(): void {
    const source = this.currentItem && resolveVideoSource(this.currentItem);
    if (!this.currentItem || !source) return;

    this.removeTwitchPlayer?.();
    this.removeTwitchPlayer = null;
    this.iframeEl = null;
    this.container.empty();
    this.timestampHotkeyAttached = false;
    this.timestampActionsEl = null;
    this.captureButtonEl = null;
    this.captureStatusEl = null;
    this.noteMarkerWrapper = null;
    this.noteMarkerLayer?.destroy();
    this.noteMarkerLayer = null;
    this.playerEl = this.container.createDiv({ cls: "rss-video-player" });

    const videoContainer = this.playerEl.createDiv({
      cls: "rss-video-container",
    });
    this.videoContainerEl = videoContainer;
    if (source.kind === "youtube") {
      this.iframeEl = this.createYouTubeIframe(videoContainer, source.id);
      videoContainer.appendChild(this.iframeEl);
    } else {
      this.mountTwitchPlayer(videoContainer, source);
    }
    if (
      source.kind === "youtube" &&
      !this.focusMode &&
      this.notes?.identity(this.currentItem)
    ) {
      this.renderTimestampControls(this.playerEl);
    }
    if (!this.focusMode) {
      this.renderWatchLink(source);
    }
    // Twitch's embed has no position channel, so only YouTube reports progress.
    // A live stream has no position to resume either way.
    if (this.iframeEl) this.connectPlayer(this.iframeEl);

    if (this.queue) {
      this.upNextEl = this.playerEl.createDiv("rss-video-up-next");
      this.upNextEl.hidden = this.focusMode;
      const { iframeEl } = this;
      this.queue.render(
        this.upNextEl,
        this.currentItem,
        // Twitch's embed takes no commands.
        iframeEl
          ? () => setYouTubePlaying(iframeEl, this.playerState !== 1)
          : undefined,
      );
    }

    this.tags = this.currentItem.tags;
    this.renderDetails();
    this.renderRelatedVideos();
  }

  private createYouTubeIframe(
    videoContainer: HTMLElement,
    videoId: string,
  ): HTMLIFrameElement {
    const iframe = videoContainer.win.createEl("iframe");
    iframe.id = `yt-player-${Math.random().toString(36).substring(2, 11)}`;
    // Obsidian's embed host from a non-https origin, the plain nocookie embed
    // otherwise. The host is what makes desktop and iOS play; a direct embed
    // from Obsidian's `app://` origin is refused by YouTube (#1173, #1178).
    iframe.src = youTubePlayerSourceUrl(videoId, {
      autoplay: this.autoplay,
      startSeconds: this.startAtSeconds ?? this.resumeSeconds(),
    });
    iframe.setAttribute("allow", YOUTUBE_PLAYER_ALLOW);
    iframe.setAttribute("referrerpolicy", YOUTUBE_PLAYER_REFERRER_POLICY);
    iframe.allowFullscreen = true;
    return iframe;
  }

  private mountTwitchPlayer(
    videoContainer: HTMLElement,
    source: Exclude<VideoSource, { kind: "youtube" }>,
  ): void {
    if (!canEmbedTwitchPlayer()) {
      this.renderPlayerMessage(
        videoContainer,
        source,
        "Twitch videos can't play inside Obsidian on iPhone and iPad. ",
      );
      return;
    }
    const src =
      source.kind === "twitch-live"
        ? twitchLivePlayerSourceUrl(source.id)
        : twitchPlayerSourceUrl(source.id, { autoplay: true });
    let errorEl: HTMLElement | null = null;
    this.removeTwitchPlayer = mountTwitchPlayer(
      videoContainer,
      src,
      (failed) => {
        errorEl?.remove();
        errorEl = failed
          ? this.renderPlayerMessage(
              videoContainer,
              source,
              "The Twitch player could not load. Check your connection. ",
            )
          : null;
      },
    );
  }

  /** Carries its own link, because focus mode drops the watch link. */
  private renderPlayerMessage(
    videoContainer: HTMLElement,
    source: VideoSource,
    text: string,
  ): HTMLElement {
    const messageEl = videoContainer.createDiv({
      cls: "rss-video-load-error",
      attr: { role: "status" },
    });
    const message = messageEl.createDiv({ text });
    message.createEl("a", {
      text: "Watch on Twitch",
      href: this.watchUrl(source),
      attr: { target: "_blank", rel: "noopener noreferrer" },
    });
    return messageEl;
  }

  /**
   * The saved resume position in seconds, or undefined when progress tracking
   * is off or nothing was saved. The player starts there through `start`.
   */
  private resumeSeconds(): number | undefined {
    if (!this.progressTrackingEnabled) return undefined;
    const position = this.currentItem?.playbackProgress?.position;
    return position && position > 0 ? position : undefined;
  }

  /**
   * The always-visible fallback, shown whether or not the player loads. The
   * host is undocumented, so the link must work on its own.
   */
  private renderWatchLink(source?: VideoSource): void {
    const currentSource =
      source ??
      (this.currentItem ? resolveVideoSource(this.currentItem) : null);
    if (!this.playerEl || !currentSource) return;
    this.watchLinkEl?.remove();
    const link = this.playerEl.createEl("a", { cls: "rss-video-watch" });
    // The play glyph takes the player's brand color, so a Twitch link must not
    // carry YouTube's red.
    if (currentSource.kind !== "youtube")
      link.addClass("rss-video-watch--twitch");
    link.href = this.watchUrl(currentSource);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const icon = link.createSpan({ cls: "rss-video-watch-icon" });
    setIcon(icon, "play");
    link.appendChild(
      this.playerEl.ownerDocument.createTextNode(
        currentSource.kind === "youtube"
          ? "Watch on YouTube"
          : "Watch on Twitch",
      ),
    );
    if (this.videoContainerEl) {
      this.videoContainerEl.insertAdjacentElement("afterend", link);
    }
    this.watchLinkEl = link;
  }

  private watchUrl(source: VideoSource): string {
    switch (source.kind) {
      case "youtube":
        return youTubeWatchUrl(source.id);
      case "twitch":
        return twitchVodWatchUrl(source.id);
      case "twitch-live":
        return twitchChannelWatchUrl(source.id);
    }
  }

  /**
   * Focus mode shows only the video: it drops everything below it (watch link,
   * title, channel, date, tag chips, description and the related list). Only
   * those blocks are added or removed, so the iframe and playback state survive
   * a preference change (#1538).
   */
  setFocusMode(enabled: boolean, focusFallback?: HTMLElement | null): void {
    if (this.focusMode === enabled) return;
    this.focusMode = enabled;
    if (this.upNextEl) this.upNextEl.hidden = enabled;
    if (this.focusMode) {
      this.clearMarkerLayer();
      this.timestampActionsEl?.remove();
      this.timestampActionsEl = null;
      this.captureButtonEl = null;
      this.captureStatusEl = null;
      this.noteMarkerWrapper?.remove();
      this.noteMarkerWrapper = null;
      if (this.watchLinkEl) {
        moveFocusIfRemoved(this.watchLinkEl, focusFallback);
        this.watchLinkEl.remove();
        this.watchLinkEl = null;
      }
    } else {
      this.renderWatchLink();
      if (
        this.playerEl &&
        this.currentItem?.videoId &&
        this.notes?.identity(this.currentItem)
      ) {
        this.renderTimestampControls(this.playerEl);
        void this.syncNoteMarkers();
      }
    }
    this.renderDetails();
    this.renderRelatedVideos();
  }

  private renderDetails(): void {
    this.detailsEl?.remove();
    this.detailsEl = null;
    this.tagsEl = null;
    this.descriptionEl = null;
    if (this.focusMode || !this.playerEl || !this.currentItem) return;

    const details = this.playerEl.createDiv({ cls: "rss-video-details" });
    if (this.upNextEl) this.upNextEl.before(details);
    const titleSetting = new Setting(details)
      .setName(this.currentItem.title)
      .setHeading();
    titleSetting.settingEl.addClass("rss-video-title");

    const metaContainer = details.createDiv({ cls: "rss-video-meta" });
    metaContainer.createDiv({
      cls: "rss-video-channel",
      text: this.currentItem.feedTitle,
    });
    metaContainer.createDiv({
      cls: "rss-video-date",
      text: this.formatVideoDate(this.currentItem),
    });

    this.tagsEl = details.createDiv({ cls: "rss-video-tags" });
    this.detailsEl = details;
    this.renderTags();
    this.renderDescription();
  }

  /** Replaces the tag chips under the title, channel and date line. */
  setTags(tags: Tag[] | undefined, settings?: TagAppearanceSettings): void {
    this.tags = tags;
    this.tagAppearanceSettings = settings;
    this.renderTags();
  }

  private renderTags(): void {
    if (!this.tagsEl) return;
    this.tagsEl.empty();
    renderReaderTagChips(this.tagsEl, this.tags, this.tagAppearanceSettings);
  }

  private renderDescription(): void {
    this.descriptionEl?.remove();
    this.descriptionEl = null;
    const description = this.currentItem?.description;
    if (this.focusMode || !description || !this.detailsEl) return;

    const descriptionContainer = this.detailsEl.createDiv({
      cls: "rss-video-description",
    });
    const parser = new DOMParser();
    const doc = parser.parseFromString(description, "text/html");
    doc.querySelectorAll("script").forEach((s) => s.remove());
    doc.querySelectorAll("a").forEach((link) => {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    });
    const fragment = descriptionContainer.win.createFragment();
    while (doc.body.firstChild) {
      fragment.appendChild(doc.body.firstChild);
    }
    descriptionContainer.appendChild(fragment);
    this.descriptionEl = descriptionContainer;
  }

  /**
   * Follows the player's own position reports (#1236). Nothing is estimated:
   * until the player reports, nothing is saved.
   */
  private connectPlayer(iframe: HTMLIFrameElement): void {
    this.disconnectPlayer = connectYouTubePlayerChannel(iframe, (update) =>
      this.handlePlayerUpdate(update),
    );
  }

  private disconnect(): void {
    this.disconnectPlayer?.();
    this.disconnectPlayer = null;
  }

  private handlePlayerUpdate(update: YouTubePlayerUpdate): void {
    if (update.error !== undefined) {
      this.handlePlayerError();
      return;
    }
    if (update.videoId !== undefined) this.playerVideoId = update.videoId;
    if (update.isLive !== undefined) this.isLiveVideo = update.isLive;
    // Another video picked inside the player (an end-screen suggestion) must
    // not overwrite this item's position. The first report from the new video
    // carries its id, so nothing from it gets through.
    if (
      this.playerVideoId !== null &&
      this.playerVideoId !== this.currentItem?.videoId
    ) {
      this.stopTracking();
      this.queue?.notePaused();
      this.playerState = null;
      this.refreshTimestampControls();
      return;
    }
    if (update.duration !== undefined && update.duration > 0) {
      this.videoDuration = update.duration;
    }
    if (update.currentTime !== undefined) {
      this.notePosition(update.currentTime);
    }
    if (update.playerState !== undefined) {
      this.handleStateChange(update.playerState);
    }
    this.notePlaying(update);
    this.confirmCue();
    this.refreshTimestampControls();
    if (
      update.duration !== undefined ||
      update.videoId !== undefined ||
      update.isLive !== undefined
    ) {
      void this.syncNoteMarkers();
    }
  }

  private notePosition(seconds: number): void {
    this.reportedPosition = seconds;
    this.lastPositionReportAt = Date.now();
    this.positionReportSequence += 1;
    this.noteMarkerLayer?.setActiveTime(seconds);
    this.noteList.setActiveTime(seconds);
    this.confirmPendingSeek(seconds);
  }

  private notePlaying({
    currentTime,
    playbackRate,
  }: YouTubePlayerUpdate): void {
    this.playbackRate = playbackRate ?? this.playbackRate;
    if (!this.currentItem || this.playerState !== 1) return;
    if (currentTime === undefined) return;
    this.queue?.notePlaying(this.currentItem, currentTime, this.playbackRate);
  }

  private handlePlayerError(): void {
    this.playerFailed = true;
    this.clearPendingSeek();
    this.cuedSeconds = null;
    this.refreshTimestampControls();
    if (this.startAtSeconds !== undefined) {
      this.renderFallback(
        "YouTube cannot play this video here.",
        this.startAtSeconds,
      );
    }
  }

  private handleStateChange(state: number): void {
    // Act on a change only: repeated reports of one state save nothing more.
    if (state === this.playerState) return;
    this.playerState = state;
    if (state === 1) {
      this.playerFailed = false;
      // PLAYING
      this.startTracking();
      return;
    }

    if (state === 2 || state === 0) {
      // PAUSED or ENDED
      this.saveProgress(true);
      this.stopTracking();
      this.queue?.notePaused();
    }
    if (state === 0) this.reportEnd();
  }

  /** After the player's own message is handled, since the next video replaces it. */
  private reportEnd(): void {
    const item = this.currentItem;
    window.setTimeout(() => {
      if (item && this.playerEl && item === this.currentItem) {
        this.queue?.handleEnded(item);
      }
    }, 0);
  }

  private startTracking(): void {
    if (!this.progressTrackingEnabled || !this.onPlaybackProgress) return;
    if (this.progressInterval) return;
    this.progressInterval = window.setInterval(() => {
      this.saveProgress();
    }, 5000);
  }

  private stopTracking(): void {
    if (this.progressInterval) {
      window.clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  private saveProgress(flush = false): void {
    if (!this.progressTrackingEnabled) return;
    if (!this.currentItem || !this.onPlaybackProgress) return;

    const position = this.reportedPosition;
    const duration =
      this.videoDuration ?? this.currentItem.playbackProgress?.duration ?? 0;
    if (position === null || !(position >= 0) || !(duration > 0)) return;

    if (
      !flush &&
      this.lastSavedPosition !== null &&
      Math.abs(position - this.lastSavedPosition) < 1
    ) {
      return;
    }

    this.lastSavedPosition = position;
    try {
      this.onPlaybackProgress(this.currentItem, position, duration, flush);
    } catch {
      // A failed save must not stop the next video from loading.
    }
  }

  /** Whether this video takes timestamps, ready to capture one or not. */
  acceptsTimestamps(): boolean {
    const item = this.currentItem;
    return Boolean(
      !this.focusMode &&
      this.isLiveVideo !== true &&
      item?.videoId &&
      this.notes?.canCapture(item),
    );
  }

  canCaptureTimestamp(): boolean {
    const item = this.currentItem;
    if (!item || !this.acceptsTimestamps()) return false;
    if (this.playerVideoId !== item.videoId || !this.hasKnownTimeline())
      return false;
    if (this.reportedPosition === null || this.lastPositionReportAt === null) {
      return false;
    }
    return (
      this.playerState === 2 ||
      (this.playerState === 1 &&
        Date.now() - this.lastPositionReportAt <= FRESH_PLAYING_REPORT_MS)
    );
  }

  async captureTimestamp(): Promise<void> {
    const item = this.currentItem;
    if (!item || !this.notes || !this.canCaptureTimestamp()) {
      this.refreshTimestampControls();
      // The button is disabled here, so this came from the keyboard or a
      // command, where the status line may be out of view.
      if (item && !this.focusMode && this.notes?.canCapture(item)) {
        new Notice(
          this.captureUnavailableReason() ||
            "YouTube has not confirmed a current position for this video yet.",
        );
      }
      return;
    }
    const seconds = Math.floor(this.reportedPosition ?? Number.NaN);
    if (!Number.isSafeInteger(seconds) || seconds < 0) return;
    await this.notes.capture(item, seconds);
    if (this.currentItem === item) await this.syncNoteMarkers();
  }

  seekToTimestamp(timestamp: YouTubeTimestamp): boolean {
    const item = this.currentItem;
    if (!this.matchesTimestamp(timestamp) || !item?.videoId || !this.iframeEl)
      return false;
    if (this.isUnstarted()) {
      // There is no position to seek from yet: load the player again at the
      // new time.
      this.loadVideo(item, {
        startSeconds: timestamp.seconds,
        autoplay: this.autoplay,
      });
      return true;
    }
    return this.seekTo(timestamp.seconds);
  }

  matchesTimestamp(timestamp: YouTubeTimestamp): boolean {
    const item = this.currentItem;
    if (!item?.videoId || item.videoId !== timestamp.video) return false;
    const identity = this.notes?.identity(item);
    return (
      (!timestamp.feed || timestamp.feed === identity?.feed) &&
      (!timestamp.guid || timestamp.guid === item.guid)
    );
  }

  /** Whether the player holds this item but has not started playing it. */
  private isUnstarted(): boolean {
    if (this.playerFailed) return false;
    if (
      this.playerVideoId !== null &&
      this.playerVideoId !== this.currentItem?.videoId
    )
      return false;
    // The IFrame API reports -1 for unstarted and 5 for cued.
    return [null, -1, 5].includes(this.playerState);
  }

  isPlaying(): boolean {
    return this.playerState === 1;
  }

  showTimestampFallback(seconds: number): void {
    if (this.hasKnownTimeline() && seconds >= (this.videoDuration ?? 0)) {
      this.renderTimestampRangeError(seconds);
      return;
    }
    this.renderSeekFallback(seconds);
  }

  private renderTimestampRangeError(seconds: number): void {
    this.renderFallback(
      `Timestamp ${formatChapterTime(seconds)} is outside the known video duration.`,
      seconds,
    );
  }

  /** Shows the message under the video controls and brings it into view. */
  private renderFallback(message: string, seconds: number): HTMLElement | null {
    const item = this.currentItem;
    if (!this.playerEl || !item?.videoId) return null;
    this.playerEl.querySelector(".youtube-timestamp-fallback")?.remove();
    const fallback = this.playerEl.createDiv({
      cls: "youtube-timestamp-fallback",
      attr: { role: "status" },
    });
    (
      this.timestampActionsEl ??
      this.watchLinkEl ??
      this.videoContainerEl
    )?.insertAdjacentElement("afterend", fallback);
    fallback.createSpan({ text: message });
    const open = fallback.createEl("a", {
      text: "Open on YouTube at timestamp",
      href: `${youTubeWatchUrl(item.videoId)}&t=${seconds}s`,
    });
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    // A video as wide as the window pushes the controls below its lower edge.
    fallback.scrollIntoView({ block: "nearest" });
    return fallback;
  }

  private seekTo(seconds: number): boolean {
    if (
      !this.iframeEl ||
      (this.playerVideoId !== null &&
        this.playerVideoId !== this.currentItem?.videoId) ||
      !this.hasKnownTimeline() ||
      seconds >= (this.videoDuration ?? 0)
    ) {
      return false;
    }
    if (!seekYouTubePlayer(this.iframeEl, seconds)) return false;
    if (
      this.playerState === 2 &&
      Math.abs((this.reportedPosition ?? Number.NaN) - seconds) < 1
    ) {
      // A paused player that is already there has nothing new to report.
      this.clearPendingSeek();
      this.playerEl?.querySelector(".youtube-timestamp-fallback")?.remove();
      return true;
    }
    this.beginSeekConfirmation(seconds);
    return true;
  }

  private beginSeekConfirmation(seconds: number): void {
    this.clearPendingSeek();
    this.cuedSeconds = null;
    // The seek stays pending after the message, so a late landing clears it.
    const timer = window.setTimeout(
      () => this.renderSeekFallback(seconds),
      4000,
    );
    this.pendingSeek = {
      seconds,
      timer,
      reportSequence: this.positionReportSequence,
    };
  }

  private hasKnownTimeline(): boolean {
    return (
      this.isLiveVideo !== true &&
      this.videoDuration !== null &&
      Number.isFinite(this.videoDuration) &&
      this.videoDuration > 0
    );
  }

  private confirmPendingSeek(actual: number): void {
    if (
      !this.pendingSeek ||
      this.positionReportSequence <= this.pendingSeek.reportSequence ||
      Math.abs(actual - this.pendingSeek.seconds) >
        SEEK_CONFIRMATION_TOLERANCE_SECONDS
    ) {
      return;
    }
    this.clearPendingSeek();
    this.playerEl?.querySelector(".youtube-timestamp-fallback")?.remove();
  }

  /** Judge a requested start by the first report from a started player. */
  private confirmCue(): void {
    if (
      this.cuedSeconds === null ||
      this.reportedPosition === null ||
      (this.playerState !== 1 && this.playerState !== 2)
    ) {
      return;
    }
    const cued = this.cuedSeconds;
    this.cuedSeconds = null;
    if (
      Math.abs(this.reportedPosition - cued) <=
      SEEK_CONFIRMATION_TOLERANCE_SECONDS
    ) {
      return;
    }
    this.renderSeekFallback(cued);
  }

  private clearPendingSeek(): void {
    if (!this.pendingSeek) return;
    window.clearTimeout(this.pendingSeek.timer);
    this.pendingSeek = null;
  }

  private renderSeekFallback(seconds: number): void {
    const item = this.currentItem;
    if (!this.playerEl || !item?.videoId) return;
    if (this.hasKnownTimeline() && seconds >= (this.videoDuration ?? 0)) {
      this.renderTimestampRangeError(seconds);
      return;
    }
    const fallback = this.renderFallback(
      "YouTube did not confirm that seek.",
      seconds,
    );
    if (!fallback) return;
    const reopen = fallback.createEl("button", {
      text: "Reopen at timestamp",
      attr: { type: "button" },
    });
    fallback.querySelector("a")?.before(reopen);
    reopen.addEventListener("click", () =>
      this.loadVideo(item, {
        startSeconds: seconds,
        autoplay: this.playerState === 1,
      }),
    );
  }

  private renderTimestampControls(videoContainer: HTMLElement): void {
    this.noteMarkerWrapper = videoContainer.createDiv({
      cls: "youtube-note-marker-wrapper",
    });
    this.timestampActionsEl = videoContainer.createDiv({
      cls: "youtube-timestamp-actions",
    });
    const actions = this.timestampActionsEl;
    const item = this.currentItem;
    if (item && this.notes?.canCapture(item)) {
      this.captureButtonEl = actions.createEl("button", {
        text: "Add timestamp",
        attr: { type: "button" },
      });
      this.captureButtonEl.addEventListener("click", () => {
        void this.captureTimestamp();
      });
    }
    const toggle = actions.createEl("button", {
      cls: "rss-note-marker-toggle",
      text: this.noteMarkersVisible ? "Hide notes" : "Show notes",
      attr: {
        type: "button",
        "aria-pressed": String(this.noteMarkersVisible),
      },
    });
    toggle.hidden = true;
    this.noteMarkerToggleEl = toggle;
    toggle.addEventListener("click", () => {
      this.noteMarkersVisible = !this.noteMarkersVisible;
      toggle.setAttribute("aria-pressed", String(this.noteMarkersVisible));
      toggle.textContent = this.noteMarkersVisible
        ? "Hide notes"
        : "Show notes";
      void this.syncNoteMarkers();
    });
    if (this.captureButtonEl) {
      // Below both buttons, which share one row.
      this.captureStatusEl = actions.createDiv({
        cls: "youtube-timestamp-status",
        attr: { role: "status" },
      });
      this.refreshTimestampControls();
    }
    if (this.playerEl && !this.timestampHotkeyAttached) {
      this.playerEl.addEventListener("keydown", (event) => {
        if (
          event.key.toLowerCase() !== "m" ||
          !event.shiftKey ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.repeat ||
          event.isComposing
        ) {
          return;
        }
        const target = event.target;
        if (
          isDomNode(target) &&
          target.instanceOf(HTMLElement) &&
          (target.isContentEditable ||
            target.matches("input:not([type=range]), textarea, select"))
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void this.captureTimestamp();
      });
      this.timestampHotkeyAttached = true;
    }
  }

  private refreshTimestampControls(): void {
    const button = this.captureButtonEl;
    const status = this.captureStatusEl;
    if (!button || !status) return;
    button.disabled = !this.canCaptureTimestamp();
    const text = this.captureUnavailableReason();
    // Rewriting a live region can repeat its announcement.
    if (status.textContent !== text) status.textContent = text;
  }

  /** Why a timestamp cannot be captured now, or "" when it can. */
  private captureUnavailableReason(): string {
    const videoId = this.currentItem?.videoId;
    if (this.playerFailed) return "YouTube cannot play this video here.";
    if (this.isLiveVideo === true)
      return "Live streams do not have a stable timestamp timeline.";
    if (!videoId || this.playerVideoId !== videoId) {
      return this.playerVideoId === null
        ? "Start the video to add a timestamp."
        : SWITCHED_VIDEO_MESSAGE;
    }
    if (!this.hasKnownTimeline())
      return "Waiting for YouTube to confirm this video's timeline.";
    if (this.playerState === 3)
      return "YouTube is buffering; the current position is not confirmed.";
    return this.canCaptureTimestamp()
      ? ""
      : "Play or pause after the player reports a position to capture it.";
  }

  private watchNoteChanges(): void {
    const vault = this.noteVault;
    if (!vault || typeof vault.on !== "function") return;
    const modified = vault.on("modify", (file) => {
      if (file.path === this.notesFilePath) void this.syncNoteMarkers();
    });
    const renamed = vault.on("rename", (file, oldPath) => {
      if (oldPath !== this.notesFilePath) return;
      this.notesFilePath = file.path;
      void this.syncNoteMarkers();
    });
    const deleted = vault.on("delete", (file) => {
      if (file.path !== this.notesFilePath) return;
      this.notesFilePath = null;
      void this.syncNoteMarkers();
    });
    this.stopWatchingNotes = () => {
      for (const ref of [modified, renamed, deleted]) vault.offref(ref);
    };
  }

  private async syncNoteMarkers(): Promise<void> {
    const request = ++this.noteMarkersRequest;
    const item = this.currentItem;
    const wrapper = this.noteMarkerWrapper;
    if (!this.noteMarkersVisible) this.clearMarkerLayer();
    if (!this.notes || !item || !wrapper) {
      this.clearMarkerLayer();
      return;
    }
    const snapshot = await this.notes.read(item);
    if (
      request !== this.noteMarkersRequest ||
      wrapper !== this.noteMarkerWrapper
    )
      return;
    this.notesFilePath = snapshot?.path ?? null;
    const markers = this.hasKnownTimeline() ? (snapshot?.markers ?? []) : [];
    this.noteMarkerToggleEl?.toggleAttribute("hidden", markers.length === 0);
    if (!this.noteMarkersVisible) return;
    // The player repeats its duration, and a rebuild would drop the focus and
    // preview of the marker in use.
    const key = JSON.stringify([this.videoDuration, markers]);
    if (this.noteMarkerLayer && key === this.noteMarkersKey) return;
    this.clearMarkerLayer();
    if (markers.length === 0) return;
    this.noteMarkerLayer = this.createMarkerLayer(wrapper, markers);
    if (this.timestampActionsEl) {
      this.noteList.show(this.timestampActionsEl, markers, (seconds) =>
        this.seekToMarker(seconds),
      );
      this.noteList.setActiveTime(this.reportedPosition ?? 0);
    }
    this.noteMarkersKey = key;
  }

  private seekToMarker(seconds: number): void {
    if (!this.seekTo(seconds)) this.showTimestampFallback(seconds);
  }

  private clearMarkerLayer(): void {
    this.noteList.hide();
    this.noteMarkerLayer?.destroy();
    this.noteMarkerLayer = null;
  }

  private createMarkerLayer(
    wrapper: HTMLElement,
    markers: readonly YouTubeTimestampMarker[],
  ): SeekBarMarkerLayer {
    const layer = new SeekBarMarkerLayer(wrapper, {
      getDuration: () => this.videoDuration,
      onSeek: (seconds) => this.seekToMarker(seconds),
      groupLabel: "Note markers",
      markerClass: "seek-bar-note-marker",
    });
    layer.setMarkers(
      markers.map(({ start, description }) => ({
        start,
        label: `Note marker, ${formatChapterTime(start)}${description ? `, ${description}` : ""}`,
        preview: `${formatChapterTime(start)}${description ? ` — ${description}` : ""}`,
      })),
    );
    layer.setActiveTime(this.reportedPosition ?? 0);
    return layer;
  }

  setRelatedVideos(videos: FeedItem[]): void {
    this.relatedVideos = videos;
    this.renderRelatedVideos();
  }

  private renderRelatedVideos(): void {
    this.relatedEl?.remove();
    this.relatedEl = null;
    if (this.focusMode || !this.playerEl || !this.currentItem) return;

    const relatedContainer = this.playerEl.createDiv({
      cls: "rss-video-related",
    });
    this.relatedEl = relatedContainer;

    const filtered = this.relatedVideos
      .filter(
        (v) =>
          this.currentItem &&
          v.guid !== this.currentItem.guid &&
          resolveVideoSource(v) &&
          v.feedUrl === this.currentItem.feedUrl,
      )
      .slice(0, 5);

    relatedContainer.createEl("h4", { text: "From the same channel" });

    if (filtered.length > 0) {
      const relatedList = relatedContainer.createDiv({
        cls: "rss-video-related-list",
      });
      filtered.forEach((video) => {
        const videoItem = relatedList.createDiv({
          cls: "rss-video-related-item",
        });

        const thumbnailSrc = video.videoId
          ? `https://img.youtube.com/vi/${video.videoId}/mqdefault.jpg`
          : video.coverImage;
        if (resolveVideoSource(video)?.kind === "twitch-live") {
          // A live item shows a LIVE label in the thumbnail slot, not a cover.
          videoItem
            .createDiv({ cls: "rss-video-related-thumbnail" })
            .createSpan({ cls: "rss-video-live-label", text: "LIVE" });
        } else if (thumbnailSrc) {
          const thumbnail = videoItem.createDiv({
            cls: "rss-video-related-thumbnail",
          });
          thumbnail.createEl("img", {
            attr: { src: thumbnailSrc, alt: video.title },
          });
        }

        const videoInfo = videoItem.createDiv({
          cls: "rss-video-related-info",
        });
        videoInfo.createDiv({
          cls: "rss-video-related-title",
          text: video.title,
        });
        const footer = videoInfo.createDiv("rss-video-related-footer");
        footer.createDiv({
          cls: "rss-video-related-date",
          text: this.formatVideoDate(video),
        });

        const open = (): void => {
          if (this.onVideoSelect) {
            this.onVideoSelect(video);
          } else {
            this.loadVideo(video);
          }
        };
        this.queue?.attachListItem(videoItem, footer, video, open);
        videoItem.addEventListener("click", open);
      });
    } else {
      relatedContainer.createDiv({
        cls: "rss-video-related-empty",
        text: "No related videos found",
      });
    }
  }

  destroy(): void {
    this.stopTracking();
    this.disconnect();
    this.stopWatchingNotes?.();
    this.stopWatchingNotes = undefined;
    this.noteMarkerLayer?.destroy();
    this.noteMarkerLayer = null;
    this.noteMarkerWrapper = null;
    this.clearPendingSeek();
    this.saveProgress(true);
    if (this.iframeEl) {
      this.iframeEl.remove();
      this.iframeEl = null;
    }
    this.removeTwitchPlayer?.();
    this.removeTwitchPlayer = null;
    this.watchLinkEl?.remove();
    this.watchLinkEl = null;
    this.videoContainerEl = null;
    this.playerEl = null;
    this.detailsEl = null;
    this.descriptionEl = null;
    this.relatedEl = null;
    this.tagsEl = null;
  }
}
