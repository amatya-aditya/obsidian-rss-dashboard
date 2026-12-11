import type { TFile } from "obsidian";
import type { FeedItem } from "../types/types";

/**
 * How long a switched-in source gets to report its metadata before the player
 * stops waiting for it. A local file opens in milliseconds; the window is only
 * there so an unreadable copy cannot strand playback.
 */
const SOURCE_SWITCH_TIMEOUT_MS = 5000;

/** A source the player handed the element that will not play, and why it tried. */
interface AudioSourceFailure {
  /** The URL that failed, or null when the element held none. */
  source: string | null;
  /** Where playback had reached, restored once a working source is ready. */
  position: number;
  /** The length the player shows while the new source reports its own. */
  duration: number | null;
  /** Whether the listener was playing, so playback resumes only for them. */
  resume: boolean;
  /** Whether this attempt is already a fallback, so it cannot fall back again. */
  isFallback: boolean;
}

/** A source the player has handed the element but not yet played from. */
interface PendingSourceSwitch extends AudioSourceFailure {
  /** The URL now on the element. */
  source: string;
  timeoutId: number;
}

/** What the source switch needs from the player that owns the audio element. */
export interface PodcastSourceSwitchDeps {
  /** The episode on screen. */
  getItem(): FeedItem | null;
  /** The element the switch points at sources. */
  getAudio(): HTMLAudioElement | null;
  /** The stored copy of an episode, when the device has one. */
  getStoredFile(item: FeedItem): TFile | null;
  /** The path the element plays a vault file from. */
  getResourcePath(file: TFile): string;
  /** The speed a switched-in source should play at. */
  playbackSpeed(): number;
  /** Whether the listener is playing, so a switch resumes only for them. */
  isPlaying(): boolean;
  /** A refused resume: the player reports it the same way a failed play is. */
  onResumeRejected(error: unknown): void;
  /** Playback stopped with no source left to try. */
  onFailure(source: string | null): void;
  /** Redraws the position and length on screen. */
  repaint(): void;
}

/**
 * The podcast player's source-switch state machine: which URL the element
 * holds, where playback had reached, and what is still waiting for a
 * switched-in source to open. It keeps the listener's place and play state
 * across a switch between the publisher URL and the stored copy (ADR 0049),
 * and falls back once when a stored copy will not play.
 *
 * It owns no DOM and no player state beyond that: the player supplies the
 * episode, the element and the play state, and hears back through the deps, so
 * the two cannot disagree about what is on screen.
 */
export class PodcastSourceSwitch {
  /** The URL last handed to the audio element, to avoid re-loading it. */
  private appliedAudioSource: string | null = null;
  /**
   * Where playback had reached, in the switch rather than the element: a
   * failing source empties the element exactly when the position is needed.
   */
  private lastKnownPosition = 0;
  /** The source switch waiting for the new source to report its metadata. */
  private pendingSourceSwitch: PendingSourceSwitch | null = null;

  constructor(private readonly deps: PodcastSourceSwitchDeps) {}

  /**
   * Starts an episode fresh: nothing is in flight and there is no kept place.
   * The player calls this when it loads an episode and when it re-renders.
   */
  reset(_item: FeedItem | null): void {
    this.finishSourceSwitch();
    this.lastKnownPosition = 0;
  }

  /**
   * Clears a switch in flight without touching the kept position. The player
   * calls this when it re-renders, where the original `render()` only called
   * `finishSourceSwitch()` and must not lose the listener's place.
   */
  clearPending(): void {
    this.finishSourceSwitch();
  }

  /** Records the source the player itself just handed the element. */
  applySource(source: string | null): void {
    this.appliedAudioSource = source;
  }

  /**
   * The source the element holds. The player reads it to name the source its
   * own failed play reports, since only the switch knows which one it is.
   */
  appliedSource(): string | null {
    return this.appliedAudioSource;
  }

