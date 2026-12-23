import { describe, it, expect } from "vitest";
import {
  applyStarredImportCandidateToFeed,
  findMatchingFeedItem,
  mergeStarredImportIntoExistingItem,
} from "../../../src/services/starred-import-merge";
import type { Feed, FeedItem, Tag } from "../../../src/types/types";

function makeFeed(items: FeedItem[] = []): Feed {
  return {
    title: "Example Feed",
    url: "https://example-feed.test/rss",
    folder: "Uncategorized",
    items,
    lastUpdated: 0,
  };
}

function makeCandidateItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Existing Feed Article One",
    link: "https://example-feed.test/articles/one",
    description: "<p>content</p>",
    content: "<p>content</p>",
    pubDate: "2023-11-14T00:00:00.000Z",
    guid: "tag:google.com,2005:reader/item/0000000000000001",
    starred: true,
    read: false,
    feedTitle: "Example Feed",
    feedUrl: "https://example-feed.test/rss",
    coverImage: "",
    ...overrides,
  };
}

describe("findMatchingFeedItem", () => {
  it("matches an existing item by guid identity", () => {
    const existing = makeCandidateItem();
    const candidate = makeCandidateItem();

    expect(findMatchingFeedItem([existing], candidate)).toBe(existing);
  });

  it("falls back to link identity when guid is absent on both sides", () => {
    const existing = makeCandidateItem({ guid: "" });
    const candidate = makeCandidateItem({ guid: "" });

    expect(findMatchingFeedItem([existing], candidate)).toBe(existing);
  });

  it("returns undefined when no existing item shares the candidate's identity", () => {
    const existing = makeCandidateItem({
      guid: "tag:google.com,2005:reader/item/other",
      link: "https://example-feed.test/articles/other",
    });
    const candidate = makeCandidateItem();

    expect(findMatchingFeedItem([existing], candidate)).toBeUndefined();
  });

  it("never matches when both the candidate and an existing item have no identity", () => {
    const existing = makeCandidateItem({ guid: "", link: "" });
    const candidate = makeCandidateItem({ guid: "", link: "" });

    expect(findMatchingFeedItem([existing], candidate)).toBeUndefined();
  });
});

describe("mergeStarredImportIntoExistingItem", () => {
  it("forces starred true and merges tags without removing user-added tags", () => {
    const userTag: Tag = { name: "Read Later", color: "#111111" };
    const newLabelTag: Tag = { name: "Design", color: "#3498db" };
    const existing = makeCandidateItem({ starred: false, tags: [userTag] });
    const candidate = makeCandidateItem({ tags: [newLabelTag] });

    const merged = mergeStarredImportIntoExistingItem(existing, candidate);

    expect(merged.starred).toBe(true);
    expect(merged.tags).toEqual([userTag, newLabelTag]);
  });

  it("leaves read, saved, savedFilePath, and playbackProgress untouched", () => {
    const existing = makeCandidateItem({
      read: true,
      saved: true,
      savedFilePath: "Articles/one.md",
      playbackProgress: { position: 42, duration: 100, lastUpdated: 123 },
    });
    // Simulate a re-exported item that now reports unread/no-tags.
    const candidate = makeCandidateItem({ read: false, tags: undefined });

    const merged = mergeStarredImportIntoExistingItem(existing, candidate);

    expect(merged.read).toBe(true);
    expect(merged.saved).toBe(true);
    expect(merged.savedFilePath).toBe("Articles/one.md");
    expect(merged.playbackProgress).toEqual({
      position: 42,
      duration: 100,
      lastUpdated: 123,
    });
  });

  it("is a no-op merge (idempotent) when tags and starred state are unchanged", () => {
    const tag: Tag = { name: "Design", color: "#3498db" };
    const existing = makeCandidateItem({ starred: true, tags: [tag] });
    const candidate = makeCandidateItem({ tags: [tag] });

    const merged = mergeStarredImportIntoExistingItem(existing, candidate);

    expect(merged.tags).toEqual([tag]);
    expect(merged.starred).toBe(true);
  });
});

