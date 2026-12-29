/**
 * Live playback events from the YouTube player inside Obsidian's embed host.
 *
 * The host (`releases.obsidian.md/youtube`) nests the nocookie player in its
 * own iframe, so the player is a grandchild of the plugin's window. A
 * cross-origin window still exposes `frames` and `postMessage`, so the plugin
 * sends the IFrame API's `listening` handshake straight to the nested player.
 * The player then answers the window that sent it, with `infoDelivery` events
 * carrying the exact `currentTime`, `duration` and `playerState` (#1236).
 * Checked in Obsidian 1.13.7 desktop: pause, seek and play all report exactly.
 *
 * The player only talks when its URL carries `enablejsapi=1`.
 */

import { usesYouTubeEmbedHost } from "./youtube-player-source";

/** The origins a YouTube player posts from. */
const PLAYER_ORIGINS = new Set([
  "https://www.youtube-nocookie.com",
  "https://www.youtube.com",
]);

/** Both player sources load the nocookie player. */
const PLAYER_TARGET_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * The handshake repeats quickly for 30 seconds while the player loads, then
 * slowly for as long as the channel is open: a player that loads late (a
 * click-to-play cover) or reloads still gets a handshake. A connected player
 * answers a repeat with `alreadyInitialized` and carries on.
 */
const FAST_HANDSHAKE_MS = 500;
const FAST_HANDSHAKE_ATTEMPTS = 60;
const SLOW_HANDSHAKE_MS = 5000;

export interface YouTubePlayerUpdate {
  /** The video the player is on, which changes if the viewer picks another. */
  videoId?: string;
  /** Whether YouTube identifies this video as a live stream. */
  isLive?: boolean;
  currentTime?: number;
  duration?: number;
  playbackRate?: number;
  /** The IFrame API state: 1 playing, 2 paused, 0 ended, 3 buffering. */
  playerState?: number;
  /** The IFrame API error code: the player cannot play this video. */
  error?: number;
}

interface PlayerMessage {
  event?: unknown;
  info?: unknown;
}

/**
 * The windows that may be the player: the host's nested frame, or the iframe
 * itself when it loads the nocookie embed directly (an https page).
 */
function playerWindows(iframe: HTMLIFrameElement): Window[] {
  const outer = iframe.contentWindow;
  if (!outer) return [];
  const nested = outer.frames.length > 0 ? outer.frames[0] : null;
  return nested ? [nested, outer] : [outer];
}

/** Ask the current player to seek without changing its play/pause state. */
export function seekYouTubePlayer(
  iframe: HTMLIFrameElement,
  seconds: number,
): boolean {
  if (!Number.isFinite(seconds) || seconds < 0) return false;
  return sendCommand(iframe, "seekTo", [seconds, true]);
}

/** Ask the current player to play or to pause. */
export function setYouTubePlaying(
  iframe: HTMLIFrameElement,
  isPlaying: boolean,
): boolean {
  return sendCommand(iframe, isPlaying ? "playVideo" : "pauseVideo", []);
}

function sendCommand(
  iframe: HTMLIFrameElement,
  func: string,
  args: unknown[],
): boolean {
  // A direct embed is the player itself, even if it holds a frame of its own.
  const player = usesYouTubeEmbedHost()
    ? playerWindows(iframe)[0]
    : iframe.contentWindow;
  if (!player) return false;
  try {
    player.postMessage(
      JSON.stringify({
        event: "command",
        func,
        args,
        id: iframe.id || "rss-dashboard-video",
        channel: "widget",
      }),
      PLAYER_TARGET_ORIGIN,
    );
    return true;
  } catch {
    return false;
  }
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/** Reads one player message, or null when it carries nothing to track. */
export function parseYouTubePlayerMessage(
  data: unknown,
): YouTubePlayerUpdate | null {
  let parsed: unknown = data;
  if (typeof data === "string") {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const message = parsed as PlayerMessage;

  if (message.event === "onStateChange") {
    const playerState = numberOrUndefined(message.info);
    return playerState === undefined ? null : { playerState };
  }

  if (message.event === "onError") {
    const error = numberOrUndefined(message.info);
    return error === undefined ? null : { error };
  }

  if (
    message.event === "infoDelivery" &&
    message.info &&
    typeof message.info === "object"
  ) {
    const info = message.info as Record<string, unknown>;
    const videoData = info.videoData as Record<string, unknown> | undefined;
    const isLive =
      typeof videoData?.isLive === "boolean"
        ? videoData.isLive
        : typeof videoData?.isLiveContent === "boolean"
          ? videoData.isLiveContent
          : undefined;
    const update: YouTubePlayerUpdate = {
      videoId:
        typeof videoData?.video_id === "string" && videoData.video_id
          ? videoData.video_id
          : undefined,
      isLive,
      currentTime: numberOrUndefined(info.currentTime),
      duration: numberOrUndefined(info.duration),
      playbackRate: numberOrUndefined(info.playbackRate),
      playerState: numberOrUndefined(info.playerState),
    };
    return Object.values(update).every((value) => value === undefined)
      ? null
      : update;
  }

  return null;
}

/**
 * Starts listening to the player in `iframe` and returns a disposer. Only a
 * message from that iframe's player, from a YouTube origin, reaches
 * `onUpdate`.
 *
 * The listener sits on the plugin's own `window`, popouts included: the player
 * answers the window whose code sent the handshake, and the plugin's code
 * always runs in the main window.
 */
export function connectYouTubePlayerChannel(
  iframe: HTMLIFrameElement,
  onUpdate: (update: YouTubePlayerUpdate) => void,
): () => void {
  const handshake = JSON.stringify({
    event: "listening",
    id: iframe.id || "rss-dashboard-video",
    channel: "widget",
  });
  let attempts = 0;
  let handshakeTimer: number | null = null;
  let handshakeMs = 0;

  const schedule = (intervalMs: number): void => {
    if (handshakeTimer !== null) window.clearInterval(handshakeTimer);
    handshakeMs = intervalMs;
    handshakeTimer = window.setInterval(sendHandshake, intervalMs);
  };

  const sendHandshake = (): void => {
    attempts += 1;
    // A window from another origin silently drops the message, so the host
    // page never receives it.
    for (const target of playerWindows(iframe)) {
      try {
        target.postMessage(handshake, PLAYER_TARGET_ORIGIN);
      } catch {
        // A window can close between ticks; the timer must not throw.
      }
    }
    if (
      handshakeMs === FAST_HANDSHAKE_MS &&
      attempts >= FAST_HANDSHAKE_ATTEMPTS
    ) {
      schedule(SLOW_HANDSHAKE_MS);
    }
  };

  // The frames are read afresh each time: re-navigating the iframe replaces
  // the nested window, and a cached one would pin the channel to a dead frame.
  const isPlayer = (source: MessageEventSource | null): boolean =>
    source !== null && playerWindows(iframe).some((win) => win === source);

  const onMessage = (event: MessageEvent): void => {
    if (!PLAYER_ORIGINS.has(event.origin) || !isPlayer(event.source)) return;
    if (handshakeMs === FAST_HANDSHAKE_MS) schedule(SLOW_HANDSHAKE_MS);
    const update = parseYouTubePlayerMessage(event.data);
    if (!update) return;
    try {
      onUpdate(update);
    } catch {
      // A failing listener must not throw on every player event.
    }
  };

  window.addEventListener("message", onMessage);
  schedule(FAST_HANDSHAKE_MS);

  return () => {
    if (handshakeTimer !== null) window.clearInterval(handshakeTimer);
    handshakeTimer = null;
    window.removeEventListener("message", onMessage);
  };
}
