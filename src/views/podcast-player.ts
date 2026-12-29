import { FeedItem } from "../types/types";
import { App, setIcon, Menu, Notice } from "obsidian";
import { PodcastEpisodeList } from "../components/podcast-episode-list";
import { MediaService } from "../services/media-service";
import type { PodcastDownloadService } from "../services/podcast-download-service";
import {
  renderEpisodeDetails,
  selectEpisodeNotesHtml,
} from "./podcast-episode-details";
import { PodcastSourceSwitch } from "./podcast-source-switch";
import { createIconButton } from "../utils/icon-button";
import { showOnLockScreen } from "../utils/lock-screen";
import { createLiveRegion, type LiveRegion } from "../utils/live-region";
import { windowInstanceOf } from "../utils/platform-utils";
import { itemAuthorText } from "../utils/item-author";
import {
  formatChapterTime,
  parsePodcastChapters,
  shortenChapterTitle,
  type PodcastChapter,
} from "../utils/podcast-chapters";
import type { PodcastTimestampEpisode } from "../utils/podcast-timestamps";
import { samePodcastEpisode } from "../utils/podcast-timestamps";
import type { PodcastNotesActions } from "./podcast-notes";
import { isDomNode } from "../utils/dom-node";
import { SeekBarChapterBreaks } from "../components/seek-bar-chapter-breaks";
import { SeekBarMarkerLayer } from "../components/seek-bar-marker-layer";
import { NoteMarkerList } from "../components/note-marker-list";
import {
  attachLocalDownloadCaveat,
  describePodcastAudioAction,
  describePodcastAudioTransfer,
  isSamePodcastEpisode,
  LOCAL_DOWNLOAD_CAVEAT,
  resolvePodcastAudioViewState,
  type PodcastAudioViewState,
} from "../components/podcast-audio-state";
import type { PodcastDownloadProgress } from "../services/podcast-download-transfer";
import {
  applyTagAppearance,
  DEFAULT_TAG_APPEARANCE_SETTINGS,
  type TagAppearanceSettings,
} from "../utils/tag-colors";
import type { PlayerQueueHooks } from "./queue-playback";

/** The speeds the player's control offers, in menu order. */
const PLAY_SPEEDS: readonly number[] = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/**
 * What the player says when an audio source it was handed will not play. One
 * sentence for the failure itself: whichever path reached it, the listener has
 * the same thing left to try.
 */
const PLAYBACK_FAILURE_MESSAGE = "Could not play this episode's audio.";

/**
 * A cause rather than a failure: the feed carries no audio for this episode, so
 * waiting or retrying changes nothing. Worded apart so the two are not confused.
 */
const MISSING_AUDIO_MESSAGE = "Audio URL not found. Cannot play this podcast.";

/**
 * The status line's text for a state. The transfer wording is the playlist
 * row's, so the two surfaces cannot describe the same download differently.
 */
function downloadStatusLabel(
  state: PodcastAudioViewState | null,
  progress: PodcastDownloadProgress | null,
): string {
  switch (state) {
    case "available":
      return "Downloaded on this device";
    case "deletion-pending":
      return "Deletion pending";
    case "downloading":
    case "canceling":
    case "saving":
      return progress
        ? describePodcastAudioTransfer(progress).label
        : "Downloading…";
    case "not-downloaded":
    case null:
      return "";
  }
}

/** By name, because an error from a popout window has another `Error` class. */
function hasErrorName(error: unknown, name: string): boolean {
  return (error as { name?: unknown } | null)?.name === name;
}

/** The browser refused to start sound without a tap; the episode is ready. */
function isStartBlocked(error: unknown): boolean {
  return hasErrorName(error, "NotAllowedError");
}

export interface PodcastPlayerOptions {
  downloadService?: PodcastDownloadService;
  notes?: PodcastNotesActions;
  /** The playback queue; absent where the player stands alone (#2295). */
  queue?: PlayerQueueHooks;
}

export class PodcastPlayer {
  private container: HTMLElement;
  private app: App;
  private theme: string;
  private audioElement: HTMLAudioElement | null = null;
  private clearLockScreen?: () => void;
  private currentItem: FeedItem | null = null;
  private hasAudioForCurrentItem = true;
  private playlist: FeedItem[] = [];
  private progressInterval: number | null = null;
  private isAudioPlaying = false;
  private endSeekDrag: (() => void) | null = null;
  private progressData: Map<string, { position: number; duration: number }> =
    new Map();
  private currentPlaylistIndex = 0;
  private isShuffled = false;
  private originalPlaylist: FeedItem[] = [];
  private sortOrder: "recent" | "oldest" = "recent";
  private previousVolume = 1;
  private progressTrackingEnabled: boolean;
  private defaultPlaySpeed: number;
  private useFirstSeenDateFallback: boolean;
  private chapterMarkersEnabled: boolean;
  private sleepTimerBandEnabled: boolean;
  private tagAppearanceSettings: TagAppearanceSettings =
    DEFAULT_TAG_APPEARANCE_SETTINGS;
  private chapters: PodcastChapter[] = [];
  private currentNotesHtml = "";
  private markerLayer: SeekBarMarkerLayer | null = null;
  private chapterBreaks: SeekBarChapterBreaks | null = null;
  private noteMarkerLayer: SeekBarMarkerLayer | null = null;
  private readonly noteList = new NoteMarkerList();
  private timestampActionsEl: HTMLElement | null = null;
  private noteMarkersVisible = true;
  /** Hidden while the episode's note has no timestamps to show. */
  private noteMarkerToggleEl: HTMLElement | null = null;
  private noteMarkersRequest = 0;
  private notesFilePath: string | null = null;
  private readonly notes?: PodcastNotesActions;
  private readonly queue?: PlayerQueueHooks;
  private stopWatchingNotes?: () => void;
  private pendingTimestampSeek: number | null = null;
  private progressWrapperEl: HTMLElement | null = null;
  private progressAreaEl: HTMLElement | null = null;
  private chapterLabelEl: HTMLElement | null = null;
  private isAutoplayEnabled = false;
  private hidesPlayedEpisodes = false;
  private playlistWindowStart: number | undefined;
  private episodeVisibleCount = 20;
  private onEpisodeSelected?: (
    item: FeedItem,
    source: "playlist" | "nav" | "autoplay" | "external",
  ) => void;
  private onPlaybackProgress?: (
    item: FeedItem,
    position: number,
    duration: number,
    flush?: boolean,
  ) => void;
  private onPlaySpeedChange?: (speed: number) => void;
  private downloadService?: PodcastDownloadService;
  private unsubscribePodcastDownloads?: () => void;
  private playlistComponent: PodcastEpisodeList | null = null;
  private downloadStatusEl: HTMLElement | null = null;
  private downloadStatusIconEl: HTMLElement | null = null;
  private downloadStatusTextEl: HTMLElement | null = null;
  private downloadStatusCaveatEl: HTMLElement | null = null;
  private downloadStatusActionEl: HTMLButtonElement | null = null;
  // The source-switch state machine (#1940). Its deps read the player's fields
  // lazily, so they are safe to declare before the constructor assigns them.
  private readonly sourceSwitch = new PodcastSourceSwitch({
    getItem: () => this.currentItem,
    getAudio: () => this.audioElement,
    getStoredFile: (item) =>
      this.downloadService?.findDownloadedEpisode(item) ?? null,
    getResourcePath: (file) => this.app.vault.getResourcePath(file),
    playbackSpeed: () => this.defaultPlaySpeed,
    isPlaying: () => this.isAudioPlaying,
    onResumeRejected: (error) => {
      this.isAudioPlaying = false;
      this.reportPlaybackStartFailure("Failed to resume audio:", error);
    },
    onFailure: (source) => this.reportPlaybackFailure(source),
    repaint: () => this.updateProgressDisplay(),
  });
  private renderedDownloadState: PodcastAudioViewState | null = null;
  /** The card the player draws into, and where its failure message sits. */
  private playbackErrorHostEl: HTMLElement | null = null;
  /**
   * What the player is saying about playback failing, or null. The element is
   * rebuilt on every render, so the sentence is kept here and redrawn.
   */
  private playbackError: string | null = null;
  /** The source whose failure is already being reported, so it speaks once. */
  private playbackErrorSource: string | null = null;
  private playbackErrorEl: HTMLElement | null = null;
  private playbackStatusRegion: LiveRegion | null = null;

  private playerEl: HTMLElement | null = null;
  private playButton: HTMLElement | null = null;
  private currentTimeEl: HTMLElement | null = null;
  private durationEl: HTMLElement | null = null;
  private progressBarEl: HTMLProgressElement | null = null;
  private progressFilledEl: HTMLElement | null = null;
  private sleepBandEl: HTMLElement | null = null;
  private speedButtonEl: HTMLElement | null = null;
  private shuffleButton: HTMLElement | null = null;
  private repeatButton: HTMLElement | null = null;
  private volumeSlider: HTMLElement | null = null;
  private volumeContainer: HTMLElement | null = null;

