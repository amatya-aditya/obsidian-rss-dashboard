import type {
  PodcastAudioFileState,
  PodcastDownloadService,
} from "../services/podcast-download-service";
import type { PodcastDownloadProgress } from "../services/podcast-download-transfer";
import type { FeedItem } from "../types/types";
import { formatBytes } from "../utils/format-bytes";

/**
 * The one sentence every surface uses to say that local audio is local. The
 * row, the player status line and the dashboard controls all read it, so the
 * caveat #1911 requires cannot drift between them.
 */
export const LOCAL_DOWNLOAD_CAVEAT =
  "Downloaded audio is stored on this device and may not sync to other devices.";

/**
 * What a podcast episode's local audio looks like to the UI. `null` from
 * {@link resolvePodcastAudioViewState} means there is nothing to offer: no
 * audio URL and no saved file.
 */
export type PodcastAudioViewState =
  | "not-downloaded"
  | "downloading"
  | "canceling"
  | "saving"
  | "available"
  | "deletion-pending";

export type PodcastAudioButtonAction =
  "download" | "cancel" | "delete" | "undo";

/**
 * Whether two items name the same episode for download state. The service keys
 * a transfer by feed URL and guid (or link), so a guid alone is not an identity:
 * two shows may reuse one.
 */
export function isSamePodcastEpisode(
  first: FeedItem | null | undefined,
  second: FeedItem | null | undefined,
): boolean {
  if (!first || !second) return false;
  return (
    first.feedUrl === second.feedUrl &&
    (first.guid || first.link) === (second.guid || second.link)
  );
}

/** Reads the live state from the one download service every surface shares. */
export function resolvePodcastAudioViewState(
  service: PodcastDownloadService,
  episode: FeedItem,
): PodcastAudioViewState | null {
  const progress = service.getDownloadProgress(episode);
  if (progress?.canceling) return "canceling";
  if (progress?.saving) return "saving";
  if (progress) return "downloading";

  const fileState: PodcastAudioFileState = service.getAudioFileState(episode);
  if (
    fileState === "not-downloaded" &&
    !episode.audioUrl &&
    !episode.enclosure?.url
  ) {
    return null;
  }
  return fileState;
}

export interface PodcastAudioTransferText {
  /** Visible text beside the progress, e.g. `Downloading 42%`. */
  label: string;
  /** Whole-number percentage, or null while the total size is unknown. */
  percent: number | null;
  /** True while the transfer can no longer be canceled. */
  disabled: boolean;
}

/**
 * The transfer wording shared by the playlist row and the player status line.
 * An unknown total shows received bytes rather than claiming a fake percentage.
 */
export function describePodcastAudioTransfer(
  progress: PodcastDownloadProgress,
): PodcastAudioTransferText {
  const percent = progress.totalBytes
    ? Math.min(
        100,
        Math.floor((progress.bytesWritten / progress.totalBytes) * 100),
      )
    : null;
  const disabled = Boolean(progress.canceling || progress.saving);
  const received = formatBytes(progress.bytesWritten);
  const label = progress.canceling
    ? "Canceling…"
    : progress.saving
      ? "Saving…"
      : percent === null
        ? received
          ? `Downloading ${received}`
          : "Downloading…"
        : `Downloading ${percent}%`;
  return { label, percent, disabled };
}

export interface PodcastAudioAction {
  /** Short label for a button that shows text beside its icon. */
  label: string;
  /** Menu entry title; also the accessible name of an icon-only control. */
  title: string;
  icon: string;
  destructive: boolean;
}

/**
 * The action a state offers, for a labeled button or a menu entry. Transfer
 * states own no action here: the row and the player show Cancel separately.
 */
export function describePodcastAudioAction(
  state: PodcastAudioViewState,
  readOnlyStorage = false,
): PodcastAudioAction {
  switch (state) {
    case "available":
      return {
        label: "Delete",
        title: "Delete podcast download",
        icon: "trash-2",
        destructive: true,
      };
    case "deletion-pending":
      if (readOnlyStorage) {
        return {
          label: "Paused",
          title: "Podcast deletion paused while storage is read-only",
          icon: "pause",
          destructive: false,
        };
      }
      return {
        label: "Undo",
        title: "Undo delete",
        icon: "rotate-ccw",
        destructive: false,
      };
    case "downloading":
      return {
        label: "Cancel",
        title: "Cancel download",
        icon: "x",
        destructive: false,
      };
    case "not-downloaded":
      return {
        label: "Download",
        title: "Download podcast audio",
        icon: "download",
        destructive: false,
      };
    case "canceling":
      return {
        label: "Cancel",
        title: "Canceling download…",
        icon: "x",
        destructive: false,
      };
    case "saving":
      return {
        label: "Save",
        title: "Saving podcast audio…",
        icon: "save",
        destructive: false,
      };
  }
}

