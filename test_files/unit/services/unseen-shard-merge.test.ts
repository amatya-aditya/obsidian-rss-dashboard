import { describe, expect, it } from "vitest";
import { mergeUnseenShard } from "../../../src/services/unseen-shard-merge";
import { comparableSnapshotJson } from "../../../src/services/storage-json";
import type { Feed, FeedItem } from "../../../src/types/types";

function item(guid: string, extra: Partial<FeedItem> = {}): FeedItem {
  return {
    title: guid,
    link: `https://example.com/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00.000Z",
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Old name",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    ...extra,
  };
}

function feed(title: string, items: FeedItem[]): Feed & { feedId: string } {
  return {
    title,
    url: "https://example.com/feed.xml",
    folder: "",
    lastUpdated: 0,
    feedId: "feed-1",
    items,
  };
}

/** The baseline is kept with its keys sorted, the synced file is not. */
function baseline(items: FeedItem[]): string {
  return comparableSnapshotJson({ feedId: "feed-1", items });
}

function synced(items: FeedItem[]): string {
  return JSON.stringify({ feedId: "feed-1", items });
}

describe("mergeUnseenShard (#2228)", () => {
  it("takes a synced change to a nested field", () => {
    const old = {
      url: "https://example.com/a.mp3",
      type: "audio",
      length: "1",
    };
    const changed = { ...old, url: "https://example.com/b.mp3" };
    const live = feed("Old name", [item("a", { enclosure: { ...old } })]);

    mergeUnseenShard(
      live,
      baseline([item("a", { enclosure: old })]),
      synced([item("a", { enclosure: changed })]),
    );

    expect(live.items[0].enclosure).toEqual(changed);
  });

  it("keeps the name another device gave the feed on every article", () => {
    const live = feed("Old name", [item("a")]);

    mergeUnseenShard(
      live,
      baseline([item("a")]),
      synced([
        item("a", { feedTitle: "Their name" }),
        item("b", { feedTitle: "Their name" }),
      ]),
    );

    expect(live.items.map((entry) => entry.feedTitle)).toEqual([
      "Their name",
      "Their name",
    ]);
  });

  it("gives every article the name this device gave the feed", () => {
    const live = feed("My name", [item("a", { feedTitle: "My name" })]);

    mergeUnseenShard(
      live,
      baseline([item("a")]),
      synced([item("a"), item("b")]),
    );

    expect(live.items.map((entry) => entry.feedTitle)).toEqual([
      "My name",
      "My name",
    ]);
  });
});