  private sleepTimerId: number | null = null;
  private sleepTimerEndTime: number | null = null;
  private stopAtEndOfEpisode = false;
  private sleepTimerButton: HTMLElement | null = null;
  private sleepTimerMenu: Menu | null = null;
  private sleepTimerIconEl: HTMLElement | null = null;
  private sleepTimerTextEl: HTMLElement | null = null;

  constructor(
    container: HTMLElement,
    app: App,
    theme?: string,
    playlist?: FeedItem[],
    onEpisodeSelected?: (
      item: FeedItem,
      source: "playlist" | "nav" | "autoplay" | "external",
    ) => void,
    onPlaybackProgress?: (
      item: FeedItem,
      position: number,
      duration: number,
      flush?: boolean,
    ) => void,
    progressTrackingEnabled = true,
    defaultPlaySpeed = 1,
    useFirstSeenDateFallback = false,
    onPlaySpeedChange?: (speed: number) => void,
    chapterMarkersEnabled = true,
    sleepTimerBandEnabled = true,
    options?: PodcastPlayerOptions,
  ) {
    this.container = container;
    this.app = app;
    this.theme = theme || "obsidian";
    this.progressTrackingEnabled = progressTrackingEnabled;
    this.defaultPlaySpeed = defaultPlaySpeed ?? 1;
    this.useFirstSeenDateFallback = useFirstSeenDateFallback;
    this.chapterMarkersEnabled = chapterMarkersEnabled;
    this.sleepTimerBandEnabled = sleepTimerBandEnabled;
    if (playlist) {
      this.setPlaylist(playlist);
    }
    this.onEpisodeSelected = onEpisodeSelected;
    this.onPlaybackProgress = onPlaybackProgress;
    this.onPlaySpeedChange = onPlaySpeedChange;
    this.downloadService = options?.downloadService;
    this.notes = options?.notes;
    this.queue = options?.queue;
    if (this.notes) {
      const modified = this.app.vault.on("modify", (file) => {
        if (file.path === this.notesFilePath) void this.syncNoteMarkers();
      });
      const renamed = this.app.vault.on("rename", (_file, oldPath) => {
        if (oldPath === this.notesFilePath) void this.syncNoteMarkers();
      });
      const deleted = this.app.vault.on("delete", (file) => {
        if (file.path === this.notesFilePath) void this.syncNoteMarkers();
      });
      this.stopWatchingNotes = () => {
        for (const ref of [modified, renamed, deleted])
          this.app.vault.offref(ref);
      };
    }
    this.unsubscribePodcastDownloads = this.downloadService?.subscribe(
      (item) => {
        if (item) {
          this.playlistComponent?.refreshAudioDownloadState(item);
          if (isSamePodcastEpisode(item, this.currentItem)) {
            this.renderDownloadStatus();
            this.sourceSwitch.sync();
          }
        } else {
          this.replacePlaylistSection();
          this.renderDownloadStatus();
          this.sourceSwitch.sync();
        }
      },
    );
  }

  setPlaylist(playlist: FeedItem[]) {
    this.playlist = playlist;
    this.originalPlaylist = [...playlist];
    this.progressData.clear();
    if (this.progressTrackingEnabled) {
      playlist.forEach((item) => {
        if (item.playbackProgress) {
          this.progressData.set(item.guid, {
            position: item.playbackProgress.position,
            duration: item.playbackProgress.duration,
          });
        }
      });
    }
    this.currentPlaylistIndex = 0;
    this.isShuffled = false;
    this.episodeVisibleCount = 20;
  }

  setTagAppearanceSettings(settings: TagAppearanceSettings): void {
    this.tagAppearanceSettings = settings;
  }

  loadEpisode(
    item: FeedItem,
    fullFeedEpisodes?: FeedItem[],
    options?: {
      notify?: boolean;
      source?: "playlist" | "nav" | "autoplay" | "external";
      autoplay?: boolean;
    },
  ): void {
    const notify = options?.notify ?? false;
    const source = options?.source ?? "external";
    const autoplay = options?.autoplay ?? false;

    if (fullFeedEpisodes && Array.isArray(fullFeedEpisodes)) {
      this.setPlaylist(fullFeedEpisodes);
    }

    const resolvedAudioUrl = this.resolveEpisodeAudioUrl(item);

    this.currentItem = item;
    this.pendingTimestampSeek = null;
    this.notesFilePath = null;
    this.hasAudioForCurrentItem = !!resolvedAudioUrl;
    this.sourceSwitch.reset(item);
    // A new episode starts without the previous one's failure on screen; an
    // episode with no audio says so from the start, without announcing it.
    this.playbackError = this.hasAudioForCurrentItem
      ? null
      : MISSING_AUDIO_MESSAGE;
    this.playbackErrorSource = null;
    this.currentNotesHtml = selectEpisodeNotesHtml(item);
    this.chapters = [];
    this.currentPlaylistIndex = this.playlist.findIndex(
      (ep) => ep.guid === item.guid,
    );

    if (notify && this.onEpisodeSelected) {
      this.onEpisodeSelected(item, source);
    }

    this.render();
    this.renderDownloadStatus();

    this.syncAudioElementToItem(item, autoplay);
    void this.syncNoteMarkers();
  }

  /** Goes on with an item of the playback queue. */
  playQueued(item: FeedItem, episodes: FeedItem[] = []): void {
    this.loadEpisode(item, episodes, {
      notify: true,
      source: "autoplay",
      autoplay: true,
    });
  }

  private resolveEpisodeAudioUrl(item: FeedItem): string | undefined {
    const resolvedAudioUrl =
      item.audioUrl ||
      item.enclosure?.url ||
      MediaService.extractPodcastAudio(item.description);
    if (resolvedAudioUrl) {
      item.audioUrl = resolvedAudioUrl;
    }
    return resolvedAudioUrl;
  }

  /**
   * Says that playback stopped, in the player and once through its status
   * region. Only a source with nothing left to try reports this: a fallback
   * that works, and the ordinary switch, stay silent (ADR 0049).
   */
  private reportPlaybackFailure(source: string | null): void {
    if (
      this.playbackError === PLAYBACK_FAILURE_MESSAGE &&
      this.playbackErrorSource === source
    ) {
      return;
    }
    this.playbackErrorSource = source;
    this.playbackError = PLAYBACK_FAILURE_MESSAGE;
    this.renderPlaybackError();
    this.playbackStatusRegion?.announce(PLAYBACK_FAILURE_MESSAGE);
  }

  /**
   * A press that could not start playback. The button goes back to paused and
   * the player says why, so a failed play is not a control that does nothing.
   */
  private reportPlaybackStartFailure(reason: string, error: unknown): void {
    // A pause or a new source interrupted the start. Nothing failed.
    if (hasErrorName(error, "AbortError")) return;
    this.updatePlayButtonIcon(false);
    console.error(reason, error);
    this.reportPlaybackFailure(this.sourceSwitch.appliedSource());
  }

  /** Takes the message back once a source plays again, or the episode changes. */
  private clearPlaybackFailure(): void {
    if (this.playbackError === null) return;
    this.playbackError = null;
    this.playbackErrorSource = null;
    this.renderPlaybackError();
  }

  /**
   * Keeps the player's one failure block in step with {@link playbackError}.
   * The node is created on demand and removed when nothing is wrong, so a
   * working player carries no empty error surface and no stretch of blank space.
   */
  private renderPlaybackError(): void {
    const host = this.playbackErrorHostEl;
    if (!host) return;
    if (this.playbackError === null) {
      this.playbackErrorEl?.remove();
      this.playbackErrorEl = null;
      return;
    }
    if (!this.playbackErrorEl) {
      this.playbackErrorEl = host.createDiv({ cls: "podcast-player-error" });
    }
    this.playbackErrorEl.setText(this.playbackError);
  }

  private syncAudioElementToItem(item: FeedItem, autoplay: boolean): void {
    if (this.audioElement) {
      const downloadedFile = this.downloadService?.findDownloadedEpisode(item);
      const audioSource = downloadedFile
        ? this.app.vault.getResourcePath(downloadedFile)
        : item.audioUrl;
      if (audioSource) {
        this.sourceSwitch.applySource(audioSource);
        this.audioElement.src = audioSource;
        this.audioElement.load();
        this.audioElement.playbackRate = this.defaultPlaySpeed;
        this.audioElement.defaultPlaybackRate = this.defaultPlaySpeed;

        const savedProgress = this.progressTrackingEnabled
          ? (item.playbackProgress ?? this.progressData.get(item.guid))
          : undefined;
        if (savedProgress && savedProgress.position > 0) {
          this.audioElement.currentTime = savedProgress.position;
          this.updateProgressDisplay();
        }

        if (autoplay) {
          this.updatePlayButtonIcon(true);
          const audio = this.audioElement;
          void audio.play().catch((error) => {
            // Another episode took over while this one was still starting.
            if (audio !== this.audioElement) return;
            if (isStartBlocked(error)) this.updatePlayButtonIcon(false);
            else {
              this.reportPlaybackStartFailure("Failed to play audio:", error);
            }
          });
        }
      } else {
        this.sourceSwitch.applySource(null);
        this.audioElement.pause();
        this.audioElement.src = "";
        this.audioElement.load();
      }
    }
  }