/**
 * The action a state's control runs. This is the one state→action table; menus,
 * icon buttons and the player all read it instead of their own copy.
 */
export function podcastAudioButtonAction(
  state: PodcastAudioViewState,
): PodcastAudioButtonAction | null {
  switch (state) {
    case "not-downloaded":
      return "download";
    case "downloading":
      return "cancel";
    case "available":
      return "delete";
    case "deletion-pending":
      return "undo";
    case "canceling":
    case "saving":
      return null;
  }
}

/** Runs an action against the one shared download service. */
export function runPodcastAudioButtonAction(
  service: PodcastDownloadService,
  episode: FeedItem,
  action: PodcastAudioButtonAction,
): void {
  switch (action) {
    case "download":
      void service.downloadEpisode(episode);
      return;
    case "cancel":
      service.cancelDownload(episode);
      return;
    case "delete":
      void service.queueDeleteEpisode(episode);
      return;
    case "undo":
      service.undoDeleteEpisode(episode);
      return;
  }
}

export interface PodcastAudioCaveatOptions {
  /** Reveal the caveat on pointer hover as well as on keyboard focus. */
  hover?: boolean;
  /** False suppresses the caveat for the state currently on screen. */
  when?: () => boolean;
  /**
   * False leaves `aria-describedby` alone, for a control whose own accessible
   * name already carries the caveat and would otherwise read it twice.
   */
  describeByFocus?: boolean;
}

const CAVEAT_ANCHOR_ATTRIBUTE = "data-rss-podcast-download-caveat";
let caveatId = 0;

/**
 * Attaches the local-only caveat to `anchor` as an `aria-describedby` tooltip,
 * the pattern the episode row already used. Focus shows it, Escape dismisses
 * it, and the tooltip is removed when the anchor leaves the DOM.
 */
export function attachLocalDownloadCaveat(
  anchor: HTMLElement,
  options: PodcastAudioCaveatOptions = {},
): void {
  const ownerDocument = anchor.ownerDocument;
  const ownerWindow = ownerDocument.defaultView;
  if (!ownerWindow) return;

  // A row refreshes its action on every download notification, so attaching
  // again would stack duplicate listeners on the same surviving anchor.
  if (anchor.hasAttribute(CAVEAT_ANCHOR_ATTRIBUTE)) return;
  anchor.setAttribute(CAVEAT_ANCHOR_ATTRIBUTE, "");

  const id = `rss-podcast-download-caveat-${++caveatId}`;
  const tooltip = ownerDocument.win.createDiv({
    cls: "rss-reader-podcast-container rss-podcast-download-caveat",
    text: LOCAL_DOWNLOAD_CAVEAT,
    attr: { id, role: "tooltip" },
  });
  let isFocused = false;
  let dismissed = false;
  let cleanupObserver: MutationObserver | null = null;

  const hide = () => {
    cleanupObserver?.disconnect();
    cleanupObserver = null;
    tooltip.remove();
    anchor.removeAttribute("aria-describedby");
  };
  const position = () => {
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
    if (dismissed || !anchor.isConnected) return;
    if (options.when && !options.when()) return;
    if (!tooltip.isConnected) {
      ownerDocument.body.appendChild(tooltip);
      cleanupObserver = new ownerWindow.MutationObserver(() => {
        if (!anchor.isConnected) hide();
      });
      cleanupObserver.observe(ownerDocument.body, {
        childList: true,
        subtree: true,
      });
    }
    position();
    if (isFocused && options.describeByFocus !== false) {
      anchor.setAttribute("aria-describedby", id);
    }
  };

  anchor.addEventListener("focus", () => {
    isFocused = true;
    show();
  });
  anchor.addEventListener("blur", () => {
    isFocused = false;
    hide();
    dismissed = false;
  });
  anchor.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !tooltip.isConnected) return;
    dismissed = true;
    hide();
  });
  if (options.hover) {
    anchor.addEventListener("mouseenter", show);
    anchor.addEventListener("mouseleave", () => {
      if (isFocused) return;
      hide();
    });
  }
}
