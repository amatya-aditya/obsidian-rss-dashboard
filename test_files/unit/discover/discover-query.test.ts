import { describe, expect, it } from "vitest";
import feedsData from "../../../src/discover/discover-feeds.json";
import {
  queryFeeds,
  readPastedAddress,
  type DiscoverQuery,
} from "../../../src/discover/discover-query";
import {
  catalogTopics,
  discoverMediaType,
  isInTopic,
} from "../../../src/discover/discover-topics";
import type { FeedMetadata } from "../../../src/types/discover-types";

const feed = (part: Partial<FeedMetadata>): FeedMetadata => ({
  id: part.title ?? "id",
  title: "Title",
  url: `https://${part.title ?? "site"}.example/feed`,
  imageUrl: "",
  domain: ["Technology"],
  subdomain: [],
  area: [],
  topic: [],
  tags: [],
  type: "Blog",
  ...part,
});

const FEEDS = [
  feed({ title: "beta", type: "News", tags: ["pkm"] }),
  feed({ title: "Alpha", type: "Podcast", domain: ["Science"] }),
  feed({ title: "gamma", type: "YouTube", summary: "About trains" }),
];

const titles = (query: Partial<DiscoverQuery>) =>
  queryFeeds(FEEDS, {
    topicId: "All",
    type: "",
    text: "",
    sort: "title-asc",
    ...query,
  }).map(({ title }) => title);

describe("Discover search and sorting (#2322)", () => {
  it("sorts by title in both directions, and by type", () => {
    expect(titles({})).toEqual(["Alpha", "beta", "gamma"]);
    expect(titles({ sort: "title-desc" })).toEqual(["gamma", "beta", "Alpha"]);
    expect(titles({ sort: "type" })).toEqual(["beta", "Alpha", "gamma"]);
  });

  it("finds a feed by name, description, topic, type and tag", () => {
    expect(titles({ text: "ALPH" })).toEqual(["Alpha"]);
    expect(titles({ text: "trains" })).toEqual(["gamma"]);
    expect(titles({ text: "science" })).toEqual(["Alpha"]);
    expect(titles({ text: "news" })).toEqual(["beta"]);
    expect(titles({ text: " pkm " })).toEqual(["beta"]);
  });

  it("combines a topic, a type and a search", () => {
    expect(titles({ topicId: "Technology" })).toEqual(["beta", "gamma"]);
    expect(titles({ topicId: "Technology", type: "News" })).toEqual(["beta"]);
    expect(titles({ topicId: "Technology", text: "alpha" })).toEqual([]);
    expect(titles({ topicId: "Podcasts" })).toEqual(["Alpha"]);
    expect(titles({ topicId: "Videos" })).toEqual(["gamma"]);
  });

  it.each([
    ["example.com", "https://example.com"],
    ["example.com/blog?a=1", "https://example.com/blog?a=1"],
    ["http://example.com/feed", "http://example.com/feed"],
    ["http://localhost:8080/feed", "http://localhost:8080/feed"],
    ["obsidian", null],
    ["two words.com", null],
    ["javascript:alert(1)", null],
    ["", null],
  ])("reads the pasted address in %j as %j", (text, address) => {
    expect(readPastedAddress(text)).toBe(address);
  });
});

describe("Discover topics (#2322)", () => {
  const catalog = feedsData as FeedMetadata[];

  it("gives every topic of the catalog an icon of its own", () => {
    const topics = catalogTopics(catalog);
    expect(topics.map(({ icon }) => icon)).not.toContain("hash");
    expect(new Set(topics.map(({ icon }) => icon)).size).toBe(topics.length);
    expect(topics.every(({ color }) => color !== undefined)).toBe(true);
  });

  it("puts every feed of the catalog in a topic", () => {
    const topics = catalogTopics(catalog);
    for (const item of catalog) {
      expect(topics.some(({ id }) => isInTopic(item, id))).toBe(true);
    }
    expect(topics[0]?.count).toBeGreaterThanOrEqual(topics[1]?.count ?? 0);
  });

  it("knows which feeds have episodes or videos", () => {
    expect(discoverMediaType("Podcast")).toBe("podcast");
    expect(discoverMediaType("Video Series")).toBe("video");
    expect(discoverMediaType("News")).toBe("article");
  });
});