  refreshTags(): void {
    if (!this.currentItem) return;
    const infoSection = this.container.querySelector<HTMLElement>(
      ".podcast-info-section",
    );
    if (!infoSection) return;

    infoSection
      .querySelectorAll(".podcast-tag-strip")
      .forEach((el) => el.remove());
    this.renderTagStrip(infoSection, this.currentItem.tags);
  }

  private renderTagStrip(
    infoSection: HTMLElement,
    tags: Array<{ name: string; color?: string }> | undefined,
  ): void {
    if (!tags || tags.length === 0) {
      return;
    }
    const tagsStrip = infoSection.createDiv({ cls: "podcast-tag-strip" });
    const maxVisibleTags = 3;
    const tagsToShow = tags.slice(0, maxVisibleTags);
    const remainingCount = tags.length - maxVisibleTags;
    const remainingTags = remainingCount > 0 ? tags.slice(maxVisibleTags) : [];

    tagsToShow.forEach((tag) => {
      const tagEl = tagsStrip.createDiv({ cls: "podcast-tag", text: tag.name });
      applyTagAppearance(tagEl, tag, this.tagAppearanceSettings);
    });

    if (remainingCount > 0) {
      const overflowTitle = remainingTags.map((t) => t.name).join("\n");
      tagsStrip.createDiv({
        cls: "podcast-tag podcast-tag-more",
        text: `+${remainingCount} more`,
        attr: { "aria-label": overflowTitle },
      });
    }
  }

  private render(): void {
    const item = this.currentItem;
    if (!item) return;
    this.sourceSwitch.clearPending();
    this.endSeekDrag?.();
    this.markerLayer?.destroy();
    this.markerLayer = null;
    this.progressWrapperEl = null;
    this.progressAreaEl = null;
    this.chapterLabelEl = null;
    this.progressFilledEl = null;
    this.sleepBandEl = null;
    this.sleepTimerMenu?.hide();
    this.stopProgressTracking();
    this.releaseAudioElement();
    this.container.empty();

    const podcastContainer = this.container.createDiv({
      cls: "rss-reader-podcast-container",
    });
    podcastContainer.setAttribute("data-podcast-theme", this.theme);
    this.playbackErrorEl = null;

    this.renderAudioElement(podcastContainer, item);

    // Two-row layout: main controls row, then progress area
    this.playerEl = podcastContainer.createDiv({
      cls: "podcast-player-main-layout",
    });

    // ROW 1: Info, Controls, and Tools
    const mainControlsRow = this.playerEl.createDiv({
      cls: "podcast-main-controls-row",
    });

    this.renderInfoSection(mainControlsRow, item);
    this.renderTransportSection(mainControlsRow);
    this.renderToolsSection(mainControlsRow);
    // Between the controls and the progress bar, so a listener who just pressed
    // play reads it without hunting down the card.
    this.playbackErrorHostEl = this.playerEl.createDiv({
      cls: "podcast-playback-error-host",
    });
    this.renderProgressArea();

    this.updateProgressDisplay();

    this.renderPlaybackError();

    this.renderEpisodeDetailsUnderProgress();

    if (this.currentItem) {
      this.queue?.render(
        this.container,
        this.currentItem,
        () => this.togglePlayback(),
        this.theme,
      );
    }

    this.playlistWindowStart = undefined;
    this.renderPlaylistSection();

    // Created last so the region sits after every element a render builds, and
    // empty: a region is announced when something is written into it, not when
    // it appears. Only a failure that happens from here speaks.
    this.playbackStatusRegion = createLiveRegion(
      podcastContainer,
      "podcast-playback-announcer rss-dashboard-visually-hidden",
    );
  }

  private renderAudioElement(
    podcastContainer: HTMLElement,
    item: FeedItem,
  ): void {
    // Initialize audio element early so UI components can reference its state
    this.audioElement = podcastContainer.createEl("audio", {
      attr: { preload: "metadata" },
    });
    if (item.audioUrl) {
      this.audioElement.src = item.audioUrl;
    }
    this.isAudioPlaying = false;
    this.audioElement.onerror = () => this.sourceSwitch.onError();
    this.audioElement.onplay = () => {
      this.isAudioPlaying = true;
      // A switch applies the play state the listener has now, not the one it
      // had when it started waiting for a slow source.
      this.sourceSwitch.setResumeIntent(true);
      this.updatePlayButtonIcon(true);
      this.startProgressTracking();
      this.updateSleepBand(true);
      this.clearPlaybackFailure();
      if (this.audioElement && this.currentItem) {
        this.clearLockScreen = showOnLockScreen(
          this.audioElement,
          this.currentItem,
        );
      }
    };
    this.audioElement.onpause = () => {
      this.isAudioPlaying = false;
      this.sourceSwitch.setResumeIntent(false);
      this.updatePlayButtonIcon(false);
      this.stopProgressTracking();
      this.saveProgress(true);
      this.queue?.notePaused();
    };
    this.audioElement.ontimeupdate = () => {
      this.updateProgressDisplay();
      this.notePlaying();
    };
    this.audioElement.onseeked = () => {
      this.updateProgressDisplay();
      this.updateSleepBand(true);
    };
    this.audioElement.onratechange = () => this.updateSleepBand(true);
    this.audioElement.onloadedmetadata = () => {
      this.sourceSwitch.onMetadata();
      if (this.pendingTimestampSeek !== null) {
        const seconds = this.pendingTimestampSeek;
        this.pendingTimestampSeek = null;
        this.seekTo(seconds);
      }
      this.updateProgressDisplay();
      this.syncChapterMarkers();
      void this.syncNoteMarkers();
      this.updateSleepBand(true);
      // A source that reports metadata can be played, so whatever went wrong
      // before this is no longer what the player is looking at.
      this.clearPlaybackFailure();
    };
    this.audioElement.onended = () => {
      this.isAudioPlaying = false;
      this.stopProgressTracking();
      this.saveProgress(true);
      // A timed timer stays active after a natural episode end, but the band
      // is a preview of unplayed audio and must not linger (AC-007).
      if (this.sleepBandEl) this.sleepBandEl.hidden = true;
      this.handleEpisodeEnd();
    };
    this.audioElement.volume = 1;
    this.audioElement.playbackRate = this.defaultPlaySpeed;
  }

  private renderInfoSection(
    mainControlsRow: HTMLElement,
    item: FeedItem,
  ): void {
    // Left: thumbnail and info
    const infoSection = mainControlsRow.createDiv({
      cls: "podcast-info-section",
    });

    const coverImageUrl =
      item.coverImage || item.image || item.itunes?.image?.href || "";
    const coverWrapper = infoSection.createDiv({
      cls: "podcast-cover-wrapper",
    });

    const coverPlaceholder = this.createCoverPlaceholder(coverWrapper);
    if (coverImageUrl && activeDocument.defaultView) {
      const image = new activeDocument.defaultView.Image();
      image.classList.add("podcast-cover");
      image.alt = item.title;
      image.onload = () => coverPlaceholder.replaceWith(image);
      image.src = coverImageUrl;
    }

    const textInfo = infoSection.createDiv({ cls: "podcast-text-info" });
    textInfo.createDiv({
      cls: "podcast-title-display",
      text: item.title,
    });
    textInfo.createDiv({
      cls: "podcast-meta-display",
      text: `${item.feedTitle}${itemAuthorText(item) ? " - " + itemAuthorText(item) : ""}`,
    });
    this.downloadStatusEl = textInfo.createDiv({
      cls: "podcast-download-status",
      // A playlist row announces this episode unless the feed has only one
      // episode (no list is drawn), so only then does this line speak up —
      // otherwise a transfer would be read out twice on every progress tick.
      attr: {
        role: "status",
        "aria-live": this.playlist.length > 1 ? "off" : "polite",
      },
    });
    this.downloadStatusIconEl = this.downloadStatusEl.createSpan({
      cls: "podcast-download-status-icon",
      attr: { "aria-hidden": "true" },
    });
    setIcon(this.downloadStatusIconEl, "check");
    this.downloadStatusTextEl = this.downloadStatusEl.createSpan({
      cls: "podcast-download-status-text",
    });
    // Keep the local-only sync caveat in the status region for screen readers.
    // The visible caveat stays the hover/focus tooltip attached below.
    this.downloadStatusCaveatEl = this.downloadStatusEl.createSpan({
      cls: "rss-dashboard-visually-hidden",
      text: LOCAL_DOWNLOAD_CAVEAT,
    });
    this.downloadStatusCaveatEl.hidden = true;
    attachLocalDownloadCaveat(this.downloadStatusTextEl, {
      hover: true,
      when: () => this.downloadStatusCarriesCaveat(),
      // The accessible name below carries the caveat, so the tooltip does not
      // also describe the control and read the sentence twice.
      describeByFocus: false,
    });
    // A re-render builds fresh nodes, so the cached state must not skip them.
    this.renderedDownloadState = null;
    this.renderDownloadStatus();

    // Tags section
    this.renderTagStrip(infoSection, item.tags);
  }

