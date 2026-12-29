import { describe, expect, it } from "vitest";
import { SidebarSearchService } from "../../../src/services/sidebar-search-service";
import type { Feed, FeedItem, Folder, Tag } from "../../../src/types/types";

const tag = (name: string): Tag => ({ name, color: "#6699cc" });
const article = (name: string, tags: string[] = []): FeedItem => ({
  title: name,
  link: `https://example.com/articles/${encodeURIComponent(name)}`,
  description: name,
  content: name,
  pubDate: "2026-01-01",
  guid: name,
  feedTitle: "",
  feedUrl: "",
  coverImage: "",
  tags: tags.map(tag),
});
const feed = (title: string, folder: string, items: FeedItem[]): Feed => ({
  title,
  url: `https://example.com/feeds/${encodeURIComponent(title)}`,
  folder,
  items,
  lastUpdated: 0,
});
const folder = (name: string, subfolders: Folder[] = []): Folder => ({
  name,
  subfolders,
});

describe("SidebarSearchService query parsing", () => {
  it("exposes each scoped searchable value with its source group", () => {
    const feeds = [
      feed("Daily News", "World/Technology", [
        article("Article", ["Saved", "Research"]),
      ]),
    ];
    const values = SidebarSearchService.createSearchValues(
      SidebarSearchService.parseQuery("tag:/saved/i"),
      feeds,
      [folder("World", [folder("Technology")])],
      [tag("Saved")],
    );

    expect(values).toEqual([
      { key: "tag:0", value: "Saved", group: "tags" },
      { key: "article-tag:0:0", value: "Saved", group: "tags" },
      { key: "article-tag:0:1", value: "Research", group: "tags" },
    ]);
  });

  it.each([
    ["/^science$/i", "all", "^science$", "i"],
    ["tag:/^science$/i", "tags", "^science$", "i"],
    ["path:/^News\\/Tech$/", "folders", "^News\\/Tech$", ""],
  ])(
    "parses %s as a case-sensitive-by-default regex in the %s scope",
    (raw, scope, pattern, flags) => {
      expect(SidebarSearchService.parseQuery(raw)).toMatchObject({
        scope,
        regex: { kind: "regex", pattern, flags },
      });
    },
  );

  it.each(["//", "/foo/g"])("reports %s as an invalid regex", (raw) => {
    expect(SidebarSearchService.parseQuery(raw).regex.kind).toBe("invalid");
  });

  it("keeps incomplete slash text as a plain query", () => {
    expect(SidebarSearchService.parseQuery("/science")).toMatchObject({
      term: "/science",
      regex: { kind: "plain", query: "/science" },
    });
  });

  it.each(["tag:Saved", "tag:#Saved", " TAG: #SaVeD ", "tags:#Saved"])(
    "normalizes %s to a case-insensitive tag term",
    (raw) => {
      expect(SidebarSearchService.parseQuery(raw)).toMatchObject({
        scope: "tags",
        term: "saved",
      });
    },
  );

  it.each([
    ["feed:News", "feeds"],
    ["feeds:News", "feeds"],
    ["folder:News", "folders"],
    ["folders:News", "folders"],
    ["path:News", "folders"],
    ["tag:News", "tags"],
    ["tags:News", "tags"],
  ] as const)("maps the %s qualifier to the %s scope", (raw, scope) => {
    expect(SidebarSearchService.parseQuery(raw)).toMatchObject({
      scope,
      term: "news",
    });
  });

  it("trims the query and the term after a qualifier", () => {
    expect(
      SidebarSearchService.parseQuery("  feed:   Daily News   "),
    ).toMatchObject({ scope: "feeds", term: "daily news" });
  });

  it("recognizes one leading qualifier only", () => {
    expect(SidebarSearchService.parseQuery("feed:folder:Tech")).toMatchObject({
      scope: "feeds",
      term: "folder:tech",
    });
  });

  it.each([
    ["title:Saved", "title:saved"],
    ["#Saved", "#saved"],
    ["Saved", "saved"],
  ])(
    "keeps the unknown prefix or bare hash in %s as plain text",
    (raw, term) => {
      expect(SidebarSearchService.parseQuery(raw)).toMatchObject({
        scope: "all",
        term,
      });
    },
  );

  it.each([
    ["Saved", true],
    ["  sav  ", true],
    ["a b", true],
    ["Sa", false],
    ["", false],
    ["   ", false],
    ["feed:A", true],
    ["folder:A", true],
    ["tag:#A", true],
    ["tag:#", false],
    ["feed:", false],
  ])("reports %s as active: %s", (raw, active) => {
    expect(
      SidebarSearchService.isActive(SidebarSearchService.parseQuery(raw)),
    ).toBe(active);
  });

  it.each([
    ["/.+/", false],
    ["/abc/", true],
    ["tag:/a/", true],
    ["tag:/\\d/", true],
    ["tag:/^$/", true],
    ["//", false],
  ])(
    "uses regex pattern length for the activation threshold in %s",
    (raw, active) => {
      expect(
        SidebarSearchService.isActive(SidebarSearchService.parseQuery(raw)),
      ).toBe(active);
    },
  );
});

