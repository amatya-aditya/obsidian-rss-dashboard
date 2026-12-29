import { beforeEach, describe, expect, it, vi } from "vitest";
import { Menu, Notice } from "obsidian";
import { addQueueAllItem } from "../../../src/components/sidebar-queue-menu";
import { PlaybackQueueService } from "../../../src/services/playback-queue-service";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { Menu as MenuStub } from "../../stubs/obsidian";
import { queueFeed, queueItem } from "../services/playback-queue-fixtures";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const FEED = "https://show.example/feed";

function setup(feeds: Feed[], isReadOnly = false) {
  const settings = {
    feeds,
    keywordRules: structuredClone(DEFAULT_SETTINGS.keywordRules),
  } as unknown as RssDashboardSettings;
  const queue = new PlaybackQueueService({
    getSettings: () => settings,
    saveSettings: () => Promise.resolve(),
    setRead: vi.fn(),
    setPosition: vi.fn(),
    isReadOnly: () => isReadOnly,
  });
  const confirm = vi.fn<(message: string, onConfirm: () => void) => void>();
  addQueueAllItem(new Menu(), feeds, { queue, confirm, openQueue: vi.fn() });
  const find = (name: string) =>
    MenuStub.lastItems.find(({ title }) => title === name);
  return {
    queue,
    confirm,
    entry: find("Add all to queue"),
    addNew: find("Add new items to queue"),
  };
}

const episodes = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    queueItem({
      guid: `e${index}`,
      feedUrl: FEED,
      pubDate: new Date(Date.UTC(2026, 0, 200 - index)).toISOString(),
    }),
  );

describe("Add all to queue in the sidebar menus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("adds a feed's episodes, the oldest first", () => {
    const { queue, confirm, entry } = setup([queueFeed(FEED, episodes(3))]);
    entry?.trigger();
    expect(queue.items().map(({ item }) => item.guid)).toEqual([
      "e2",
      "e1",
      "e0",
    ]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("adds only what the latest fetch of each feed brought", () => {
    const seen = (feedUrl: string, times: number[]) =>
      queueFeed(
        feedUrl,
        times.map((firstSeenMs, index) =>
          queueItem({
            guid: `${feedUrl}-${index}`,
            feedUrl,
            firstSeenMs,
            pubDate: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
          }),
        ),
      );
    const other = "https://other.example/feed";
    const { queue, addNew } = setup([
      seen(FEED, [1, 1, 5, 5]),
      seen(other, [2, 3]),
    ]);
    addNew?.trigger();
    expect(queue.items().map(({ item }) => item.guid)).toEqual([
      `${other}-1`,
      `${FEED}-2`,
      `${FEED}-3`,
    ]);
  });

  it("asks before it adds more than a hundred", () => {
    const { queue, confirm, entry } = setup([queueFeed(FEED, episodes(101))]);
    entry?.trigger();
    expect(confirm.mock.calls[0]?.[0]).toBe("Add 101 items to the queue?");
    expect(queue.items()).toHaveLength(0);
    confirm.mock.calls[0]?.[1]();
    expect(queue.items()).toHaveLength(101);
  });

  it("says so when there is nothing left to add", () => {
    const setMessage = vi.spyOn(Notice.prototype, "setMessage");
    const { queue, entry } = setup([queueFeed(FEED, episodes(1))]);
    entry?.trigger();
    entry?.trigger();
    expect(queue.items()).toHaveLength(1);
    expect(setMessage).toHaveBeenLastCalledWith(
      "Nothing to add. Every item is finished or already in the queue.",
    );
  });

  it("stays out of the menu of feeds without media and of a read-only vault", () => {
    const article = queueItem({
      guid: "x",
      feedUrl: FEED,
      mediaType: "article",
      audioUrl: undefined,
      enclosure: undefined,
    });
    expect(setup([queueFeed(FEED, [article])]).entry).toBeUndefined();
    expect(setup([queueFeed(FEED, episodes(1))], true).entry).toBeUndefined();
  });
});