  private renderTransportSection(mainControlsRow: HTMLElement): void {
    // Center: transport controls
    const transportSection = mainControlsRow.createDiv({
      cls: "podcast-transport-section",
    });

    this.shuffleButton = createIconButton({
      parent: transportSection,
      cls: "rss-shuffle-btn clickable-icon",
      label: "Shuffle",
      icon: "shuffle",
      onClick: () => this.toggleShuffle(),
    });
    this.updateShuffleButton();

    const seekBack = () => {
      if (!this.audioElement) return;
      this.seekTo(Math.max(0, this.sourceSwitch.position() - 30));
    };
    const rewindBtn = createIconButton({
      parent: transportSection,
      cls: "rss-rewind clickable-icon",
      label: "Rewind 30 seconds",
      icon: "rotate-ccw",
      onClick: seekBack,
    });
    rewindBtn.createSpan({ cls: "seek-label", text: "30" });

    this.playButton = createIconButton({
      parent: transportSection,
      cls: "rss-play-pause clickable-icon",
      label: "Play/Pause",
      icon: "play",
      onClick: () => {
        if (this.playButton?.classList.contains("is-disabled")) return;
        this.togglePlayback();
      },
    });
    if (!this.hasAudioForCurrentItem) {
      this.playButton.addClass("is-disabled");
    }

    const seekForward = () => {
      if (!this.audioElement) return;
      this.seekTo(
        Math.min(
          this.sourceSwitch.duration() ?? Infinity,
          this.sourceSwitch.position() + 30,
        ),
      );
    };
    const forwardBtn = createIconButton({
      parent: transportSection,
      cls: "rss-forward clickable-icon",
      label: "Forward 30 seconds",
      icon: "rotate-cw",
      onClick: seekForward,
    });
    forwardBtn.createSpan({ cls: "seek-label", text: "30" });

    this.repeatButton = createIconButton({
      parent: transportSection,
      cls: "rss-repeat-btn clickable-icon",
      label: "Repeat",
      icon: "repeat",
      onClick: () => this.toggleRepeat(),
    });
  }

  private renderToolsSection(mainControlsRow: HTMLElement): void {
    // Right: tools (speed and volume)
    const toolsSection = mainControlsRow.createDiv({
      cls: "podcast-tools-section",
    });

    this.speedButtonEl = toolsSection.createEl("select", {
      cls: "rss-speed-control",
    });
    PLAY_SPEEDS.forEach((v) => {
      const option = this.speedButtonEl?.createEl("option", {
        attr: { value: v.toString() },
        text: `${v}\u00D7`,
      });
      if (option && v === this.defaultPlaySpeed) option.selected = true;
    });
    this.speedButtonEl.onchange = () => this.applySelectedPlaySpeed();

    // Sleep timer button
    let menuWasOpenOnPress = false;
    this.sleepTimerButton = createIconButton({
      parent: toolsSection,
      cls: "rss-sleep-timer-btn clickable-icon",
      label: "Sleep timer",
      icon: "moon",
      hasPopup: "menu",
      expanded: false,
      onClick: (event) => {
        const close =
          this.sleepTimerMenu || (event.detail > 0 && menuWasOpenOnPress);
        menuWasOpenOnPress = false;
        if (close) {
          this.sleepTimerMenu?.hide();
          return;
        }
        this.showSleepTimerMenu(event);
      },
    });
    this.sleepTimerButton.addEventListener("pointerdown", () => {
      // The native menu may close on outside mousedown before click reaches us.
      menuWasOpenOnPress = Boolean(this.sleepTimerMenu);
    });
    // The button holds the icon and a countdown, so the icon moves into its own
    // span that the countdown state can hide.
    this.sleepTimerIconEl = this.sleepTimerButton.createSpan({
      cls: "rss-sleep-timer-icon",
      attr: { "aria-hidden": "true" },
    });
    const moon = this.sleepTimerButton.firstElementChild;
    if (moon && moon !== this.sleepTimerIconEl) {
      this.sleepTimerIconEl.appendChild(moon);
    }
    this.sleepTimerTextEl = this.sleepTimerButton.createSpan({
      cls: "rss-sleep-timer-inline-value",
    });
    this.updateSleepTimerButtonState();

    this.renderVolumeControl(toolsSection);

    this.updateSleepTimerDisplay();
  }

  private renderVolumeControl(toolsSection: HTMLElement): void {
    this.volumeContainer = toolsSection.createDiv({
      cls: "rss-volume-control-container",
    });
    const volumeBtn = createIconButton({
      parent: this.volumeContainer,
      cls: "rss-volume clickable-icon",
      label: "Adjust volume",
      icon: "volume-2",
      onClick: (e) => {
        e.stopPropagation();
        toggleMute();
      },
    });
    const updateVolumeIcon = () => {
      if (!this.audioElement) return;
      if (this.audioElement.muted || this.audioElement.volume === 0) {
        setIcon(volumeBtn, "volume-x");
        volumeBtn.addClass("is-muted");
        if (volumeBar) volumeBar.value = "0";
      } else {
        if (this.audioElement.volume < 0.5) {
          setIcon(volumeBtn, "volume-1");
        } else {
          setIcon(volumeBtn, "volume-2");
        }
        volumeBtn.removeClass("is-muted");
        if (volumeBar)
          volumeBar.value = (this.audioElement.volume * 100).toString();
      }
    };

    const toggleMute = () => {
      if (this.audioElement) {
        if (!this.audioElement.muted && this.audioElement.volume > 0) {
          this.previousVolume = this.audioElement.volume;
          this.audioElement.muted = true;
        } else {
          this.audioElement.muted = false;
          if (this.audioElement.volume === 0) {
            this.audioElement.volume = this.previousVolume || 1;
          }
        }
        updateVolumeIcon();
      }
    };

    this.volumeSlider = this.volumeContainer.createDiv({
      cls: "rss-volume-slider",
    });
    const volumeBar = this.volumeSlider.createEl("input", {
      type: "range",
      cls: "rss-volume-bar",
    });
    volumeBar.min = "0";
    volumeBar.max = "100";
    volumeBar.value = (
      this.audioElement ? this.audioElement.volume * 100 : 100
    ).toString();
    volumeBar.oninput = () => {
      if (this.audioElement && volumeBar) {
        this.audioElement.volume = Number(volumeBar.value) / 100;
        if (this.audioElement.volume > 0) {
          this.audioElement.muted = false;
          this.previousVolume = this.audioElement.volume;
        }
        updateVolumeIcon();
      }
    };

    updateVolumeIcon();
  }

  private renderProgressArea(): void {
    if (!this.playerEl) return;
    // Row 2: progress area
    const progressArea = this.playerEl.createDiv({
      cls: "podcast-progress-area",
      attr: { role: "group" },
    });
    this.progressAreaEl = progressArea;

    const seekbarRow = progressArea.createDiv({ cls: "podcast-seekbar-row" });
    this.currentTimeEl = seekbarRow.createDiv({
      cls: "rss-current-time",
      text: "0:00",
    });

    const progressBarWrapper = seekbarRow.createDiv({
      cls: "podcast-progress-bar-wrapper",
    });
    this.progressWrapperEl = progressBarWrapper;
    this.progressBarEl = progressBarWrapper.createEl("progress", {
      cls: "podcast-progress-bar",
    });
    this.progressBarEl.value = 0;
    this.progressBarEl.max = 1;

    const track = progressBarWrapper.createDiv({
      cls: "podcast-progress-track",
    });
    this.chapterBreaks?.clear();
    this.chapterBreaks = new SeekBarChapterBreaks(track);
    this.progressFilledEl = track.createDiv({
      cls: "podcast-progress-bar-filled",
    });
    this.sleepBandEl = track.createDiv({
      cls: "podcast-sleep-band",
      attr: { "aria-hidden": "true" },
    });
    this.sleepBandEl.hidden = true;
    this.durationEl = seekbarRow.createDiv({
      cls: "rss-duration",
      text: "-0:00",
    });

    this.chapterLabelEl = progressArea.createDiv({
      cls: "podcast-chapter-label",
      attr: { "aria-live": "polite", "aria-atomic": "true" },
    });
    this.chapterLabelEl.hidden = true;
    this.renderTimestampControls(progressArea);

    this.bindSeekHandlers();
    this.syncChapterMarkers();
  }

