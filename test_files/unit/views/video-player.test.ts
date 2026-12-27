import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer } from "../../../src/views/video-player";
import { youTubeWatchUrl } from "../../../src/utils/youtube-embed";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type { FeedItem, Tag } from "../../../src/types/types";
import type { YouTubeNotesActions } from "../../../src/views/youtube-notes";
import type { App, TFile } from "obsidian";

const VIDEO_ID = "abcdefghijk";

type ObsidianBody = HTMLElement & {
  empty: () => void;
  createDiv: (options?: { text?: string }) => HTMLDivElement;
};

function getObsidianBody(): ObsidianBody {
  return document.body as ObsidianBody;
}

function createContainer(options?: { text?: string }): HTMLDivElement {
  return getObsidianBody().createDiv(options);
}

describe("VideoPlayer", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    getObsidianBody().empty();
    vi.restoreAllMocks();
    // jsdom has no layout and leaves this out.
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  function baseItem(overrides: Partial<FeedItem> = {}): FeedItem {
    return {
      title: "Video Title",
      link: "https://example.com/v",
      description: "",
      pubDate: "2026-03-01T12:34:56.000Z",
      guid: "guid-1",
      read: false,
      starred: false,
      tags: [] as Tag[],
      feedTitle: "Channel Name",
      feedUrl: "https://example.com/feed.xml",
      coverImage: "",
      mediaType: "video" as const,
      videoId: VIDEO_ID,
      ...overrides,
    };
  }

  function playerFrame(iframe: HTMLIFrameElement) {
    const player = { postMessage: vi.fn(), frames: { length: 0 } };
    const host = { postMessage: vi.fn(), frames: { 0: player, length: 1 } };
    Object.defineProperty(iframe, "contentWindow", { value: host });
    return player;
  }

  function report(
    player: { postMessage: ReturnType<typeof vi.fn> },
    info: Record<string, unknown> | number,
    eventName = "infoDelivery",
  ) {
    const event = new Event("message");
    Object.defineProperties(event, {
      source: { value: player },
      origin: { value: "https://www.youtube-nocookie.com" },
      data: { value: JSON.stringify({ event: eventName, info }) },
    });
    window.dispatchEvent(event);
  }

  it("emits a Notice and does not render when videoId is missing", () => {
    const container = createContainer({ text: "keep" });
    const player = new VideoPlayer(container);

    const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    player.loadVideo(baseItem({ videoId: undefined }));

    expect(logSpy).toHaveBeenCalledWith(
      "[Stub Notice]",
      "No video ID provided",
    );
    expect(container.querySelector(".rss-video-player")).toBeNull();
    expect(container.textContent).toContain("keep");
  });

  it("plays through Obsidian's embed host so desktop and iOS can load it", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("src")).toBe(
      `https://releases.obsidian.md/youtube?v=${VIDEO_ID}&enablejsapi=1&autoplay=1`,
    );
    expect(iframe?.getAttribute("allow")).toContain("autoplay");
    expect(iframe?.getAttribute("referrerpolicy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(iframe?.allowFullscreen).toBe(true);
  });

  it("resumes from the saved position through the host's start parameter", () => {
    const container = createContainer();
    const player = new VideoPlayer(container, undefined, undefined, true);

    player.loadVideo(
      baseItem({
        playbackProgress: { position: 42.7, duration: 300, lastUpdated: 0 },
      }),
    );

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe?.getAttribute("src")).toBe(
      `https://releases.obsidian.md/youtube?v=${VIDEO_ID}&enablejsapi=1&autoplay=1&start=42`,
    );
  });

  it("does not request a resume position when progress tracking is off", () => {
    const container = createContainer();
    const player = new VideoPlayer(container, undefined, undefined, false);

    player.loadVideo(
      baseItem({
        playbackProgress: { position: 42, duration: 300, lastUpdated: 0 },
      }),
    );

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe?.getAttribute("src")).not.toContain("start=");
  });

  it("captures a confirmed zero when progress saving is disabled", async () => {
    const container = createContainer();
    const item = baseItem();
    const capture = vi.fn(async () => {});
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, feed: "feed", guid: item.guid }),
      canCapture: () => true,
      capture,
      read: async () => null,
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe).not.toBeNull();
    const frame = playerFrame(iframe as HTMLIFrameElement);

    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 0.8,
      duration: 300,
      playerState: 2,
    });
    expect(player.canCaptureTimestamp()).toBe(true);
    await player.captureTimestamp();

    expect(capture).toHaveBeenCalledWith(item, 0);
    player.destroy();
  });

  it("does not capture or show markers for a live stream duration", async () => {
    const container = createContainer();
    const item = baseItem();
    const capture = vi.fn(async () => {});
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, guid: item.guid }),
      canCapture: () => true,
      capture,
      read: async () => ({
        path: "Videos/Fixture.md",
        markers: [{ start: 40, description: "Live marker" }],
      }),
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID, isLive: true },
      currentTime: 40,
      duration: 120,
      playerState: 2,
    });
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(player.canCaptureTimestamp()).toBe(false);
    await player.captureTimestamp();
    expect(capture).not.toHaveBeenCalled();
    expect(container.querySelector(".seek-bar-note-marker")).toBeNull();
    expect(container.textContent).toContain(
      "Live streams do not have a stable timestamp timeline.",
    );
    player.destroy();
  });

  it("rejects a different video and seeks without changing the paused state", () => {
    const container = createContainer();
    const item = baseItem();
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, feed: "feed", guid: item.guid }),
      canCapture: () => true,
      capture: async () => {},
      read: async () => null,
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 2,
      duration: 300,
      playerState: 2,
    });

    expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 42 })).toBe(true);
    const [command, origin] = frame.postMessage.mock.calls[0] ?? [];
    expect(JSON.parse(String(command))).toMatchObject({
      event: "command",
      func: "seekTo",
      args: [42, true],
      id: expect.any(String),
      channel: "widget",
    });
    expect(origin).toBe("https://www.youtube-nocookie.com");
    expect(
      frame.postMessage.mock.calls.some(([message]) =>
        String(message).includes("playVideo"),
      ),
    ).toBe(false);

    report(frame, {
      videoData: { video_id: "dQw4w9WgXcQ" },
      currentTime: 42,
      duration: 300,
      playerState: 2,
    });
    expect(player.canCaptureTimestamp()).toBe(false);
    expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 60 })).toBe(
      false,
    );
    expect(frame.postMessage).toHaveBeenCalledTimes(1);
    player.destroy();
  });

  it("explains a known out-of-range timestamp without issuing a seek", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);
    player.loadVideo(baseItem());
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });

    expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 300 })).toBe(
      false,
    );
    player.showTimestampFallback(300);

    expect(container.textContent).toContain(
      "Timestamp 5:00 is outside the known video duration.",
    );
    expect(frame.postMessage).not.toHaveBeenCalled();
    player.destroy();
  });

  it("renders note markers below the iframe and seeks to them without playing", async () => {
    const container = createContainer();
    const item = baseItem();
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, guid: item.guid }),
      canCapture: () => false,
      capture: async () => {},
      read: async () => ({
        path: "Videos/Fixture.md",
        markers: [{ start: 40, description: "The turning point" }],
      }),
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    const marker = container.querySelector<HTMLButtonElement>(
      ".seek-bar-note-marker",
    );
    expect(marker?.getAttribute("aria-label")).toContain("The turning point");
    marker?.click();
    const [command] = frame.postMessage.mock.calls[0] ?? [];
    expect(JSON.parse(String(command))).toMatchObject({
      event: "command",
      func: "seekTo",
      args: [40, true],
    });
    const markerWrapper = container.querySelector(
      ".youtube-note-marker-wrapper",
    );
    if (!iframe || !markerWrapper) {
      throw new Error("Expected the iframe and note marker wrapper to render");
    }
    expect(
      iframe.compareDocumentPosition(markerWrapper) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    player.destroy();
  });

  it("refreshes note markers after edits, renames, and removal", async () => {
    const container = createContainer();
    const item = baseItem();
    let path = "Videos/Fixture.md";
    let markers = [{ start: 40, description: "First" }];
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const noteVault = {
      on: (event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(event, handler);
        return { event };
      },
      offref: vi.fn(),
    } as unknown as App["vault"];
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, guid: item.guid }),
      canCapture: () => false,
      capture: async () => {},
      read: async () => ({ path, markers }),
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      {
        notes,
        noteVault,
      },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });
    const settle = () =>
      new Promise((resolve) => window.setTimeout(resolve, 0));
    await settle();
    expect(container.querySelectorAll(".seek-bar-note-marker")).toHaveLength(1);

    markers = [
      { start: 80, description: "Edited" },
      { start: 100, description: "Added" },
    ];
    handlers.get("modify")?.({ path } as TFile);
    await settle();
    expect(container.querySelectorAll(".seek-bar-note-marker")).toHaveLength(2);

    path = "Videos/Renamed.md";
    handlers.get("rename")?.({ path } as TFile, "Videos/Fixture.md");
    await settle();
    expect(container.querySelectorAll(".seek-bar-note-marker")).toHaveLength(2);

    markers = [];
    handlers.get("delete")?.({ path } as TFile);
    await settle();
    expect(container.querySelectorAll(".seek-bar-note-marker")).toHaveLength(0);
    player.destroy();
    expect(noteVault.offref).toHaveBeenCalledTimes(3);
  });

  it("offers reopen and YouTube fallbacks when a seek is not confirmed by a later report", () => {
    vi.useFakeTimers();
    const container = createContainer();
    const item = baseItem();
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, guid: item.guid }),
      canCapture: () => true,
      capture: async () => {},
      read: async () => null,
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });

    expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 80 })).toBe(true);
    vi.advanceTimersByTime(4000);

    expect(container.textContent).toContain("Reopen at timestamp");
    expect(container.textContent).toContain("Open on YouTube at timestamp");
    player.destroy();
    vi.useRealTimers();
  });

  it("clears a pending seek only after a later matching player report", () => {
    vi.useFakeTimers();
    const container = createContainer();
    const player = new VideoPlayer(container);
    player.loadVideo(baseItem());
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });
    expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 80 })).toBe(true);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 80,
      duration: 300,
      playerState: 2,
    });
    vi.advanceTimersByTime(4000);

    expect(container.querySelector(".youtube-timestamp-fallback")).toBeNull();
    player.destroy();
    vi.useRealTimers();
  });

  it("keeps timestamp actions hidden and ineligible in video focus mode", async () => {
    const container = createContainer();
    const item = baseItem();
    const capture = vi.fn(async () => {});
    const notes: YouTubeNotesActions = {
      identity: () => ({ video: VIDEO_ID, guid: item.guid }),
      canCapture: () => true,
      capture,
      read: async () => null,
    };
    const player = new VideoPlayer(
      container,
      undefined,
      undefined,
      false,
      false,
      false,
      { notes },
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const frame = playerFrame(iframe as HTMLIFrameElement);
    report(frame, {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    });

    player.setFocusMode(true);

    expect(container.querySelector(".youtube-timestamp-actions")).toBeNull();
    expect(player.canCaptureTimestamp()).toBe(false);
    await player.captureTimestamp();
    expect(capture).not.toHaveBeenCalled();
    player.destroy();
  });

  it("cues at an explicit timestamp without autoplay or remembered resume", () => {
    const container = createContainer();
    const player = new VideoPlayer(container, undefined, undefined, true);
    player.loadVideo(
      baseItem({
        playbackProgress: { position: 90, duration: 300, lastUpdated: 0 },
      }),
      { startSeconds: 42, autoplay: false },
    );
    const src = container.querySelector("iframe")?.getAttribute("src") ?? "";
    expect(src).toContain("start=42");
    expect(src).not.toContain("autoplay=1");
  });

  describe("a cue without autoplay", () => {
    function cued() {
      vi.useFakeTimers();
      const container = createContainer();
      const player = new VideoPlayer(container);
      player.loadVideo(baseItem(), { startSeconds: 42, autoplay: false });
      const iframe = container.querySelector<HTMLIFrameElement>("iframe");
      return {
        container,
        player,
        frame: playerFrame(iframe as HTMLIFrameElement),
      };
    }

    it("shows no fallback while YouTube has reported nothing yet", () => {
      const { container, player } = cued();
      vi.advanceTimersByTime(30000);
      expect(container.querySelector(".youtube-timestamp-fallback")).toBeNull();
      player.destroy();
      vi.useRealTimers();
    });

    it("accepts the first report from the started player at the cue", () => {
      const { container, player, frame } = cued();
      vi.advanceTimersByTime(30000);
      report(frame, {
        videoData: { video_id: VIDEO_ID },
        currentTime: 44,
        duration: 300,
        playerState: 1,
      });
      expect(container.querySelector(".youtube-timestamp-fallback")).toBeNull();
      player.destroy();
      vi.useRealTimers();
    });

    it("offers the fallback when the started player is elsewhere", () => {
      const { container, player, frame } = cued();
      report(frame, {
        videoData: { video_id: VIDEO_ID },
        currentTime: 90,
        duration: 300,
        playerState: 1,
      });
      expect(container.textContent).toContain("Reopen at timestamp");
      player.destroy();
      vi.useRealTimers();
    });
  });

  describe("timestamp recovery", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const settle = () =>
      new Promise((resolve) => window.setTimeout(resolve, 0));
    const paused = {
      videoData: { video_id: VIDEO_ID },
      currentTime: 10,
      duration: 300,
      playerState: 2,
    };

    function setup(
      load?: { startSeconds: number; autoplay: boolean },
      read: YouTubeNotesActions["read"] = async () => ({
        path: "Videos/Fixture.md",
        markers: [{ start: 65, description: "First" }],
      }),
    ) {
      const container = createContainer();
      const capture = vi.fn(async () => {});
      const notes: YouTubeNotesActions = {
        identity: () => ({ video: VIDEO_ID, guid: "guid-1" }),
        canCapture: () => true,
        capture,
        read,
      };
      const player = new VideoPlayer(
        container,
        undefined,
        undefined,
        false,
        false,
        false,
        { notes },
      );
      player.loadVideo(baseItem({ description: "Long text" }), load);
      const src = () =>
        container.querySelector("iframe")?.getAttribute("src") ?? "";
      const connect = () =>
        playerFrame(container.querySelector("iframe") as HTMLIFrameElement);
      const fallback = () =>
        container.querySelector(".youtube-timestamp-fallback");
      return { container, player, capture, src, connect, fallback };
    }

    it("cues again when a second link is opened before the first play", () => {
      const { player, src, fallback } = setup({
        startSeconds: 42,
        autoplay: false,
      });

      expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 90 })).toBe(
        true,
      );

      expect(src()).toContain("start=90");
      expect(src()).not.toContain("autoplay=1");
      expect(fallback()).toBeNull();
      player.destroy();
    });

    it("keeps autoplay when a link is opened while a video is loading", () => {
      const { player, src } = setup();

      expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 90 })).toBe(
        true,
      );

      expect(src()).toContain("start=90");
      expect(src()).toContain("autoplay=1");
      player.destroy();
    });

    it("shows a fallback under the controls, above the description", () => {
      const { container, player, connect, fallback } = setup();
      report(connect(), paused);
      player.showTimestampFallback(80);

      expect(fallback()?.getAttribute("role")).toBe("status");
      expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({
        block: "nearest",
      });
      expect(fallback()?.previousElementSibling?.className).toBe(
        "youtube-timestamp-actions",
      );
      expect(
        fallback()?.nextElementSibling?.classList.contains("rss-video-details"),
      ).toBe(true);
      expect(container.querySelectorAll(".rss-video-details")).toHaveLength(1);
      player.destroy();
    });

    it("shows no fallback for a jump to where the video is already paused", () => {
      vi.useFakeTimers();
      const { player, connect, fallback } = setup();
      report(connect(), { ...paused, currentTime: 18.4 });

      expect(player.seekToTimestamp({ video: VIDEO_ID, seconds: 18 })).toBe(
        true,
      );
      vi.advanceTimersByTime(10000);

      expect(fallback()).toBeNull();
      player.destroy();
    });

    it("removes the fallback when a slow seek lands after all", () => {
      vi.useFakeTimers();
      const { player, connect, fallback } = setup();
      const frame = connect();
      report(frame, paused);
      player.seekToTimestamp({ video: VIDEO_ID, seconds: 80 });
      vi.advanceTimersByTime(4000);
      expect(
        Array.from(fallback()?.children ?? []).map((el) => el.textContent),
      ).toEqual([
        "YouTube did not confirm that seek.",
        "Reopen at timestamp",
        "Open on YouTube at timestamp",
      ]);

      report(frame, { ...paused, currentTime: 80 });

      expect(fallback()).toBeNull();
      player.destroy();
    });

    it("offers YouTube at the requested time when the video cannot play", () => {
      const { container, player, connect, fallback } = setup({
        startSeconds: 42,
        autoplay: false,
      });
      report(connect(), 150, "onError");

      expect(fallback()?.textContent).toContain("cannot play this video");
      expect(fallback()?.querySelector("a")?.getAttribute("href")).toBe(
        `${youTubeWatchUrl(VIDEO_ID)}&t=42s`,
      );
      expect(
        container.querySelector(".youtube-timestamp-status")?.textContent,
      ).toContain("cannot play this video");
      player.destroy();
    });

    it("explains a marker that cannot seek after the player switched videos", async () => {
      const { container, player, connect, fallback } = setup();
      const frame = connect();
      report(frame, paused);
      await settle();
      report(frame, { ...paused, videoData: { video_id: "dQw4w9WgXcQ" } });

      container
        .querySelector<HTMLButtonElement>(".seek-bar-note-marker")
        ?.click();

      expect(fallback()?.textContent).toContain("Reopen at timestamp");
      player.destroy();
    });

    it("names the marker toggle for its real state after focus mode", async () => {
      const { container, player, connect } = setup();
      const toggle = () =>
        Array.from(
          container.querySelectorAll<HTMLButtonElement>(
            ".youtube-timestamp-actions button",
          ),
        ).at(-1);
      expect(toggle()?.hidden).toBe(true);
      report(connect(), paused);
      await settle();
      expect(toggle()?.hidden).toBe(false);
      toggle()?.click();

      player.setFocusMode(true);
      player.setFocusMode(false);
      await settle();

      expect(toggle()?.textContent).toBe("Show markers");
      expect(toggle()?.getAttribute("aria-pressed")).toBe("false");
      expect(container.querySelector(".seek-bar-note-marker")).toBeNull();

      toggle()?.click();
      await settle();
      expect(container.querySelectorAll(".seek-bar-note-marker")).toHaveLength(
        1,
      );
      player.destroy();
    });

    it("keeps focus on a marker while the player repeats its reports", async () => {
      const { container, player, connect } = setup();
      const frame = connect();
      report(frame, paused);
      await settle();
      const marker = container.querySelector<HTMLButtonElement>(
        ".seek-bar-note-marker",
      );
      expect(marker?.getAttribute("aria-label")).toBe(
        "Note marker, 1:05, First",
      );
      marker?.focus();

      report(frame, { ...paused, currentTime: 11 });
      await settle();

      expect(marker?.isConnected).toBe(true);
      expect(document.activeElement).toBe(marker);
      player.destroy();
    });

    it("ignores a note read that finishes after the player is closed", async () => {
      let finish: (value: {
        path: string;
        markers: { start: number; description: string }[];
      }) => void = () => {};
      const { container, player, connect } = setup(
        undefined,
        () => new Promise((resolve) => (finish = resolve)),
      );
      report(connect(), paused);
      player.destroy();

      finish({ path: "a.md", markers: [{ start: 1, description: "" }] });
      await settle();

      expect(container.querySelector(".seek-bar-note-marker")).toBeNull();
    });

    it("takes timestamps while loading and says why it cannot capture yet", async () => {
      const { container, player, capture } = setup({
        startSeconds: 42,
        autoplay: false,
      });

      expect(player.acceptsTimestamps()).toBe(true);
      await player.captureTimestamp();

      expect(capture).not.toHaveBeenCalled();
      expect(
        container.querySelector(".youtube-timestamp-status")?.textContent,
      ).toBe("Start the video to add a timestamp.");
      player.destroy();
    });
  });

  it("renders title, channel, and date metadata", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem({ description: "" }));

    const titleName = container.querySelector<HTMLElement>(
      ".rss-video-title .setting-item-name",
    );
    expect(titleName?.textContent).toBe("Video Title");

    const channel = container.querySelector<HTMLElement>(".rss-video-channel");
    expect(channel?.textContent).toBe("Channel Name");

    const date = container.querySelector<HTMLElement>(".rss-video-date");
    expect(date?.textContent).toBe(
      new Date("2026-03-01T12:34:56.000Z").toLocaleDateString(),
    );
  });

  it("shows 'Unknown date', not 'Invalid Date', for an undated video when the first-seen fallback is off", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(
      baseItem({ description: "", pubDate: "", firstSeenMs: Date.now() }),
    );

    const date = container.querySelector<HTMLElement>(".rss-video-date");
    expect(date?.textContent).toBe("Unknown date");
  });

  it("shows the first-seen date for an undated video when the fallback is on", () => {
    const container = createContainer();
    const player = new VideoPlayer(container, undefined, undefined, true, true);
    const firstSeenMs = Date.parse("2026-01-01T00:00:00Z");

    player.loadVideo(baseItem({ description: "", pubDate: "", firstSeenMs }));

    const date = container.querySelector<HTMLElement>(".rss-video-date");
    expect(date?.textContent).toBe(new Date(firstSeenMs).toLocaleDateString());
  });

  it("sanitizes description by removing scripts and constraining anchor attributes (current behavior)", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(
      baseItem({
        description:
          '<p>Hello</p><script>alert(1)</script><a href="https://example.com">Link</a>',
      }),
    );

    const description = container.querySelector<HTMLElement>(
      ".rss-video-description",
    );
    expect(description).not.toBeNull();
    expect(description?.innerHTML).not.toContain("<script");
    expect(description?.innerHTML).toContain('target="_blank"');
    expect(description?.innerHTML).toContain('rel="noopener noreferrer"');
  });

  it("shows a Watch on YouTube link beside the player", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    const link = container.querySelector<HTMLAnchorElement>(".rss-video-watch");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(youTubeWatchUrl(VIDEO_ID));
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toContain("noopener");
    expect(link?.textContent).toContain("Watch on YouTube");
    // Only a Twitch link swaps the play glyph to Twitch purple.
    expect(link?.classList.contains("rss-video-watch--twitch")).toBe(false);

    expect(container.querySelector(".rss-video-links")).toBeNull();
    expect(container.querySelector(".rss-video-youtube-button")).toBeNull();
    expect(container.querySelector(".rss-video-tos-link")).toBeNull();
    expect(container.textContent).not.toContain("YouTube terms of service");
  });

  it("renders related videos empty state initially (findRelatedVideos returns [])", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    expect(
      container.querySelector(".rss-video-related-empty")?.textContent,
    ).toContain("No related videos found");
  });

  it("setRelatedVideos filters, excludes current, and caps at 5", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    const base = baseItem();
    const candidates: FeedItem[] = [
      base, // excluded (same guid)
      baseItem({ guid: "no-video-id", videoId: undefined }), // excluded (no videoId)
      baseItem({
        guid: "wrong-feed",
        feedUrl: "https://elsewhere/feed.xml",
        videoId: "x1",
      }), // excluded
      ...Array.from({ length: 7 }, (_, idx) =>
        baseItem({
          guid: `rel-${idx}`,
          title: `Rel ${idx}`,
          pubDate: `2026-03-${String(idx + 2).padStart(2, "0")}T00:00:00.000Z`,
          videoId: `vid-${idx}`,
          feedUrl: base.feedUrl,
        }),
      ),
    ];

    player.setRelatedVideos(candidates);

    const items = container.querySelectorAll(".rss-video-related-item");
    expect(items.length).toBe(5);

    const firstImg = items[0]?.querySelector<HTMLImageElement>("img");
    expect(firstImg?.getAttribute("src")).toBe(
      "https://img.youtube.com/vi/vid-0/mqdefault.jpg",
    );
    expect(
      items[0]?.querySelector(".rss-video-related-title")?.textContent,
    ).toBe("Rel 0");
  });

  it("clicking a related item calls onVideoSelect when provided", () => {
    const container = createContainer();
    const onVideoSelect = vi.fn();
    const player = new VideoPlayer(container, onVideoSelect);

    player.loadVideo(baseItem());

    const related = baseItem({
      guid: "rel-1",
      title: "Related",
      videoId: "relvid",
      feedUrl: baseItem().feedUrl,
    });

    player.setRelatedVideos([related]);

    const row = container.querySelector<HTMLElement>(".rss-video-related-item");
    expect(row).not.toBeNull();
    row?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(onVideoSelect).toHaveBeenCalledTimes(1);
    expect(onVideoSelect).toHaveBeenCalledWith(related);
  });

  it("clicking a related item falls back to loadVideo when onVideoSelect is not provided", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    const related = baseItem({
      guid: "rel-2",
      title: "Related 2",
      videoId: "relvid2",
      feedUrl: baseItem().feedUrl,
    });

    player.setRelatedVideos([related]);

    const loadSpy = vi.spyOn(player, "loadVideo").mockImplementation(() => {});

    const row = container.querySelector<HTMLElement>(".rss-video-related-item");
    row?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(loadSpy).toHaveBeenCalledWith(related);
  });

  // The player posts from the window inside the iframe; jsdom loads no
  // nested frame, so the iframe's own window stands in for the player.
  function postFromPlayer(
    iframe: HTMLIFrameElement | null,
    message: Record<string, unknown>,
    origin = "https://www.youtube-nocookie.com",
  ): void {
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: iframe?.contentWindow ?? null,
        data: JSON.stringify({ channel: "widget", ...message }),
      }),
    );
  }

  it("saves the exact position the player reports while it plays", () => {
    vi.useFakeTimers();

    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 3, playerState: 1 },
    });
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { currentTime: 7.5 },
    });
    vi.advanceTimersByTime(5000);
    expect(onPlaybackProgress).toHaveBeenNthCalledWith(
      1,
      item,
      7.5,
      120,
      false,
    );

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { currentTime: 12.25 },
    });
    vi.advanceTimersByTime(5000);
    expect(onPlaybackProgress).toHaveBeenNthCalledWith(
      2,
      item,
      12.25,
      120,
      false,
    );

    player.destroy();
    vi.useRealTimers();
  });

  it("saves the paused position once and does not advance it while paused", () => {
    vi.useFakeTimers();

    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 40, playerState: 1 },
    });
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { currentTime: 41.5, playerState: 2 },
    });
    expect(onPlaybackProgress).toHaveBeenCalledTimes(1);
    expect(onPlaybackProgress).toHaveBeenCalledWith(item, 41.5, 120, true);

    vi.advanceTimersByTime(60000);
    expect(onPlaybackProgress).toHaveBeenCalledTimes(1);

    player.destroy();
    vi.useRealTimers();
  });

  it("saves a seek made inside the player", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 100 },
    });
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { currentTime: 30 },
    });
    player.destroy();

    expect(onPlaybackProgress).toHaveBeenCalledWith(item, 30, 120, true);
  });

  it("saves nothing until the player reports a position", () => {
    vi.useFakeTimers();

    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem({
      playbackProgress: { position: 33, duration: 120, lastUpdated: 0 },
    });
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, { event: "onStateChange", info: 1 });
    vi.advanceTimersByTime(30000);
    player.destroy();

    expect(onPlaybackProgress).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("ignores messages from other frames and non-YouTube origins", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(baseItem());
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const other = container.createEl("iframe");

    postFromPlayer(
      iframe,
      { event: "infoDelivery", info: { duration: 120, currentTime: 50 } },
      "https://example.com",
    );
    postFromPlayer(other, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 60 },
    });
    player.destroy();

    expect(onPlaybackProgress).not.toHaveBeenCalled();
  });

  it("saves the previous video's position when another video loads", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const first = baseItem();
    const second = baseItem({ guid: "guid-2", videoId: "bcdefghijkl" });
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(first);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 64 },
    });
    player.loadVideo(second);

    expect(onPlaybackProgress).toHaveBeenCalledWith(first, 64, 120, true);
    player.destroy();
  });

  it("does not save another video picked inside the player onto this item", () => {
    vi.useFakeTimers();

    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: {
        videoData: { video_id: VIDEO_ID },
        duration: 120,
        currentTime: 90,
        playerState: 1,
      },
    });
    // The viewer clicks an end-screen suggestion; its first report names it.
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: {
        videoData: { video_id: "jNQXAC9IVRw" },
        duration: 19,
        currentTime: 0,
        playerState: 2,
      },
    });
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { currentTime: 4, playerState: 1 },
    });
    vi.advanceTimersByTime(20000);
    player.destroy();

    expect(onPlaybackProgress).toHaveBeenCalledTimes(1);
    expect(onPlaybackProgress).toHaveBeenCalledWith(item, 90, 120, true);
    vi.useRealTimers();
  });

  it("saves a repeated paused state only once", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(baseItem());
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    for (let i = 0; i < 3; i += 1) {
      postFromPlayer(iframe, {
        event: "infoDelivery",
        info: { duration: 120, currentTime: 20, playerState: 2 },
      });
    }

    expect(onPlaybackProgress).toHaveBeenCalledTimes(1);
    player.destroy();
  });

  it("still loads the next video when saving the previous one fails", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn(() => {
      throw new Error("feed removed");
    });
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    player.loadVideo(baseItem());
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 20 },
    });

    player.loadVideo(baseItem({ guid: "guid-2", videoId: "bcdefghijkl" }));

    const next = container.querySelector<HTMLIFrameElement>("iframe");
    expect(next?.getAttribute("src")).toContain("v=bcdefghijkl");
    player.destroy();
  });

  it("does not track progress when playback progress is disabled", () => {
    vi.useFakeTimers();

    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const item = baseItem({
      playbackProgress: {
        position: 33,
        duration: 120,
        lastUpdated: Date.now(),
      },
    });
    const player = new VideoPlayer(
      container,
      undefined,
      onPlaybackProgress,
      false,
    );
    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 50, playerState: 1 },
    });
    vi.advanceTimersByTime(10000);
    player.destroy();

    expect(onPlaybackProgress).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("destroy clears the iframe and removes it from DOM without throwing", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    player.loadVideo(baseItem());

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe).not.toBeNull();

    expect(() => player.destroy()).not.toThrow();
    expect(container.querySelector("iframe")).toBeNull();
    expect(iframe?.isConnected).toBe(false);
  });

  it("flushes playback progress before destroy tears down the player", () => {
    const container = createContainer();
    const onPlaybackProgress = vi.fn();
    const player = new VideoPlayer(container, undefined, onPlaybackProgress);
    const item = baseItem();

    player.loadVideo(item);
    const iframe = container.querySelector<HTMLIFrameElement>("iframe");

    postFromPlayer(iframe, {
      event: "infoDelivery",
      info: { duration: 120, currentTime: 42 },
    });

    player.destroy();

    expect(onPlaybackProgress).toHaveBeenCalledWith(item, 42, 120, true);
  });

  it("emits a Notice when the video id is invalid (loadVideo catch path)", () => {
    const container = createContainer();
    const player = new VideoPlayer(container);

    const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    player.loadVideo(baseItem({ videoId: "short" }));

    expect(logSpy).toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("Error loading video:"),
    );
  });

  describe("focus mode", () => {
    const withDescription = (): FeedItem =>
      baseItem({
        description: '<p>Promo <a href="https://x.test">link</a></p>',
      });

    it("shows the description and related list by default", () => {
      const container = createContainer();
      new VideoPlayer(container).loadVideo(withDescription());

      expect(container.querySelector(".rss-video-description")).not.toBeNull();
      expect(container.querySelector(".rss-video-related")).not.toBeNull();
    });

    it("shows only the video: no watch link, title, channel, date, tags, description or related list", () => {
      const container = createContainer();
      const item = withDescription();
      new VideoPlayer(
        container,
        undefined,
        undefined,
        true,
        false,
        true,
      ).loadVideo(item);

      expect(container.querySelector(".rss-video-watch")).toBeNull();
      expect(container.querySelector(".rss-video-description")).toBeNull();
      expect(container.querySelector(".rss-video-related")).toBeNull();
      expect(container.textContent).not.toContain("Promo");
      expect(container.textContent).not.toContain("From the same channel");
      expect(container.querySelector(".rss-video-details")).toBeNull();
      expect(container.querySelector(".rss-video-title")).toBeNull();
      expect(container.querySelector(".rss-video-channel")).toBeNull();
      expect(container.querySelector(".rss-video-date")).toBeNull();
      expect(container.textContent).not.toContain("Video Title");
      expect(container.textContent).not.toContain("Channel Name");
      expect(container.querySelector("iframe")).not.toBeNull();
      expect(item.description).toContain("Promo");
    });

    it("toggles all blocks live without recreating the iframe", () => {
      const container = createContainer();
      const player = new VideoPlayer(container);
      player.loadVideo(withDescription());
      const iframe = container.querySelector("iframe");

      player.setFocusMode(true);
      expect(container.querySelector(".rss-video-watch")).toBeNull();
      expect(container.querySelector(".rss-video-details")).toBeNull();
      expect(container.querySelector(".rss-video-description")).toBeNull();
      expect(container.querySelector(".rss-video-related")).toBeNull();
      expect(container.querySelector("iframe")).toBe(iframe);

      player.setFocusMode(true);
      player.setFocusMode(false);
      expect(container.querySelectorAll(".rss-video-watch")).toHaveLength(1);
      expect(container.querySelector(".rss-video-title")).not.toBeNull();
      expect(container.querySelector(".rss-video-channel")?.textContent).toBe(
        "Channel Name",
      );
      expect(container.querySelector(".rss-video-date")).not.toBeNull();
      expect(container.querySelectorAll(".rss-video-description")).toHaveLength(
        1,
      );
      const order = Array.from(
        container.querySelector(".rss-video-player")?.children ?? [],
      ).map((child) => child.className.split(" ")[0]);
      expect(order.indexOf("rss-video-container")).toBeLessThan(
        order.indexOf("rss-video-watch"),
      );
      expect(order.indexOf("rss-video-watch")).toBeLessThan(
        order.indexOf("rss-video-details"),
      );
      expect(order.indexOf("rss-video-details")).toBeLessThan(
        order.indexOf("rss-video-related"),
      );
      expect(container.querySelectorAll(".rss-video-related")).toHaveLength(1);
      expect(container.querySelector("iframe")).toBe(iframe);
    });

    it("hides and restores the watch link for a Twitch VOD on the same iframe", () => {
      const container = createContainer();
      const player = new VideoPlayer(
        container,
        undefined,
        undefined,
        true,
        false,
        true,
      );
      const twitchItem = baseItem({
        link: "https://www.twitch.tv/videos/2904335457",
        videoId: undefined,
      });
      player.loadVideo(twitchItem);

      expect(container.querySelector(".rss-video-watch")).toBeNull();
      const iframe = container.querySelector("iframe");
      expect(iframe).not.toBeNull();

      player.setFocusMode(false);
      const watchLink =
        container.querySelector<HTMLAnchorElement>(".rss-video-watch");
      expect(watchLink).not.toBeNull();
      expect(watchLink?.textContent).toContain("Watch on Twitch");
      expect(container.querySelector("iframe")).toBe(iframe);
    });

    it("moves focus to fallback when watch link was focused", () => {
      const container = createContainer();
      const fallback = document.body.createEl("button");
      const player = new VideoPlayer(container);
      player.loadVideo(withDescription());

      const watchLink =
        container.querySelector<HTMLAnchorElement>(".rss-video-watch");
      expect(watchLink).not.toBeNull();
      watchLink?.focus();
      expect(document.activeElement).toBe(watchLink);

      player.setFocusMode(true, fallback);
      expect(container.querySelector(".rss-video-watch")).toBeNull();
      expect(document.activeElement).toBe(fallback);

      // Turning focus mode off never moves focus
      const other = document.body.createEl("button");
      other.focus();
      player.setFocusMode(false, fallback);
      expect(document.activeElement).toBe(other);
    });

    it("leaves focus alone when activeElement is outside the watch link", () => {
      const container = createContainer();
      const fallback = document.body.createEl("button");
      const other = document.body.createEl("button");
      const player = new VideoPlayer(container);
      player.loadVideo(withDescription());

      other.focus();
      expect(document.activeElement).toBe(other);

      player.setFocusMode(true, fallback);
      expect(document.activeElement).toBe(other);
    });

    it("restores related videos supplied while focus mode was on", () => {
      const container = createContainer();
      const player = new VideoPlayer(container);
      player.setFocusMode(true);
      player.loadVideo(withDescription());
      player.setRelatedVideos([
        baseItem({ guid: "other", videoId: "other-id", title: "Other" }),
      ]);
      expect(container.querySelector(".rss-video-related")).toBeNull();

      player.setFocusMode(false);

      expect(
        container.querySelectorAll(".rss-video-related-item"),
      ).toHaveLength(1);
    });

    describe("tag chips", () => {
      const tagged = (): FeedItem =>
        baseItem({
          tags: [
            { name: "Video", color: "#e11d48" },
            { name: "Watch later", color: "#22c55e" },
          ],
        });

      it("renders a chip for each tag with its color", () => {
        const container = createContainer();
        new VideoPlayer(container).loadVideo(tagged());

        const chips = container.querySelectorAll<HTMLElement>(
          ".rss-video-details .rss-reader-tag",
        );
        expect(Array.from(chips).map((chip) => chip.textContent)).toEqual([
          "Video",
          "Watch later",
        ]);
        expect(chips[0]?.style.getPropertyValue("--tag-color")).toBe("#e11d48");
      });

      it("places the chips after the channel and date line, before the description", () => {
        const container = createContainer();
        new VideoPlayer(container).loadVideo({
          ...tagged(),
          description: "<p>Promo</p>",
        });

        const details = container.querySelector(".rss-video-details");
        const order = Array.from(details?.children ?? []).map((child) =>
          child.classList.contains("rss-video-meta")
            ? "meta"
            : child.classList.contains("rss-video-tags")
              ? "tags"
              : child.classList.contains("rss-video-description")
                ? "description"
                : "other",
        );
        expect(order.filter((name) => name !== "other")).toEqual([
          "meta",
          "tags",
          "description",
        ]);
      });

      it("renders no chips for an untagged video", () => {
        const container = createContainer();
        new VideoPlayer(container).loadVideo(baseItem({ tags: [] }));

        expect(container.querySelector(".rss-reader-tag")).toBeNull();
      });

      it("omits the chips in focus mode and restores them live on the same iframe", () => {
        const container = createContainer();
        const player = new VideoPlayer(container);
        player.loadVideo(tagged());
        const iframe = container.querySelector("iframe");

        player.setFocusMode(true);
        expect(container.querySelector(".rss-reader-tag")).toBeNull();
        expect(container.querySelector("iframe")).toBe(iframe);

        player.setFocusMode(false);
        expect(container.querySelectorAll(".rss-reader-tag")).toHaveLength(2);
        expect(container.querySelector("iframe")).toBe(iframe);
      });

      it("setTags replaces the chips, and shows none while focus mode is on", () => {
        const container = createContainer();
        const player = new VideoPlayer(container);
        player.loadVideo(tagged());

        player.setTags([{ name: "Only", color: "#3b82f6" }]);
        expect(
          Array.from(container.querySelectorAll(".rss-reader-tag")).map(
            (chip) => chip.textContent,
          ),
        ).toEqual(["Only"]);

        player.setTags([]);
        expect(container.querySelector(".rss-reader-tag")).toBeNull();

        player.setFocusMode(true);
        player.setTags([{ name: "Hidden", color: "#3b82f6" }]);
        expect(container.querySelector(".rss-reader-tag")).toBeNull();

        player.setFocusMode(false);
        expect(container.querySelector(".rss-reader-tag")?.textContent).toBe(
          "Hidden",
        );
      });
    });

    it("applies focus mode set before the next video loads", () => {
      const container = createContainer();
      const player = new VideoPlayer(container);
      player.setFocusMode(true);
      player.loadVideo(withDescription());

      expect(container.querySelector(".rss-video-description")).toBeNull();
      expect(container.querySelector(".rss-video-related")).toBeNull();
    });
  });
});
