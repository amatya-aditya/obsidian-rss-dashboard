import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
} from "../../../../src/types/types.js";
import { FeedParser } from "../../../../src/services/feed-parser/feed-parser-class.js";

/** Regression tests for #2180: starred articles imported before the feed fetches them. */

const FEED_URL = "https://example-feed.test/rss";
const LINK = "https://example-feed.test/articles/one";
const PUBLISHED = "Tue, 14 Nov 2023 08:30:00 GMT";
const IMPORT_GUID = "tag:google.com,2005:reader/item/0000000000000001";

interface Entry {
  guid: string;
  title?: string;
  link?: string;
  pubDate?: string;
}

function rss(entries: Entry[]): string {
  const items = entries.map(
    ({ guid, title = "Article one", link = LINK, pubDate = PUBLISHED }) => `
    <item>
      <title>${title}</title>
      <link>${link}</link>
      <guid isPermaLink="false">${guid}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>Text from the feed</description>
      <enclosure url="https://example-feed.test/${guid}.mp3" type="audio/mpeg" length="1"/>
    </item>`,
  );
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Example</title>${items.join("")}</channel></rss>`;
}

function importedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Article one",
    link: LINK,
    description: "Text from the export",
    content: "Text from the export",
    pubDate: "2023-11-14T08:30:00.000Z",
    guid: IMPORT_GUID,
    starred: true,
    read: true,
    saved: true,
    savedFilePath: "Articles/one.md",
    tags: [{ name: "Design", color: "#3498db" }],
    feedTitle: "Example",
    feedUrl: FEED_URL,
    coverImage: "",
    starredImportContentState: "unfetched",
    starredImportedAt: 1,
    ...overrides,
  };
}

function feedWith(items: FeedItem[]): Feed {
  return {
    title: "Example",
    url: FEED_URL,
    folder: "Starred imports",
    items,
    lastUpdated: 1,
  };
}

async function refresh(feed: Feed, entries: Entry[]): Promise<Feed> {
  vi.spyOn(obsidian, "requestUrl").mockResolvedValue({
    status: 200,
    text: rss(entries),
    headers: {},
    arrayBuffer: new ArrayBuffer(0),
    json: null,
  });
  return new FeedParser(DEFAULT_SETTINGS.display, []).parseFeed(FEED_URL, feed);
}

describe("a refresh of a feed that holds an imported starred article (#2180)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps one article with its star, tags, read and saved state", async () => {
    const imported = importedItem();
    const feed = await refresh(feedWith([imported]), [{ guid: "p1" }]);

    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({
      guid: IMPORT_GUID,
      starred: true,
      read: true,
      saved: true,
      savedFilePath: "Articles/one.md",
      content: "Text from the export",
      starredImportContentState: "unfetched",
    });
    expect(feed.items[0]?.tags).toEqual(
      expect.arrayContaining([{ name: "Design", color: "#3498db" }]),
    );
  });

  it("adds the podcast audio that an export does not have", async () => {
    const feed = await refresh(feedWith([importedItem()]), [{ guid: "p1" }]);

    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({
      mediaType: "podcast",
      audioUrl: "https://example-feed.test/p1.mp3",
    });
  });

  it("still knows the article after the feed changes its title and date", async () => {
    const first = await refresh(feedWith([importedItem()]), [{ guid: "p1" }]);
    const second = await refresh(first, [
      {
        guid: "p1",
        title: "Article one, updated",
        pubDate: "Wed, 15 Nov 2023 08:30:00 GMT",
      },
    ]);

    expect(second.items.map((item) => item.guid)).toEqual([IMPORT_GUID]);
  });

  it.each<[string, FeedItem[], Entry[]]>([
    [
      "another episode shares the link and title",
      [importedItem()],
      [{ guid: "p2", pubDate: "Wed, 15 Nov 2023 08:30:00 GMT" }],
    ],
    ["the title differs", [importedItem()], [{ guid: "p1", title: "Other" }]],
    ["the feed gives no date", [importedItem()], [{ guid: "p1", pubDate: "" }]],
    [
      "two episodes in the feed fit",
      [importedItem()],
      [{ guid: "p1" }, { guid: "p2" }],
    ],
    [
      "two imported articles fit",
      [importedItem(), importedItem({ guid: "reader/item/02" })],
      [{ guid: "p1" }],
    ],
    [
      "the stored article was not imported",
      [importedItem({ starredImportedAt: undefined })],
      [{ guid: "p1" }],
    ],
  ])("keeps every article when %s", async (_case, stored, entries) => {
    const feed = await refresh(feedWith(stored), entries);

    expect(feed.items).toHaveLength(stored.length + entries.length);
  });

  it("does not give the star to a new article when a fetched one also fits", async () => {
    const start = feedWith([
      importedItem(),
      importedItem({
        guid: "p1",
        starred: false,
        starredImportedAt: undefined,
      }),
    ]);
    const feed = await refresh(start, [{ guid: "p1" }, { guid: "p2" }]);

    expect(feed.items).toHaveLength(3);
    expect(feed.items.filter((item) => item.starred)).toHaveLength(1);
  });

  it("matches each of several episodes to its own import", async () => {
    const days = ["14", "15", "16"];
    const start = feedWith(
      days.map((day) =>
        importedItem({
          guid: `reader/item/${day}`,
          pubDate: `2023-11-${day}T08:30:00.000Z`,
        }),
      ),
    );
    const feed = await refresh(
      start,
      days.map((day) => ({
        guid: `p${day}`,
        pubDate: `${day} Nov 2023 08:30:00 GMT`,
      })),
    );

    expect(
      feed.items.map((item) => [item.guid, item.audioUrl?.slice(-7)]).sort(),
    ).toEqual(days.map((day) => [`reader/item/${day}`, `p${day}.mp3`]));
  });
});
