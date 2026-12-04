import { describe, expect, it } from "vitest";
import discoverFeeds from "../../../src/discover/discover-feeds.json";

const isRedditHostname = (hostname: string): boolean =>
  hostname === "reddit.com" || hostname.endsWith(".reddit.com");

describe("Discover feed catalog", () => {
  it("does not offer Reddit feeds", () => {
    const redditFeeds = discoverFeeds.filter((feed) =>
      isRedditHostname(new URL(feed.url).hostname),
    );

    expect(redditFeeds).toEqual([]);
  });

  it("matches the Reddit domain and its subdomains without matching unrelated suffixes", () => {
    const redditHosts = [
      "reddit.com",
      "www.reddit.com",
      "notreddit.com",
      "reddit.com.attacker.example",
    ].filter(isRedditHostname);

    expect(redditHosts).toEqual(["reddit.com", "www.reddit.com"]);
  });
});