  /**
   * Re-points the audio element when the source for the loaded episode changed
   * underneath it — a download that completed mid-episode, or a stored file
   * that went away. The position and play state are kept in the switch rather
   * than read back from the element, because `load()` empties the one it
   * replaces. They come back when the new source reports its metadata, so a
   * listener stops streaming the moment the local copy exists instead of
   * having to reselect the episode.
   */
  sync(): void {
    const item = this.deps.getItem();
    const audio = this.deps.getAudio();
    if (!item || !audio) return;

    const downloadedFile = this.deps.getStoredFile(item);
    const source = downloadedFile
      ? this.deps.getResourcePath(downloadedFile)
      : item.audioUrl;
    if (!source || source === this.appliedAudioSource) return;

    this.pointAudioElementAt(source, {
      position: this.position(),
      duration: this.duration(),
      resume: this.deps.isPlaying(),
      isFallback: false,
    });
  }

  /**
   * Hands the element a new source and keeps the listener's place until that
   * source can play it. `load()` forgets the position on a real element, and a
   * seek before the new source has metadata does not hold, so the switch waits
   * for `loadedmetadata` (or a timeout) before restoring anything.
   */
  private pointAudioElementAt(
    source: string,
    options: {
      position: number;
      duration: number | null;
      resume: boolean;
      isFallback: boolean;
    },
  ): void {
    const audio = this.deps.getAudio();
    if (!audio) return;

    this.finishSourceSwitch();
    this.appliedAudioSource = source;
    audio.src = source;
    audio.load();
    audio.playbackRate = this.deps.playbackSpeed();
    audio.defaultPlaybackRate = this.deps.playbackSpeed();

    const timeoutId = window.setTimeout(() => {
      this.onTimeout(source);
    }, SOURCE_SWITCH_TIMEOUT_MS);
    this.pendingSourceSwitch = { source, ...options, timeoutId };
    // Paint the position the listener left, not the emptied element's start.
    this.deps.repaint();
  }

  /** Applies the kept position now that the switched-in source can honour it. */
  onMetadata(): void {
    const pending = this.pendingSourceSwitch;
    const audio = this.deps.getAudio();
    if (!pending || !audio) return;

    this.finishSourceSwitch();
    if (pending.position > 0) audio.currentTime = pending.position;
    this.lastKnownPosition = audio.currentTime;
    this.deps.repaint();
    if (pending.resume) {
      // Resuming now is what makes the switch inaudible: the element already
      // holds the right source at the right spot.
      void audio.play().catch((error) => {
        // A refused resume leaves the player's play state true until the
        // listener presses play again, even though nothing is playing: a known
        // cosmetic gap, not a defect this switch can undo.
        // BUG: pinned, see #1963
        this.deps.onResumeRejected(error);
      });
    }
  }

  onTimeout(source: string): void {
    const pending = this.pendingSourceSwitch;
    if (pending?.source !== source) return;

    if (!this.canFallBackFrom(pending)) {
      // Nothing else to try. Keep the switch rather than dropping it, so a
      // source that opens late still restores the place and the play state —
      // the guard stops waiting, it does not break the promise.
      window.clearTimeout(pending.timeoutId);
      pending.timeoutId = 0;
      // A source that is merely slow still logs once here before it opens: a
      // known cosmetic gap, visible in the console and nowhere else.
      // BUG: pinned, see #1964
      console.error(
        `[RSS Dashboard] The podcast audio source has not opened yet: ${source}`,
      );
      // Deliberately silent: this source may still open, and a slow host is not
      // a failure until an attempt to play it is refused. That refusal reports.
      return;
    }

    this.handleAudioSourceFailure(
      pending,
      "The podcast audio source did not open",
    );
  }

  /**
   * A source the element cannot open. A switch that never became playable falls
   * back before it disturbs anything; a stored copy that turns unreadable while
   * it plays falls back from the last position the listener heard.
   */
  onError(): void {
    const pending = this.pendingSourceSwitch;
    if (pending) {
      this.handleAudioSourceFailure(
        pending,
        "Could not play the podcast audio source",
      );
      return;
    }

    // An episode with no audio URL points the element at nothing on purpose;
    // the player already says so, and an empty source is not a source failure.
    if (!this.appliedAudioSource) return;

    const failedSource = this.appliedAudioSource;
    this.handleAudioSourceFailure(
      {
        source: failedSource,
        // A failed source has already emptied the element, so the place comes
        // from what the switch last heard, not from the element's 0.
        position: Math.max(this.lastKnownPosition, this.position()),
        duration: this.duration(),
        resume: this.deps.isPlaying(),
        isFallback:
          !!failedSource && failedSource === this.deps.getItem()?.audioUrl,
      },
      "Could not play the podcast audio source",
    );
  }