  canCaptureTimestamp(): boolean {
    return Boolean(
      this.currentItem &&
      this.hasAudioForCurrentItem &&
      this.notes?.canCapture(this.currentItem),
    );
  }

  async captureTimestamp(): Promise<void> {
    const item = this.currentItem;
    if (!item || !this.notes || !this.canCaptureTimestamp()) return;
    const seconds = Math.floor(this.sourceSwitch.position());
    if (!Number.isSafeInteger(seconds) || seconds < 0) return;
    await this.notes.capture(item, seconds);
    if (this.currentItem === item) await this.syncNoteMarkers();
  }

  seekToTimestamp(episode: PodcastTimestampEpisode, seconds: number): boolean {
    const item = this.currentItem;
    const identity = item && this.notes?.identity(item);
    if (
      !identity ||
      !samePodcastEpisode(identity, episode) ||
      !this.hasAudioForCurrentItem
    ) {
      return false;
    }
    if (this.audioElement?.readyState) this.seekTo(seconds);
    else this.pendingTimestampSeek = seconds;
    return true;
  }

  private renderTimestampControls(progressArea: HTMLElement): void {
    const item = this.currentItem;
    if (!item || !this.hasAudioForCurrentItem || !this.notes?.identity(item))
      return;

    const actions = progressArea.createDiv({
      cls: "podcast-timestamp-actions",
    });
    this.timestampActionsEl = actions;
    if (this.canCaptureTimestamp()) {
      const captureButton = actions.createEl("button", {
        attr: { type: "button" },
      });
      setIcon(
        captureButton.createSpan({ attr: { "aria-hidden": "true" } }),
        "clock",
      );
      captureButton.createSpan({ text: "Add timestamp" });
      captureButton.addEventListener(
        "click",
        () => void this.captureTimestamp(),
      );

      this.playerEl?.addEventListener("keydown", (event) => {
        if (
          event.key.toLowerCase() !== "m" ||
          !event.shiftKey ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.repeat ||
          event.isComposing
        )
          return;
        const target = event.target;
        if (
          isDomNode(target) &&
          target.instanceOf(HTMLElement) &&
          (target.isContentEditable ||
            target.matches("input:not([type=range]), textarea, select"))
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        void this.captureTimestamp();
      });
    }

    const toggle = actions.createEl("button", {
      cls: "rss-note-marker-toggle",
      text: this.noteMarkersVisible ? "Hide notes" : "Show notes",
      attr: { type: "button", "aria-pressed": String(this.noteMarkersVisible) },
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
  }

  private async syncNoteMarkers(): Promise<void> {
    const request = ++this.noteMarkersRequest;
    const item = this.currentItem;
    const wrapper = this.progressWrapperEl;
    if (!this.noteMarkersVisible) this.clearNoteMarkers();
    if (!this.notes || !item || !wrapper) {
      this.clearNoteMarkers();
      return;
    }
    const snapshot = await this.notes.read(item);
    if (request !== this.noteMarkersRequest) return;
    this.notesFilePath = snapshot?.path ?? null;
    this.clearNoteMarkers();
    const hasMarkers = snapshot !== null && snapshot.markers.length > 0;
    this.noteMarkerToggleEl?.toggleAttribute("hidden", !hasMarkers);
    if (!hasMarkers || !this.noteMarkersVisible) return;

    const layer = new SeekBarMarkerLayer(wrapper, {
      getDuration: () => this.getFiniteDuration(),
      onSeek: (seconds) => this.seekTo(seconds),
      groupLabel: "Note markers",
      markerClass: "seek-bar-note-marker",
    });
    layer.setMarkers(
      snapshot.markers.map(({ start, description }) => {
        const time = formatChapterTime(start);
        const preview = description ? time + " — " + description : time;
        return { start, label: "Note marker, " + preview, preview };
      }),
    );
    this.noteMarkerLayer = layer;
    if (this.timestampActionsEl) {
      this.noteList.show(this.timestampActionsEl, snapshot.markers, (seconds) =>
        this.seekTo(seconds),
      );
      this.noteList.setActiveTime(this.sourceSwitch.position());
    }
  }

  private clearNoteMarkers(): void {
    this.noteMarkerLayer?.destroy();
    this.noteList.hide();
  }

  /** Seek without changing play or pause state, redrawing the sleep band now. */
  private seekTo(seconds: number): void {
    if (!this.audioElement) return;
    this.sourceSwitch.seek(seconds);
    this.updateSleepBand(true);
  }

  private bindSeekHandlers(): void {
    if (this.progressBarEl) {
      const progressBar = this.progressBarEl;
      let isDragging = false;

      const getSeekTime = (e: MouseEvent | TouchEvent) => {
        const rect = progressBar.getBoundingClientRect();
        let clientX: number;
        if (windowInstanceOf(e, MouseEvent)) {
          clientX = e.clientX;
        } else {
          const touch = e.touches[0];
          if (!touch) return 0;
          clientX = touch.clientX;
        }
        const percent = Math.max(
          0,
          Math.min(1, (clientX - rect.left) / rect.width),
        );
        const duration = this.sourceSwitch.duration();
        return duration === null ? 0 : percent * duration;
      };

      progressBar.addEventListener("click", (e) => {
        if (!this.audioElement || this.sourceSwitch.duration() === null) return;
        this.seekTo(getSeekTime(e));
      });

      progressBar.addEventListener("mousedown", (_e) => {
        if (this.sourceSwitch.duration() === null) return;
        isDragging = true;
        const moveHandler = (moveEvent: MouseEvent) => {
          if (!isDragging || !this.audioElement) return;
          if (this.sourceSwitch.duration() === null) return;
          this.seekTo(getSeekTime(moveEvent));
        };
        const upHandler = () => {
          isDragging = false;
          activeWindow.removeEventListener("mousemove", moveHandler);
          activeWindow.removeEventListener("mouseup", upHandler);
          if (this.endSeekDrag === upHandler) this.endSeekDrag = null;
        };
        this.endSeekDrag?.();
        this.endSeekDrag = upHandler;
        activeWindow.addEventListener("mousemove", moveHandler);
        activeWindow.addEventListener("mouseup", upHandler);
      });

      progressBar.addEventListener("touchstart", (_e) => {
        if (this.sourceSwitch.duration() === null) return;
        isDragging = true;
        const moveHandler = (moveEvent: TouchEvent) => {
          if (!isDragging || !this.audioElement) return;
          if (this.sourceSwitch.duration() === null) return;
          this.seekTo(getSeekTime(moveEvent));
        };
        const upHandler = () => {
          isDragging = false;
          activeWindow.removeEventListener("touchmove", moveHandler);
          activeWindow.removeEventListener("touchend", upHandler);
          if (this.endSeekDrag === upHandler) this.endSeekDrag = null;
        };
        this.endSeekDrag?.();
        this.endSeekDrag = upHandler;
        activeWindow.addEventListener("touchmove", moveHandler);
        activeWindow.addEventListener("touchend", upHandler);
      });
    }
  }

  private renderEpisodeDetailsUnderProgress(): void {
    if (!this.currentItem || !this.playerEl) return;
    renderEpisodeDetails(this.playerEl, this.currentItem, this.theme);
  }

  refreshPlaylistTags(_episodeGuid?: string): void {
    this.replacePlaylistSection();
  }

  private renderPlaylistSection(): void {
    const list = new PodcastEpisodeList(this.container, {
      episodes: this.playlist,
      activeEpisodeGuid: this.currentItem?.guid,
      theme: this.theme,
      useFirstSeenDateFallback: this.useFirstSeenDateFallback,
      isAutoplayEnabled: this.isAutoplayEnabled,
      hidesPlayed: this.hidesPlayedEpisodes,
      sortOrder: this.sortOrder,
      visibleCount: this.episodeVisibleCount,
      progressData: this.progressData,
      tagAppearanceSettings: this.tagAppearanceSettings,
      getAudioDownloadState: (episode) =>
        this.downloadService?.getAudioFileState(episode) ?? "not-downloaded",
      getAudioDownloadProgress: (episode) =>
        this.downloadService?.getDownloadProgress(episode) ?? null,
      onCancelDownloadRequested: (episode) => {
        this.downloadService?.cancelDownload(episode);
      },
      onUndoDeleteRequested: (episode) => {
        this.downloadService?.undoDeleteEpisode(episode);
      },
      onEpisodeSelected: (episode) => this.openFromPlaylist(episode),
      onHeaderRendered: (headerEl, episodes) =>
        this.queue?.attachAddAll(headerEl, episodes),
      onRowRendered: (rowEl, episode) =>
        this.queue?.attachListItem(rowEl, rowEl, episode, () =>
          this.openFromPlaylist(episode),
        ),
      onAutoplayChanged: (enabled) => {
        this.isAutoplayEnabled = enabled;
        new Notice(enabled ? "Autoplay enabled" : "Autoplay disabled");
      },
      onHidesPlayedChanged: (hidesPlayed) => {
        this.hidesPlayedEpisodes = hidesPlayed;
      },
      onSortRequested: (order) => this.sortPlaylist(order),
      onVisibleCountChanged: (count) => {
        this.episodeVisibleCount = count;
      },
    });
    this.playlistComponent = list;
    list.render();
  }

  private openFromPlaylist(episode: FeedItem): void {
    this.loadEpisode(episode, undefined, { notify: true, source: "playlist" });
  }

  private replacePlaylistSection(): void {
    this.container
      .querySelectorAll(".podcast-episode-list-section, .episode-list-empty")
      .forEach((el) => el.remove());

    this.renderPlaylistSection();
  }

  /**
   * The live status line under the episode's meta row. It reads the shared
   * download service directly, so a transfer or a queued deletion started on
   * any other surface reaches it without a re-render.
   */
  private renderDownloadStatus(): void {
    const statusEl = this.downloadStatusEl;
    const textEl = this.downloadStatusTextEl;
    const iconEl = this.downloadStatusIconEl;
    if (!statusEl || !textEl || !iconEl) return;

    const item = this.currentItem;
    const service = this.downloadService;
    const state =
      item && service ? resolvePodcastAudioViewState(service, item) : null;
    const progress = item && service ? service.getDownloadProgress(item) : null;

    if (state !== this.renderedDownloadState) {
      this.renderedDownloadState = state;
      this.renderDownloadStatusState(statusEl, textEl, iconEl, state, progress);
    }

    const label = downloadStatusLabel(state, progress);
    if (textEl.textContent !== label) textEl.setText(label);
    // The hidden caveat belongs to the states that describe local audio, and a
    // re-render of the status (not just its text) has to follow the state.
    if (this.downloadStatusCaveatEl) {
      this.downloadStatusCaveatEl.hidden = !this.downloadStatusCarriesCaveat();
    }
  }

  private renderDownloadStatusState(
    statusEl: HTMLElement,
    textEl: HTMLElement,
    iconEl: HTMLElement,
    state: PodcastAudioViewState | null,
    progress: PodcastDownloadProgress | null,
  ): void {
    // A state change rebuilds the pill (downloading → canceling, queued →
    // undone), so a keyboard user's focus moves to its replacement.
    const hadFocus =
      this.downloadStatusActionEl !== null &&
      this.downloadStatusActionEl === statusEl.ownerDocument.activeElement;
    this.downloadStatusActionEl?.remove();
    this.downloadStatusActionEl = null;

    const transfer =
      state === "downloading" || state === "canceling" || state === "saving";
    statusEl.toggleClass("is-downloaded", state === "available");
    statusEl.toggleClass("is-transfer", transfer);
    statusEl.toggleClass("is-pending", state === "deletion-pending");
    iconEl.hidden = state !== "available";
    // Keyboard reach for the local-only caveat, which only these states carry.
    if (state === "available" || state === "deletion-pending") {
      textEl.setAttribute("tabindex", "0");
    } else {
      textEl.removeAttribute("tabindex");
    }

    if (transfer) {
      const face = describePodcastAudioAction("downloading");
      this.downloadStatusActionEl = this.createDownloadStatusAction(
        face.label,
        face.icon,
        Boolean(progress && describePodcastAudioTransfer(progress).disabled),
        (service, item) => service.cancelDownload(item),
      );
    } else if (state === "deletion-pending") {
      const face = describePodcastAudioAction("deletion-pending");
      this.downloadStatusActionEl = this.createDownloadStatusAction(
        face.label,
        face.icon,
        false,
        (service, item) => service.undoDeleteEpisode(item),
      );
    }

    if (hadFocus) {
      (this.downloadStatusActionEl ?? textEl).focus({ preventScroll: true });
    }
  }

  private createDownloadStatusAction(
    label: string,
    icon: string,
    disabled: boolean,
    run: (service: PodcastDownloadService, item: FeedItem) => void,
  ): HTMLButtonElement | null {
    const statusEl = this.downloadStatusEl;
    const item = this.currentItem;
    const service = this.downloadService;
    if (!statusEl || !item || !service) return null;
    const button = statusEl.createEl("button", {
      cls: "podcast-download-status-action",
      attr: {
        type: "button",
        "aria-label": `${label} podcast download for ${item.title}`,
      },
    });
    setIcon(button, icon);
    button.createSpan({ text: label });
    if (disabled) button.setAttribute("aria-disabled", "true");
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") === "true") return;
      run(service, item);
    });
    return button;
  }

  /** Whether the local-only caveat applies to the state on screen. */
  private downloadStatusCarriesCaveat(): boolean {
    return (
      this.renderedDownloadState === "available" ||
      this.renderedDownloadState === "deletion-pending"
    );
  }

  private createCoverPlaceholder(container: HTMLElement): HTMLElement {
    const placeholder = container.createDiv({
      cls: "podcast-cover-placeholder",
    });
    placeholder.textContent = "🎧";
    return placeholder;
  }

  private toggleShuffle(): void {
    this.isShuffled = !this.isShuffled;
    if (this.isShuffled) {
      this.playlist = [...this.originalPlaylist].sort(
        () => Math.random() - 0.5,
      );
    } else {
      this.playlist = [...this.originalPlaylist];
    }
    if (this.currentItem) {
      this.currentPlaylistIndex = this.playlist.findIndex(
        (ep) => ep.guid === this.currentItem?.guid,
      );
    }
    this.playlistWindowStart = undefined;
    this.updateShuffleButton();
    this.replacePlaylistSection();
  }

  private sortPlaylist(order: "recent" | "oldest"): void {
    this.sortOrder = order;

    // Sorting logic: if recent, newest first. If oldest, oldest first.
    this.playlist.sort((a, b) => {
      const dateA = a.pubDate ? new Date(a.pubDate).getTime() : 0;
      const dateB = b.pubDate ? new Date(b.pubDate).getTime() : 0;

      if (this.sortOrder === "recent") {
        return dateB - dateA; // Descending
      } else {
        return dateA - dateB; // Ascending
      }
    });

    // Also update the original playlist so shuffle uses the new base order if toggled off
    this.originalPlaylist = [...this.playlist];

    if (this.currentItem) {
      this.currentPlaylistIndex = this.playlist.findIndex(
        (ep) => ep.guid === this.currentItem?.guid,
      );
    }

    this.playlistWindowStart = undefined;
    this.replacePlaylistSection();
  }

  private updateShuffleButton(): void {
    if (this.shuffleButton) {
      this.shuffleButton.classList.toggle("active", this.isShuffled);
    }
  }

  private toggleRepeat(): void {
    if (this.repeatButton) {
      this.repeatButton.classList.toggle("active");
    }
  }

  private playNext(): void {
    if (this.playlist.length === 0) return;

    this.currentPlaylistIndex =
      (this.currentPlaylistIndex + 1) % this.playlist.length;
    const nextEpisode = this.playlist[this.currentPlaylistIndex];
    if (nextEpisode) {
      this.loadEpisode(nextEpisode, undefined, { notify: true, source: "nav" });
    }
  }

  private playPrevious(): void {
    if (this.playlist.length === 0) return;

    this.currentPlaylistIndex =
      this.currentPlaylistIndex === 0
        ? this.playlist.length - 1
        : this.currentPlaylistIndex - 1;
    const prevEpisode = this.playlist[this.currentPlaylistIndex];
    if (prevEpisode) {
      this.loadEpisode(prevEpisode, undefined, { notify: true, source: "nav" });
    }
  }

  private notePlaying(): void {
    const { audioElement, currentItem } = this;
    if (!currentItem || !audioElement || audioElement.paused) return;
    this.queue?.notePlaying(
      currentItem,
      audioElement.currentTime,
      audioElement.playbackRate,
    );
  }

  private isEndHandledByQueue(): boolean {
    if (!this.currentItem || !this.queue) return false;
    return this.queue.handleEnded(this.currentItem, !this.stopAtEndOfEpisode);
  }

  private handleEpisodeEnd(): void {
    this.updatePlayButtonIcon(false);

    if (this.repeatButton?.classList.contains("active")) {
      if (this.audioElement) {
        this.audioElement.currentTime = 0;
        this.updatePlayButtonIcon(true);
        void this.audioElement.play().catch((error) => {
          this.reportPlaybackStartFailure("Failed to play audio:", error);
        });
      }
    } else if (!this.isEndHandledByQueue()) {
      if (this.isAutoplayEnabled) {
        if (this.playlist.length === 0) return;
        this.currentPlaylistIndex =
          (this.currentPlaylistIndex + 1) % this.playlist.length;
        const nextEpisode = this.playlist[this.currentPlaylistIndex];
        if (nextEpisode) {
          this.loadEpisode(nextEpisode, undefined, {
            notify: true,
            source: "autoplay",
            autoplay: true,
          });
        }
      }
    }

    if (this.stopAtEndOfEpisode) {
      this.pausePlayback();
      this.clearSleepTimer();
    }
  }

  private showSleepTimerMenu(event: MouseEvent): void {
    const button = this.sleepTimerButton;
    if (!button) return;
    const menu = new Menu();
    this.sleepTimerMenu = menu;
    button.setAttribute("aria-expanded", "true");
    menu.onHide(() => {
      if (this.sleepTimerMenu === menu) this.sleepTimerMenu = null;
      button.setAttribute("aria-expanded", "false");
    });

    const options = [
      { label: "Off", action: () => this.clearSleepTimer() },
      { label: "5 minutes", minutes: 5 },
      { label: "10 minutes", minutes: 10 },
      { label: "15 minutes", minutes: 15 },
      { label: "30 minutes", minutes: 30 },
      { label: "45 minutes", minutes: 45 },
      { label: "60 minutes", minutes: 60 },
      { label: "90 minutes", minutes: 90 },
      { label: "120 minutes", minutes: 120 },
      { label: "End of episode", action: () => this.setSleepTimer("end") },
    ];

    options.forEach((opt) => {
      menu.addItem((item) => {
        item.setTitle(opt.label);
        item.onClick(() => {
          if (this.sleepTimerMenu === menu) menu.hide();
          if (opt.action) opt.action();
          else if (opt.minutes) this.setSleepTimer(opt.minutes);
        });

        // Active state check
        if (
          opt.label === "Off" &&
          !this.sleepTimerEndTime &&
          !this.stopAtEndOfEpisode
        ) {
          item.setChecked(true);
        } else if (opt.label === "End of episode" && this.stopAtEndOfEpisode) {
          item.setChecked(true);
        }
      });
    });

    if (event.detail === 0) {
      // Enter or Space on the button arrives as a click with no pointer
      // position (detail 0), so open under the button
      const rect = button.getBoundingClientRect();
      menu.showAtPosition(
        { x: rect.left, y: rect.bottom },
        button.ownerDocument,
      );
    } else {
      menu.showAtMouseEvent(event);
    }
  }

  private setSleepTimer(minutes: number | "end"): void {
    this.clearSleepTimer();

    if (minutes === "end") {
      this.stopAtEndOfEpisode = true;
    } else {
      const durationMs = minutes * 60 * 1000;
      this.sleepTimerEndTime = Date.now() + durationMs;

      this.sleepTimerId = window.setInterval(() => {
        const remaining = (this.sleepTimerEndTime || 0) - Date.now();
        if (remaining <= 0) {
          this.pausePlayback();
          this.clearSleepTimer();
        } else {
          this.updateSleepTimerDisplay();
        }
      }, 1000);
    }

    this.updateSleepTimerButtonState();
    this.updateSleepTimerDisplay();
    this.updateSleepBand(true);
  }

  private clearSleepTimer(): void {
    if (this.sleepTimerId) {
      window.clearInterval(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    this.sleepTimerEndTime = null;
    this.stopAtEndOfEpisode = false;
    this.updateSleepTimerButtonState();
    this.updateSleepTimerDisplay();
    this.updateSleepBand(true);
  }

  private isSleepTimerActive(): boolean {
    return !!this.sleepTimerEndTime || this.stopAtEndOfEpisode;
  }

  private updateSleepTimerButtonState(): void {
    if (this.sleepTimerButton) {
      const isActive = this.isSleepTimerActive();
      this.sleepTimerButton.classList.toggle("is-active", isActive);
      this.sleepTimerButton.classList.toggle("has-countdown", isActive);
    }
  }

  private updateSleepTimerDisplay(): void {
    if (!this.sleepTimerButton || !this.sleepTimerTextEl) return;

    if (this.stopAtEndOfEpisode) {
      this.sleepTimerTextEl.textContent = "End of ep";
      this.sleepTimerButton.setAttribute(
        "aria-label",
        "Sleep timer: end of episode",
      );
    } else if (this.sleepTimerEndTime) {
      const remainingSecs = Math.max(
        0,
        Math.floor((this.sleepTimerEndTime - Date.now()) / 1000),
      );
      const remaining = this.formatTime(remainingSecs);
      this.sleepTimerTextEl.textContent = remaining;
      this.sleepTimerButton.setAttribute(
        "aria-label",
        `Sleep timer: ${remaining}`,
      );
    } else {
      this.sleepTimerTextEl.empty();
      this.sleepTimerButton.setAttribute("aria-label", "Sleep timer");
    }
  }

  /**
   * Draw the sleep timer band from the playhead to the projected stop
   * (DEC-002). The countdown stays wall-clock; playback speed only scales the
   * media-time preview. A paused player keeps the band it last drew until
   * play, seek, or a speed change asks for a fresh projection
   * (AC-003, AC-004).
   */
  private updateSleepBand(force = false): void {
    const band = this.sleepBandEl;
    if (!band) return;

    if (!this.sleepTimerBandEnabled) {
      band.hidden = true;
      return;
    }

    const duration = this.sourceSwitch.duration();
    if (!this.isSleepTimerActive() || duration === null) {
      band.hidden = true;
      return;
    }
    if (!force && !this.isAudioPlaying && !band.hidden) return;

    const currentTime = Math.min(
      Math.max(this.sourceSwitch.position(), 0),
      duration,
    );
    let projectedEnd = duration;
    if (this.sleepTimerEndTime) {
      const remainingMs = Math.max(0, this.sleepTimerEndTime - Date.now());
      const rate = this.audioElement?.playbackRate ?? 1;
      const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
      projectedEnd = currentTime + (remainingMs / 1000) * safeRate;
    }
    const end = Math.min(duration, Math.max(currentTime, projectedEnd));
    const percent = (seconds: number) =>
      `${Number(((seconds / duration) * 100).toFixed(4))}%`;

    band.style.setProperty("--sleep-band-start", percent(currentTime));
    band.style.setProperty("--sleep-band-end", percent(end));
    band.hidden = false;
  }

  private togglePlayback(): void {
    if (!this.audioElement) return;
    if (!this.currentItem?.audioUrl) return;

    // The element has already paused itself while it waits for a switched-in
    // source, so the player's own state is what the button reflects.
    if (this.isAudioPlaying) {
      this.pausePlayback();
      return;
    }

    const audio = this.audioElement;
    void audio.play().catch((error) => {
      if (audio !== this.audioElement) return;
      this.reportPlaybackStartFailure("Failed to play audio:", error);
    });
  }

  /**
   * Pauses playback, keeping the intent in the player. A source switch in
   * flight must not resume afterwards, and `pause()` on the element cannot say
   * so: it is already paused while the new source opens, and pausing a paused
   * element fires no event.
   */
  private pausePlayback(): void {
    if (!this.audioElement) return;
    this.sourceSwitch.setResumeIntent(false);
    this.isAudioPlaying = false;
    this.updatePlayButtonIcon(false);
    this.stopProgressTracking();
    this.saveProgress(true);
    this.audioElement.pause();
  }

  /**
   * Applies the speed the user picked and reports it so the owning view can
   * remember it. A value outside the control's options is ignored: an
   * unmatched selection reads back as an empty string, which `Number` would
   * otherwise turn into 0.
   */
  private applySelectedPlaySpeed(): void {
    if (!this.audioElement || !this.speedButtonEl) return;
    const newSpeed = Number((this.speedButtonEl as HTMLSelectElement).value);
    if (!PLAY_SPEEDS.includes(newSpeed)) return;
    this.audioElement.playbackRate = newSpeed;
    this.defaultPlaySpeed = newSpeed;
    this.onPlaySpeedChange?.(newSpeed);
    this.updateSleepBand(true);
  }

  private cyclePlaybackSpeed(): void {
    if (!this.audioElement || !this.speedButtonEl) return;

    const speeds = [1.0, 1.25, 1.5, 1.75, 2.0, 0.75];
    const currentSpeed = this.audioElement.playbackRate;

    let nextIndex = speeds.findIndex((speed) => speed === currentSpeed) + 1;
    if (nextIndex >= speeds.length) nextIndex = 0;

    const nextSpeed = speeds[nextIndex] ?? 1;
    this.audioElement.playbackRate = nextSpeed;
    this.speedButtonEl.textContent = `${nextSpeed.toFixed(2)}x`;
    this.updateSleepBand(true);
  }

  private startProgressTracking(): void {
    if (!this.progressTrackingEnabled) {
      return;
    }

    if (this.progressInterval) {
      window.clearInterval(this.progressInterval);
    }

    this.progressInterval = window.setInterval(() => {
      this.updateProgressDisplay();

      if (this.audioElement && this.currentItem) {
        this.saveProgress();
      }
    }, 1000);
  }

  private stopProgressTracking(): void {
    if (this.progressInterval) {
      window.clearInterval(this.progressInterval);
      this.progressInterval = null;
    }
  }

  /**
   * Rebuild the chapter markers for the current audio duration (AC-005,
   * AC-011). Markers are dropped while the duration is unknown: a percentage
   * needs a finite length. The setting and the command both land here.
   */
  private syncChapterMarkers(): void {
    this.markerLayer?.destroy();
    this.markerLayer = null;
    this.chapterBreaks?.clear();
    this.progressAreaEl?.removeAttribute("aria-label");
    if (this.chapterLabelEl) {
      this.chapterLabelEl.textContent = "";
      this.chapterLabelEl.hidden = true;
    }
    if (
      !this.chapterMarkersEnabled ||
      !this.progressWrapperEl ||
      !this.progressAreaEl
    ) {
      return;
    }

    const duration = this.getFiniteDuration();
    if (duration === null) return;

    // Parse again with the duration so a timestamp at or past the end is
    // dropped (DEC-005); the pre-metadata parse ran without it.
    this.chapters = parsePodcastChapters(this.currentNotesHtml, duration);
    if (this.chapters.length === 0) return;

    const layer = new SeekBarMarkerLayer(this.progressWrapperEl, {
      getDuration: () => this.getFiniteDuration(),
      onSeek: (start) => this.seekToChapter(start),
      groupLabel: "Chapters",
      markerClass: "seek-bar-chapter-marker",
    });
    layer.setMarkers(
      this.chapters.map((chapter, index) => {
        const detail = this.chapterLength(index, duration);
        const time = formatChapterTime(chapter.start);
        const shortTitle = shortenChapterTitle(chapter.title);
        return {
          start: chapter.start,
          label: `Chapter ${index + 1}, ${time}, ${chapter.title} (${detail})`,
          preview: `${time} — ${shortTitle} (${detail})`,
        };
      }),
    );
    this.markerLayer = layer;
    this.chapterBreaks?.setChapters(
      this.chapters.map((chapter) => chapter.start),
      duration,
    );
    this.updateChapterState();
  }

  /** Length of one chapter: the next start, or the media duration at the end. */
  private chapterLength(index: number, duration: number): string {
    const chapter = this.chapters[index];
    if (!chapter) return "";
    const end = this.chapters[index + 1]?.start ?? duration;
    return formatChapterTime(Math.max(0, end - chapter.start));
  }

  /** The chapter containing `seconds`, or -1 before the first one. */
  private chapterIndexAt(seconds: number): number {
    let current = -1;
    for (let index = 0; index < this.chapters.length; index += 1) {
      const chapter = this.chapters[index];
      if (chapter && chapter.start <= seconds) current = index;
      else break;
    }
    return current;
  }

  /**
   * Dim passed markers and move the one-line current-chapter label
   * (AC-008, AC-009). The label is also the progress area's accessible name.
   */
  private updateChapterState(): void {
    const seconds = this.sourceSwitch.position();
    this.markerLayer?.setActiveTime(seconds);
    this.noteList.setActiveTime(seconds);
    const label = this.chapterLabelEl;
    if (!label || !this.markerLayer) return;

    const index = this.chapterIndexAt(seconds);
    const chapter = index >= 0 ? this.chapters[index] : this.chapters[0];
    if (!chapter) return;
    const shortTitle = shortenChapterTitle(chapter.title);
    if (label.textContent !== shortTitle) label.textContent = shortTitle;
    label.hidden = false;
    // DEC-009: the visible label is also the progress area's accessible name.
    if (this.progressAreaEl?.getAttribute("aria-label") !== shortTitle) {
      this.progressAreaEl?.setAttribute("aria-label", shortTitle);
    }
  }

  /** Seek to a chapter without changing play or pause state (DEC-006). */
  private seekToChapter(start: number): void {
    this.seekTo(start);
  }

  /** Apply the persisted setting to an open player at once (AC-011, AC-012). */
  setChapterMarkersEnabled(enabled: boolean): void {
    this.chapterMarkersEnabled = enabled;
    this.syncChapterMarkers();
  }

  /** Apply the sleep timer band setting to an open player at once (AC-003). */
  setSleepTimerBandEnabled(enabled: boolean): void {
    this.sleepTimerBandEnabled = enabled;
    // Disabling hides the band; enabling redraws it from the current timer.
    this.updateSleepBand(true);
  }

  private updateProgressDisplay(): void {
    if (!this.audioElement) return;
    this.sourceSwitch.recordElementPosition();
    const position = this.sourceSwitch.position();
    const currentTime = this.formatTime(position);
    if (this.currentTimeEl) {
      this.currentTimeEl.textContent = currentTime;
    }
    // Live streams and media of unknown length report Infinity (or NaN before
    // metadata loads). Show the neutral initial state instead of formatting or
    // assigning a non-finite value, which throws on <progress>.max.
    const mediaDuration = this.sourceSwitch.duration();
    const hasDuration = mediaDuration !== null;
    const percent = hasDuration ? (position / mediaDuration) * 100 : 0;

    if (this.durationEl) {
      this.durationEl.textContent = hasDuration
        ? this.formatTime(mediaDuration)
        : "-0:00";
    }

    if (this.progressBarEl) {
      this.progressBarEl.value = hasDuration ? position : 0;
      this.progressBarEl.max = hasDuration ? mediaDuration : 1;
    }

    if (this.progressFilledEl) {
      this.progressFilledEl.style.setProperty(
        "--progress-percent",
        `${percent}%`,
      );
    }

    this.updateSleepBand();
    this.updateChapterState();
  }

  /** Audio duration when known and finite (> 0); null for NaN, 0 or Infinity. */
  private getFiniteDuration(): number | null {
    const duration = this.audioElement?.duration;
    return duration !== undefined && Number.isFinite(duration) && duration > 0
      ? duration
      : null;
  }

  private formatTime(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  }

  private updatePlayButtonIcon(isPlaying: boolean): void {
    if (!this.playButton) return;

    setIcon(this.playButton, isPlaying ? "pause" : "play");
  }

  private saveProgress(flush = false): void {
    if (!this.progressTrackingEnabled) return;
    if (!this.audioElement || !this.currentItem) return;

    if (this.audioElement.currentTime < 3) return;

    const duration = this.getFiniteDuration();
    if (duration !== null && this.audioElement.currentTime > duration - 3) {
      return;
    }

    this.progressData.set(this.currentItem.guid, {
      position: this.audioElement.currentTime,
      duration: duration ?? 0,
    });

    if (this.onPlaybackProgress) {
      this.onPlaybackProgress(
        this.currentItem,
        this.audioElement.currentTime,
        duration ?? 0,
        flush,
      );
    }
  }

  updateTheme(theme: string): void {
    this.theme = theme;
    const themedElements = this.container.querySelectorAll(
      "[data-podcast-theme]",
    );
    themedElements.forEach((el) => {
      el.setAttribute("data-podcast-theme", theme);
    });
  }

  destroy(): void {
    this.sleepTimerMenu?.hide();
    this.sourceSwitch.dispose();
    this.unsubscribePodcastDownloads?.();
    this.unsubscribePodcastDownloads = undefined;
    this.stopWatchingNotes?.();
    this.stopWatchingNotes = undefined;
    this.noteMarkersRequest++;
    this.noteMarkerLayer?.destroy();
    this.playlistComponent = null;
    this.downloadStatusEl = null;
    this.downloadStatusIconEl = null;
    this.downloadStatusTextEl = null;
    this.downloadStatusCaveatEl = null;
    this.downloadStatusActionEl = null;
    this.renderedDownloadState = null;
    this.playbackErrorHostEl = null;
    this.playbackErrorEl = null;
    this.playbackStatusRegion = null;
    this.playbackError = null;
    this.playbackErrorSource = null;
    this.endSeekDrag?.();
    this.stopProgressTracking();
    this.clearSleepTimer();
    this.markerLayer?.destroy();
    this.markerLayer = null;
    this.chapterBreaks?.clear();
    this.chapterBreaks = null;
    this.sleepBandEl = null;

    this.saveProgress(true);
    this.releaseAudioElement();
  }

  /**
   * Lets go of the audio element. The browser reports its pause only later,
   * which must not reach the episode that plays by then (#2295).
   */
  private releaseAudioElement(): void {
    const audio = this.audioElement;
    if (!audio) return;
    this.audioElement = null;
    this.clearLockScreen?.();
    audio.onerror = null;
    audio.onplay = null;
    audio.onpause = null;
    audio.onended = null;
    audio.onseeked = null;
    audio.onratechange = null;
    audio.onloadedmetadata = null;
    audio.ontimeupdate = null;
    audio.pause();
    audio.src = "";
    audio.remove();
  }
}
