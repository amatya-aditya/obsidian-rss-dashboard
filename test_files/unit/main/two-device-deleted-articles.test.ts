/**
 * @vitest-environment jsdom
 * Two devices that share a record of deleted articles, so a delete on one holds
 * on the other, whatever it did with the article meanwhile (#2407).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import {
  type Device,
  feedState,
  sharedFiles,
  startDevice,
  syncUntilQuiet,
} from "./two-device-sync";

const articleOf = ({ plugin }: Device, feedId = "feed-x"): FeedItem => {
  const feed = plugin.settings.feeds.find((entry) => entry.feedId === feedId);
  const item = feed?.items[0];
  if (!item) throw new Error(`No article in ${feedId}`);
  return item;
};

describe("an article deleted on one of two devices (#2407)", () => {
  let a: Device;
  let b: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(1000);
  }

  async function expectBoth(expected: string[]): Promise<void> {
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(feedState(a)).toEqual(expected);
    expect(feedState(b)).toEqual(expected);
  }

  it("goes from the other device", async () => {
    a.plugin.articleDeletion.delete([articleOf(a)]);
    await settle();
    await expectBoth(["feed-x:0", "feed-y:1"]);
  });

  it("stays deleted when the other device starred it while apart", async () => {
    a.plugin.articleDeletion.delete([articleOf(a)]);
    const starred = articleOf(b);
    await b.plugin.updateArticle(
      starred.guid,
      starred.feedUrl,
      { starred: true },
      false,
    );
    await b.plugin.flushPendingWrites();
    await settle();
    await expectBoth(["feed-x:0", "feed-y:1"]);
  });

  it("keeps both deletes when each device made one", async () => {
    a.plugin.articleDeletion.delete([articleOf(a, "feed-x")]);
    b.plugin.articleDeletion.delete([articleOf(b, "feed-y")]);
    await settle();
    await expectBoth(["feed-x:0", "feed-y:0"]);
  });

  it("comes back on both devices with Undo, still starred", async () => {
    const starred = articleOf(a);
    await a.plugin.updateArticle(
      starred.guid,
      starred.feedUrl,
      { starred: true },
      false,
    );
    await a.plugin.flushPendingWrites();
    a.plugin.articleDeletion.delete([starred]);
    await settle();
    await expectBoth(["feed-x:0", "feed-y:1"]);

    a.plugin.articleDeletion.undo();
    await settle();

    await expectBoth(["feed-x:1", "feed-y:1"]);
    expect(articleOf(a).starred).toBe(true);
    expect(articleOf(b).starred).toBe(true);
  });

  it("is still deleted after a restart, also when only this device kept it", async () => {
    const before = sharedFiles(a.files);
    a.plugin.articleDeletion.delete([articleOf(a)]);
    await settle();
    // Sync puts older files back while Obsidian is closed.
    for (const [path, content] of before) a.files.set(path, content);
    vi.useRealTimers();
    const restarted = await startDevice(undefined, a);
    expect(feedState(restarted)).toEqual(["feed-x:0", "feed-y:1"]);
  });
});