  /** Whether there is another source left to try after this one failed. */
  private canFallBackFrom(failure: AudioSourceFailure): boolean {
    const publisherUrl = this.deps.getItem()?.audioUrl;
    return (
      !failure.isFallback && !!publisherUrl && publisherUrl !== failure.source
    );
  }

  /**
   * Sends playback back to the publisher URL when a stored copy cannot play,
   * keeping the place and the play state. A fallback that fails too is the end
   * of the road: the element stays where it is rather than looping.
   */
  private handleAudioSourceFailure(
    failure: AudioSourceFailure,
    reason: string,
  ): void {
    this.finishSourceSwitch();
    console.error(
      `[RSS Dashboard] ${reason}: ${failure.source ?? "no source"}`,
    );

    const publisherUrl = this.deps.getItem()?.audioUrl;
    if (!this.canFallBackFrom(failure) || !publisherUrl) {
      this.lastKnownPosition = Math.max(
        this.lastKnownPosition,
        failure.position,
      );
      this.deps.repaint();
      this.deps.onFailure(failure.source);
      return;
    }

    this.pointAudioElementAt(publisherUrl, {
      position: failure.position,
      duration: failure.duration,
      resume: failure.resume,
      isFallback: true,
    });
  }

  /** Stops waiting for a switched-in source, whatever the outcome. */
  private finishSourceSwitch(): void {
    if (!this.pendingSourceSwitch) return;
    if (this.pendingSourceSwitch.timeoutId !== 0) {
      window.clearTimeout(this.pendingSourceSwitch.timeoutId);
    }
    this.pendingSourceSwitch = null;
  }

  /** The position on screen: held across a switch while the element is empty. */
  position(): number {
    if (this.pendingSourceSwitch) return this.pendingSourceSwitch.position;
    if (this.elementReportsPosition())
      return this.deps.getAudio()?.currentTime ?? 0;
    // A source that failed emptied the element; show where the listener was.
    return this.lastKnownPosition;
  }

  /** Whether the element still knows where it is: an emptied one does not. */
  private elementReportsPosition(): boolean {
    if (!this.deps.getAudio()) return false;
    return (
      this.getFiniteDuration() !== null ||
      (this.deps.getAudio()?.currentTime ?? 0) > 0
    );
  }

  /** The length on screen: held across a switch like the position. */
  duration(): number | null {
    if (this.pendingSourceSwitch) return this.pendingSourceSwitch.duration;
    return this.getFiniteDuration();
  }

  /** Audio duration when known and finite (> 0); null for NaN, 0 or Infinity. */
  private getFiniteDuration(): number | null {
    const duration = this.deps.getAudio()?.duration;
    return duration !== undefined && Number.isFinite(duration) && duration > 0
      ? duration
      : null;
  }

  /**
   * Remembers where playback had reached while the element still knows.
   * Nothing is worth remembering while a switch is in flight, or from an
   * element that has already been emptied: it would record the start.
   */
  recordElementPosition(): void {
    const audio = this.deps.getAudio();
    if (!audio) return;
    if (!this.pendingSourceSwitch && this.elementReportsPosition()) {
      this.lastKnownPosition = audio.currentTime;
    }
  }

  /**
   * Seeks, or holds the seek until a switch in flight opens its source. A
   * paused player keeps its play state: the caller redraws the sleep band.
   */
  seek(seconds: number): void {
    const audio = this.deps.getAudio();
    if (!audio) return;
    const pending = this.pendingSourceSwitch;
    if (pending) {
      // The element has no source to seek yet, so the switch applies the seek
      // when the new source opens. Dropping it would lose the listener's jump.
      pending.position = seconds;
    } else {
      audio.currentTime = seconds;
    }
    this.deps.repaint();
  }

  /** Keeps the listener's play intent for a switch that is still in flight. */
  setResumeIntent(resume: boolean): void {
    if (this.pendingSourceSwitch) this.pendingSourceSwitch.resume = resume;
  }

  /** Stops waiting for a switched-in source and forgets the applied one. */
  dispose(): void {
    this.finishSourceSwitch();
    this.appliedAudioSource = null;
  }
}