describe("SidebarSearchService matching rules", () => {
  it.each(["tag:", "tag:#", "tag: # "])(
    "treats %s as an empty, unfiltered query",
    (raw) => {
      const query = SidebarSearchService.parseQuery(raw);
      expect(query.term).toBe("");
      expect(SidebarSearchService.matchesTag(query, "Anything")).toBe(true);
      expect(SidebarSearchService.matchesFeed(query, "Any feed")).toBe(true);
      expect(SidebarSearchService.matchesFolder(query, "Any folder")).toBe(
        true,
      );
    },
  );

  it.each([
    ["tag:Saved", "Saved", true],
    ["tag:#sAv", "SAVED/later", true],
    ["tag:A", "A", true],
    ["tag:A", "About", true],
    ["tag:#a", "About", true],
    ["tag:Saved", "Unsaved", false],
    ["tag:A", "Read", false],
    ["tag:Sa*", "Saved", false],
    ["tag:Sa*", "Sa*ved", true],
    ["tag:*ave", "Unsaved", false],
    ["tag:*ave", "*ave", true],
    ["tag:Sa?", "Saved", false],
    ["tag:Sa?", "Sa?ved", true],
    ["tag:Save later", "Save for later", false],
    ["tag:Save later", "Save later/today", true],
    ["Sav", "Saved", true],
    ["ave", "Saved", false],
    ["Save*", "Saved", false],
    ["Save*", "Save* later", true],
    ["Saved", "saved/later", true],
  ])(
    "matches %s against %s as a literal prefix: %s",
    (raw, tagName, matches) => {
      expect(
        SidebarSearchService.matchesTag(
          SidebarSearchService.parseQuery(raw),
          tagName,
        ),
      ).toBe(matches);
    },
  );

  it("does not match feed or folder names for a nonempty tag query", () => {
    const query = SidebarSearchService.parseQuery("tag:Saved");
    expect(SidebarSearchService.matchesFeed(query, "Saved", "Saved")).toBe(
      false,
    );
    expect(SidebarSearchService.matchesFolder(query, "Saved", "Saved")).toBe(
      false,
    );
  });

  it("builds independent regex targets and resolves full tag matches to their feeds", () => {
    const feeds = [
      feed("Science Weekly", "Reading/Science", [
        article("First", ["Science/AI"]),
      ]),
      feed("Other feed", "Reading", [article("Second", ["Not science"])]),
    ];
    const folders = [folder("Reading", [folder("Science")])];
    const tags = [tag("Science"), tag("Science/AI"), tag("Not science")];
    const query = SidebarSearchService.parseQuery("tag:/^science$/i");
    const entries = SidebarSearchService.createRegexEntries(
      query,
      feeds,
      folders,
      tags,
    );

    expect(entries.map((entry) => entry.title)).toEqual([
      "Science",
      "Science/AI",
      "Not science",
      "Science/AI",
      "Not science",
    ]);
    const matches = SidebarSearchService.summarizeRegex(
      query,
      new Set(["tag:0"]),
      feeds,
      folders,
      tags,
    );

    expect(matches.matchingTags.map((item) => item.name)).toEqual(["Science"]);
    expect([...matches.matchingFeedUrls]).toEqual([]);
  });

  it("matches article tags fully when they surface a feed without a tag row", () => {
    const feeds = [feed("Tagged feed", "", [article("First", ["Science/AI"])])];
    const query = SidebarSearchService.parseQuery("tag:/^Science\\/AI$/");
    const entries = SidebarSearchService.createRegexEntries(
      query,
      feeds,
      [],
      [],
    );
    expect(query.regex).toEqual({
      kind: "regex",
      pattern: "^Science\\/AI$",
      flags: "",
    });
    expect(entries.map((entry) => entry.key)).toEqual(["article-tag:0:0"]);
    const matches = SidebarSearchService.summarizeRegex(
      query,
      new Set(entries.map((entry) => entry.key)),
      feeds,
      [],
      [],
    );

    expect(matches.matchingTags).toEqual([]);
    expect([...matches.matchingFeedUrls]).toEqual([feeds[0]?.url]);
  });

  it.each([
    ["feed:/^Science$/", "feed"],
    ["folder:/^Science$/", "folder"],
    ["path:/^News\\/Science$/", "path"],
    ["tag:/^Science$/", "tag"],
  ])("restricts %s to its Sidebar domain", (raw, _scope) => {
    const feeds = [
      feed("Science", "News/Science", [article("First", ["Science"])]),
      feed("Other", "News", [article("Second", ["Science/AI"])]),
    ];
    const folders = [folder("News", [folder("Science")])];
    const tags = [tag("Science"), tag("Science/AI")];
    const query = SidebarSearchService.parseQuery(raw);
    const entries = SidebarSearchService.createRegexEntries(
      query,
      feeds,
      folders,
      tags,
    );
    const { pattern, flags } = query.regex as {
      kind: "regex";
      pattern: string;
      flags: string;
    };
    const expression = new RegExp(pattern, flags);
    const matchingKeys = new Set(
      entries
        .filter((entry) => expression.test(entry.title))
        .map((entry) => entry.key),
    );
    const matches = SidebarSearchService.summarizeRegex(
      query,
      matchingKeys,
      feeds,
      folders,
      tags,
    );

    if (raw.startsWith("feed:")) {
      expect([...matches.matchingFeedUrls]).toEqual([feeds[0]?.url]);
      expect(matches.matchingTags).toEqual([]);
      expect(matches.directFolderPaths).toEqual([]);
    } else if (raw.startsWith("tag:")) {
      expect(matches.matchingTags.map((item) => item.name)).toEqual([
        "Science",
      ]);
      expect([...matches.matchingFeedUrls]).toEqual([feeds[0]?.url]);
      expect(matches.directFolderPaths).toEqual([]);
    } else if (raw.startsWith("folder:")) {
      expect(matches.directFolderPaths).toEqual(["News/Science"]);
      expect([...matches.matchingFeedUrls]).toEqual([feeds[0]?.url]);
      expect(matches.matchingTags).toEqual([]);
    } else {
      expect(matches.directFolderPaths).toEqual(["News/Science"]);
      expect([...matches.matchingFeedUrls]).toEqual([feeds[0]?.url]);
      expect(matches.matchingTags).toEqual([]);
    }
  });

  it("requires every whitespace-separated word in a feed title or folder path", () => {
    const query = SidebarSearchService.parseQuery("daily news");
    expect(
      SidebarSearchService.matchesFeed(
        query,
        "Daily technology news",
        "Reading",
      ),
    ).toBe(true);
    expect(
      SidebarSearchService.matchesFeed(query, "Daily cooking", "Daily/News"),
    ).toBe(true);
    expect(SidebarSearchService.matchesFeed(query, "Daily cooking")).toBe(
      false,
    );
  });

  it("treats asterisks as literal text in feed titles and folder paths", () => {
    const query = SidebarSearchService.parseQuery("daily*news");
    expect(SidebarSearchService.matchesFeed(query, "Daily tech news")).toBe(
      false,
    );
    expect(SidebarSearchService.matchesFeed(query, "Daily*news")).toBe(true);
    expect(
      SidebarSearchService.matchesFeed(
        query,
        "Daily cooking",
        "News/Daily*news",
      ),
    ).toBe(true);
  });

  it("requires every whitespace-separated word in a folder name or path", () => {
    const query = SidebarSearchService.parseQuery("folder: read deep");
    expect(
      SidebarSearchService.matchesFolder(query, "Deep", "Reading/Deep"),
    ).toBe(true);
    expect(
      SidebarSearchService.matchesFolder(query, "Deep", "Archive/Deep"),
    ).toBe(false);
  });

  it("keeps scope-specific matching separate", () => {
    const feedQuery = SidebarSearchService.parseQuery("feed:Daily");
    expect(
      SidebarSearchService.matchesFolder(feedQuery, "Daily", "Daily"),
    ).toBe(false);
    expect(SidebarSearchService.matchesTag(feedQuery, "Daily")).toBe(false);

    const folderQuery = SidebarSearchService.parseQuery("folder:Daily");
    expect(
      SidebarSearchService.matchesFeed(folderQuery, "Daily", "Daily"),
    ).toBe(false);

    expect(SidebarSearchService.parseQuery("feed:#Saved").term).toBe("#saved");
    expect(SidebarSearchService.parseQuery("#Saved").term).toBe("#saved");
  });
});

