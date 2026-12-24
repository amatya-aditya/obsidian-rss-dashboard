/**
 * @vitest-environment jsdom
 * One device deletes a feed that the other device added and keeps. The feed
 * comes back, and its article state has to come back with it (#2258).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import {
  type Device,
  feed,
  FOLDER,
  SETTLE_MS,
  SHARDS,
  sharedFiles,
  startDevice,
  syncUntilQuiet,
} from "./two-device-sync";

// The device that deletes runs a version from before the shared record of
// deleted feeds (#2259), so no record is written.
vi.mock(import("../../../src/services/feed-removals"), async (original) => ({
  ...(await original()),
  stampFeedRemovals: () => undefined,
}));

type FileKind = "data" | "shards" | "state";

const ORDERS: FileKind[][] = [
  ["data", "shards", "state"],
  ["data", "state", "shards"],
  ["shards", "data", "state"],
  ["shards", "state", "data"],
  ["state", "data", "shards"],
  ["state", "shards", "data"],
];

function kindOf(path: string): FileKind {
  if (path.startsWith(`${SHARDS}/`)) return "shards";
  return path === `${FOLDER}/data.json` ? "data" : "state";
}

/** Sends the changed files one kind at a time, as Sync delivers them. */
async function sendInOrder(
  from: Device,
  to: Device,
  order: readonly FileKind[],
): Promise<number> {
  let sent = 0;
  for (const kind of order) {
    const now = sharedFiles(from.files);
    const paths = [...new Set([...now.keys(), ...from.synced.keys()])].filter(
      (path) =>
        kindOf(path) === kind && now.get(path) !== from.synced.get(path),
    );
    for (const path of paths) {
      const content = now.get(path);
      for (const files of [to.files, to.synced, from.synced]) {
        if (content === undefined) files.delete(path);
        else files.set(path, content);
      }
      to.reload(path);
    }
    if (paths.length > 0) await vi.advanceTimersByTimeAsync(SETTLE_MS);
    sent += paths.length;
  }
  return sent;
}

describe("article state of a feed that another device deleted (#2258)", () => {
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

  function article(device: Device, feedId: string) {
    const found = device.plugin.settings.feeds.find(
      (entry) => entry.feedId === feedId,
    );
    return found?.items[0];
  }

  async function change(
    device: Device,
    feedId: string,
    changes: Partial<Pick<FeedItem, "starred" | "read" | "tags">>,
  ): Promise<void> {
    await device.plugin.updateArticle(
      `guid-${feedId}`,
      `https://${feedId}.test/feed.xml`,
      changes,
    );
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
  }

  async function addStarredFeedOnA(feedId: string): Promise<void> {
    a.plugin.settings.feeds.push(feed(feedId));
    await a.plugin.saveSettings();
    await change(a, feedId, { starred: true });
  }

  async function deleteOnB(feedIds: readonly string[]): Promise<void> {
    b.plugin.settings.feeds = b.plugin.settings.feeds.filter(
      (entry) => !feedIds.includes(entry.feedId ?? ""),
    );
    await b.plugin.saveSettings();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
  }

  async function exchange(order: readonly FileKind[]): Promise<void> {
    for (let round = 0; round < 14; round += 1) {
      const sent = await sendInOrder(b, a, order);
      if (sent + (await sendInOrder(a, b, order)) === 0) return;
    }
    throw new Error("The devices did not settle.");
  }

  it.each(ORDERS.map((order) => ({ order, name: order.join(", ") })))(
    "keeps the star on both devices when the files arrive as $name",
    async ({ order }) => {
      await addStarredFeedOnA("new");
      expect(await syncUntilQuiet(a, b)).toBe(true);
      expect(article(b, "new")?.starred).toBe(true);

      await deleteOnB(["new"]);
      await exchange(order);

      for (const device of [a, b]) {
        expect(article(device, "new")?.starred).toBe(true);
      }
    },
  );

  it.each(ORDERS.map((order) => ({ order, name: order.join(", ") })))(
    "keeps stars set before and while the devices were apart ($name)",
    async ({ order }) => {
      await addStarredFeedOnA("one");
      a.plugin.settings.feeds.push(feed("two"));
      await a.plugin.saveSettings();
      expect(await syncUntilQuiet(a, b)).toBe(true);

      await change(a, "two", { starred: true });
      await deleteOnB(["feed-x", "feed-y", "one", "two"]);
      await exchange(order);

      for (const device of [a, b]) {
        expect(article(device, "one")?.starred).toBe(true);
        expect(article(device, "two")?.starred).toBe(true);
      }
    },
  );

  it("keeps read marks and tags too", async () => {
    await addStarredFeedOnA("new");
    const tags = [{ name: "Later", color: "#112233" }];
    await change(a, "new", { read: true, tags });
    expect(await syncUntilQuiet(a, b)).toBe(true);

    await deleteOnB(["new"]);
    await exchange(["state", "data", "shards"]);

    for (const device of [a, b]) {
      expect(article(device, "new")).toMatchObject({ read: true, tags });
    }
  });

  it("does not restore a star removed here while the devices were apart", async () => {
    await addStarredFeedOnA("new");
    expect(await syncUntilQuiet(a, b)).toBe(true);

    await change(a, "new", { starred: false });
    await deleteOnB(["new"]);
    await exchange(["state", "data", "shards"]);

    for (const device of [a, b]) {
      expect(article(device, "new")?.starred).toBe(false);
    }
  });

  it("still takes a star that the other device removed", async () => {
    await addStarredFeedOnA("new");
    expect(await syncUntilQuiet(a, b)).toBe(true);

    await change(b, "new", { starred: false });
    expect(await syncUntilQuiet(b, a)).toBe(true);

    for (const device of [a, b]) {
      expect(article(device, "new")?.starred).toBe(false);
    }
  });

  it("does not star a feed again that both devices deleted and one adds back", async () => {
    await change(a, "feed-y", { starred: true });
    expect(await syncUntilQuiet(a, b)).toBe(true);
    await deleteOnB(["feed-y"]);
    expect(await syncUntilQuiet(b, a)).toBe(true);
    expect(article(a, "feed-y")).toBeUndefined();

    b.plugin.settings.feeds.push(feed("feed-y"));
    await b.plugin.saveSettings();
    expect(await syncUntilQuiet(b, a)).toBe(true);

    for (const device of [a, b]) {
      expect(article(device, "feed-y")?.starred).toBe(false);
    }
  });
});
