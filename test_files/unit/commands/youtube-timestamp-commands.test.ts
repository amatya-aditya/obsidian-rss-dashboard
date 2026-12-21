import { describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  openYouTubeTimestamp,
  resolveYouTubeTimestampTarget,
} from "../../../src/commands/youtube-timestamp-commands";
import { ReaderView } from "../../../src/views/reader-view";
import type { YouTubeTimestamp } from "../../../src/utils/youtube-timestamps";
import type { Feed } from "../../../src/types/types";

function reader(eligible: boolean, playing: boolean) {
  const view = Object.create(ReaderView.prototype) as ReaderView;
  Object.assign(view, {
    canCaptureYouTubeTimestamp: () => eligible,
    isYouTubePlaying: () => playing,
    captureYouTubeTimestamp: vi.fn(),
  });
  return view;
}

describe("YouTube timestamp command target", () => {
  it("prefers the focused eligible Reader", () => {
    const first = reader(true, true);
    const focused = reader(true, false);

    expect(resolveYouTubeTimestampTarget([first, focused], focused)).toEqual({
      kind: "target",
      reader: focused,
    });
  });

  it("uses the only eligible playing Reader, then the only eligible Reader", () => {
    const idle = reader(true, false);
    const playing = reader(true, true);
    expect(resolveYouTubeTimestampTarget([idle, playing], null)).toEqual({
      kind: "target",
      reader: playing,
    });
    expect(resolveYouTubeTimestampTarget([idle], null)).toEqual({
      kind: "target",
      reader: idle,
    });
  });

  it("reports no target or ambiguity when more than one Reader remains", () => {
    expect(resolveYouTubeTimestampTarget([], null)).toEqual({ kind: "none" });
    expect(
      resolveYouTubeTimestampTarget(
        [reader(true, false), reader(true, false)],
        null,
      ),
    ).toEqual({
      kind: "ambiguous",
    });
  });

  it("prefers the originating open Reader before a second Reader on the same video", async () => {
    const origin = Object.create(ReaderView.prototype) as ReaderView;
    const other = Object.create(ReaderView.prototype) as ReaderView;
    const timestamp: YouTubeTimestamp = {
      video: "dQw4w9WgXcQ",
      seconds: 88,
      feed: "origin-feed",
      guid: "origin-item",
    };
    const originSeek = vi.fn(() => true);
    const otherSeek = vi.fn(() => true);
    Object.assign(origin, {
      matchesYouTubeTimestamp: (value: YouTubeTimestamp) =>
        value.feed === "origin-feed",
      seekYouTubeTimestamp: originSeek,
      showYouTubeTimestampFallback: vi.fn(),
      focusReaderView: vi.fn(),
      leaf: { view: origin },
    });
    Object.assign(other, {
      matchesYouTubeTimestamp: (value: YouTubeTimestamp) => !value.feed,
      seekYouTubeTimestamp: otherSeek,
      showYouTubeTimestampFallback: vi.fn(),
      focusReaderView: vi.fn(),
      leaf: { view: other },
    });
    const app = App.createMock();
    Object.assign(app.workspace, {
      getLeavesOfType: () => [{ view: origin }, { view: other }],
      revealLeaf: vi.fn(async () => {}),
    });

    await openYouTubeTimestamp(app, [], timestamp);

    expect(originSeek).toHaveBeenCalledWith(timestamp);
    expect(otherSeek).not.toHaveBeenCalled();
  });

  it("opens the unique matching feed item in a new Reader at the requested time", async () => {
    const app = App.createMock();
    const item = {
      guid: "origin-item",
      videoId: "dQw4w9WgXcQ",
      mediaType: "video",
      feedUrl: "https://example.com/feed",
    };
    const leaf = {
      setViewState: vi.fn(async () => {}),
      view: Object.assign(Object.create(ReaderView.prototype) as ReaderView, {
        displayYouTubeTimestamp: vi.fn(async () => {}),
        focusReaderView: vi.fn(),
      }),
    };
    Object.assign(app.workspace, {
      getLeavesOfType: () => [],
      getLeaf: () => leaf,
      revealLeaf: vi.fn(async () => {}),
    });
    const feeds = [
      { feedId: "origin-feed", url: "https://example.com/feed", items: [item] },
    ] as unknown as Feed[];
    const timestamp: YouTubeTimestamp = {
      video: "dQw4w9WgXcQ",
      seconds: 88,
      feed: "origin-feed",
      guid: "origin-item",
    };

    await openYouTubeTimestamp(app, feeds, timestamp);

    expect(leaf.setViewState).toHaveBeenCalledWith({
      type: "rss-reader-view",
      active: true,
    });
    expect(leaf.view.displayYouTubeTimestamp).toHaveBeenCalledWith(
      item,
      timestamp,
      [item],
    );
  });
});