describe("SidebarSearchService result summary", () => {
  const feeds = [
    feed("Saved feed", "", [article("First", ["Saved"])]),
    feed("Archive feed", "Saved archive", [article("Second")]),
    feed("Tagged feed", "News/Tech", [article("Third", ["Saved/later"])]),
    feed("Tech feed", "News/Tech", [article("Fourth")]),
  ];
  const folders = [
    folder("Saved archive"),
    folder("News", [folder("Tech")]),
    folder("Empty archive"),
  ];
  const availableTags = [tag("Saved"), tag("Saved/later"), tag("Orphan")];

  it("combines feed, folder, and tag matches without double-counting a feed", () => {
    const summary = SidebarSearchService.summarize(
      SidebarSearchService.parseQuery("Saved"),
      feeds,
      folders,
      availableTags,
    );

    expect(summary.matchingTags.map((item) => item.name)).toEqual([
      "Saved",
      "Saved/later",
    ]);
    expect(summary.directFolderPaths).toEqual(["Saved archive"]);
    expect([...summary.matchingFeedUrls].sort()).toEqual(
      [
        "https://example.com/feeds/Saved%20feed",
        "https://example.com/feeds/Archive%20feed",
        "https://example.com/feeds/Tagged%20feed",
      ].sort(),
    );
  });

  it("treats tag queries as catalog prefixes plus article tags", () => {
    const summary = SidebarSearchService.summarize(
      SidebarSearchService.parseQuery("tag:#Sav"),
      feeds,
      folders,
      availableTags,
    );

    expect(summary.matchingTags.map((item) => item.name)).toEqual([
      "Saved",
      "Saved/later",
    ]);
    expect(summary.directFolderPaths).toEqual([]);
    expect([...summary.matchingFeedUrls].sort()).toEqual(
      [
        "https://example.com/feeds/Saved%20feed",
        "https://example.com/feeds/Tagged%20feed",
      ].sort(),
    );
  });

  it("includes feeds in the subtree of a directly matched folder", () => {
    const summary = SidebarSearchService.summarize(
      SidebarSearchService.parseQuery("folder:News"),
      feeds,
      folders,
      availableTags,
    );

    expect(summary.matchingTags).toEqual([]);
    expect(summary.directFolderPaths).toEqual(["News", "News/Tech"]);
    expect([...summary.matchingFeedUrls].sort()).toEqual(
      [
        "https://example.com/feeds/Tagged%20feed",
        "https://example.com/feeds/Tech%20feed",
      ].sort(),
    );
  });

  it("returns no matches for an inactive query", () => {
    const summary = SidebarSearchService.summarize(
      SidebarSearchService.parseQuery("Sa"),
      feeds,
      folders,
      availableTags,
    );

    expect(summary.matchingTags).toEqual([]);
    expect(summary.directFolderPaths).toEqual([]);
    expect(summary.matchingFeedUrls.size).toBe(0);
  });
});