describe("applyStarredImportCandidateToFeed", () => {
  it("inserts a brand-new item when no existing item matches (unchanged prior behavior)", () => {
    const feed = makeFeed([]);
    const candidate = makeCandidateItem();

    const result = applyStarredImportCandidateToFeed(feed, candidate);

    expect(result).toBe("inserted");
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toBe(candidate);
  });

  it("produces zero duplicate articles when the same export is re-imported unchanged", () => {
    const feed = makeFeed([]);
    const first = makeCandidateItem();
    applyStarredImportCandidateToFeed(feed, first);

    const second = makeCandidateItem();
    const result = applyStarredImportCandidateToFeed(feed, second);

    expect(result).toBe("updated");
    expect(feed.items).toHaveLength(1);
  });

  it("preserves read/saved/savedFilePath on an already-imported article across re-import", () => {
    const feed = makeFeed([
      makeCandidateItem({
        read: true,
        saved: true,
        savedFilePath: "Articles/one.md",
      }),
    ]);
    // Re-exported item now reports unread and unsaved (irrelevant local state).
    const reimported = makeCandidateItem({ read: false });

    applyStarredImportCandidateToFeed(feed, reimported);

    expect(feed.items).toHaveLength(1);
    expect(feed.items[0].read).toBe(true);
    expect(feed.items[0].saved).toBe(true);
    expect(feed.items[0].savedFilePath).toBe("Articles/one.md");
  });

  it("merges a newly-present label into an existing article's tags and forces starred true", () => {
    const userTag: Tag = { name: "Read Later", color: "#111111" };
    const feed = makeFeed([
      makeCandidateItem({ starred: false, tags: [userTag] }),
    ]);
    const newLabelTag: Tag = { name: "Design", color: "#3498db" };
    const reimported = makeCandidateItem({ tags: [newLabelTag] });

    applyStarredImportCandidateToFeed(feed, reimported);

    expect(feed.items).toHaveLength(1);
    expect(feed.items[0].tags).toEqual([userTag, newLabelTag]);
    expect(feed.items[0].starred).toBe(true);
  });

  it("repeated re-imports of an unchanged export are idempotent and never manufacture a Favorite tag (GH Issue #334)", () => {
    // A user-created "Favorite" tag on the article predates this import and
    // must survive untouched; the importer itself never adds one.
    const userFavoriteTag: Tag = { name: "Favorite", color: "#e67e22" };
    const feed = makeFeed([]);
    const candidate = makeCandidateItem({ tags: [userFavoriteTag] });

    applyStarredImportCandidateToFeed(feed, candidate);
    const afterFirstImport = { ...feed.items[0] };

    // Re-run the exact same import twice more, as a user re-running the
    // import against an unchanged source export would.
    applyStarredImportCandidateToFeed(
      feed,
      makeCandidateItem({ tags: [userFavoriteTag] }),
    );
    applyStarredImportCandidateToFeed(
      feed,
      makeCandidateItem({ tags: [userFavoriteTag] }),
    );

    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toEqual(afterFirstImport);
    expect(feed.items[0].starred).toBe(true);
    expect(feed.items[0].tags).toEqual([userFavoriteTag]);
  });
});

describe("an article the feed fetched itself (#2116)", () => {
  const fetched = (overrides: Partial<FeedItem> = {}) =>
    makeCandidateItem({
      guid: "https://example-feed.test/?p=1",
      starred: false,
      ...overrides,
    });

  it("is updated when the link and title match only it", () => {
    const feed = makeFeed([fetched()]);

    expect(applyStarredImportCandidateToFeed(feed, makeCandidateItem())).toBe(
      "updated",
    );
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]?.starred).toBe(true);
    expect(feed.items[0]?.guid).toBe("https://example-feed.test/?p=1");
  });

  it.each([
    ["the title differs", [fetched({ title: "Another episode" })]],
    [
      "only a later episode with that link and title is left",
      [fetched({ pubDate: "2023-11-15T00:00:00.000Z" })],
    ],
    ["the feed gives no date", [fetched({ pubDate: "" })]],
    [
      "another article shares the link",
      [fetched(), fetched({ guid: "p2", title: "Another episode" })],
    ],
  ])("is not matched when %s", (_case, items) => {
    const feed = makeFeed([...items]);

    expect(applyStarredImportCandidateToFeed(feed, makeCandidateItem())).toBe(
      "inserted",
    );
    expect(feed.items).toHaveLength(items.length + 1);
  });

  it("keeps both of two imported entries that share a link and title", () => {
    const feed = makeFeed();

    for (const guid of ["reader/item/01", "reader/item/02"]) {
      applyStarredImportCandidateToFeed(
        feed,
        makeCandidateItem({ guid, starredImportedAt: 1 }),
      );
    }

    expect(feed.items).toHaveLength(2);
  });

  it("adds the other episodes when the feed holds one that shares their link and title", () => {
    const feed = makeFeed([fetched()]);
    const episodes = ["14", "15", "16"].map((day) =>
      makeCandidateItem({
        guid: `reader/item/${day}`,
        pubDate: `2023-11-${day}T00:00:00.000Z`,
        starredImportedAt: 1,
      }),
    );

    const run = () =>
      episodes.map((item) => applyStarredImportCandidateToFeed(feed, item));

    expect(run()).toEqual(["updated", "inserted", "inserted"]);
    // Importing the same file again adds nothing.
    expect(run()).toEqual(["updated", "updated", "updated"]);
    expect(feed.items).toHaveLength(3);
  });

  it.each(["link", "title"] as const)("needs a %s to match on", (field) => {
    const feed = makeFeed([fetched({ [field]: "" })]);

    expect(
      applyStarredImportCandidateToFeed(
        feed,
        makeCandidateItem({ [field]: "" }),
      ),
    ).toBe("inserted");
  });
});