describe("url: qualifier", () => {
  const feeds = [
    { title: "BBC", url: "https://feeds.BBCI.co.uk/news/rss.xml", items: [] },
    { title: "co.uk fans", url: "https://example.com/feed", items: [] },
  ] as unknown as Parameters<typeof SidebarSearchService.summarize>[1];
  const match = (raw: string) => [
    ...SidebarSearchService.summarize(
      SidebarSearchService.parseQuery(raw),
      feeds,
      [],
      [],
    ).matchingFeedUrls,
  ];

  it.each(["url:.co.uk", "url:*.co.uk", "URL: bbci*rss"])(
    "%s matches the feed address only",
    (raw) => {
      expect(match(raw)).toEqual([feeds[0].url]);
    },
  );

  it("requires the parts around * in order", () => {
    expect(match("url:rss*bbci")).toEqual([]);
  });

  it("matches a regular expression against the address", () => {
    const query = SidebarSearchService.parseQuery("url:/[.]co[.]uk/i");
    const values = SidebarSearchService.createSearchValues(
      query,
      feeds,
      [],
      [],
    );
    expect(values.map((entry) => entry.value)).toEqual(
      feeds.map((feed) => feed.url),
    );
    expect([
      ...SidebarSearchService.summarizeRegex(
        query,
        new Set([values[0].key]),
        feeds,
        [],
        [],
      ).matchingFeedUrls,
    ]).toEqual([feeds[0].url]);
  });
});
