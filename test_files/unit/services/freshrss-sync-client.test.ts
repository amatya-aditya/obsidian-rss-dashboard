import { describe, expect, it, vi } from "vitest";
import type { FreshRssHttpClient } from "../../../src/services/freshrss-connection-service";
import { FreshRssSyncClient } from "../../../src/services/freshrss-sync-client";

describe("FreshRSS read client", () => {
  it("lists subscriptions with their remote identity and category", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        subscriptions: [
          {
            id: "feed/6",
            title: "Remote title",
            url: "https://feed.example.test/rss.xml",
            categories: [{ id: "user/-/label/News", label: "News" }],
          },
        ],
      }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.listSubscriptions()).resolves.toEqual({
      outcome: "ok",
      data: [
        {
          remoteSubscriptionId: "feed/6",
          title: "Remote title",
          url: "https://feed.example.test/rss.xml",
          categoryLabel: "News",
        },
      ],
    });
    expect(request).toHaveBeenCalledWith({
      url: "https://reader.test/reader/api/0/subscription/list?output=json",
      method: "GET",
      headers: { Authorization: "GoogleLogin auth=session" },
    });
  });

  it("bounds recent item IDs to the requested limit and preserves continuation", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        itemRefs: Array.from({ length: 55 }, (_, index) => ({
          id: `article/${index}`,
        })),
        continuation: "next-page",
      }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    const result = await client.listItemIds("feed/6", 50);

    expect(request).toHaveBeenCalledWith({
      url: "https://reader.test/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6",
      method: "GET",
      headers: { Authorization: "GoogleLogin auth=session" },
    });
    expect(result).toMatchObject({
      outcome: "ok",
      data: { continuation: "next-page" },
    });
    if (result.outcome === "ok") expect(result.data.itemRefs).toHaveLength(50);
  });

  it("sends the exact continuation token when requesting the next ID page", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({ itemRefs: [] }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await client.listItemIds("feed/6", 50, "offset /+ token");

    expect(request).toHaveBeenCalledWith({
      url: "https://reader.test/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6&c=offset%20%2F%2B%20token",
      method: "GET",
      headers: { Authorization: "GoogleLogin auth=session" },
    });
  });

  it("converts FreshRSS decimal item IDs to canonical Google Reader IDs", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        itemRefs: [{ id: "42" }, { id: "12345678901234567890" }],
      }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.listItemIds("feed/6", 50)).resolves.toMatchObject({
      outcome: "ok",
      data: {
        itemRefs: [
          "tag:google.com,2005:reader/item/000000000000002a",
          "tag:google.com,2005:reader/item/ab54a98ceb1f0ad2",
        ],
      },
    });
  });

  it("sends decimal IDs from the ID page unchanged to the content endpoint", async () => {
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({ itemRefs: [{ id: "42" }] }),
      })
      .mockResolvedValueOnce({
        status: 200,
        text: JSON.stringify({
          items: [
            {
              id: "42",
              title: "Linked article",
              canonical: [{ href: "https://article.example.test/42" }],
            },
          ],
        }),
      });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    const ids = await client.listItemIds("feed/6", 50);
    expect(ids).toMatchObject({
      outcome: "ok",
      data: {
        itemRefs: ["tag:google.com,2005:reader/item/000000000000002a"],
      },
    });
    if (ids.outcome !== "ok") throw new Error("ID page failed");
    const contents = await client.getItemContents(ids.data.itemRefs);

    expect(request).toHaveBeenNthCalledWith(1, {
      url: "https://reader.test/reader/api/0/stream/items/ids?output=json&n=50&s=feed%2F6",
      method: "GET",
      headers: { Authorization: "GoogleLogin auth=session" },
    });
    expect(request).toHaveBeenNthCalledWith(2, {
      url: "https://reader.test/reader/api/0/stream/items/contents",
      method: "POST",
      body: "output=json&i=42",
      headers: {
        Authorization: "GoogleLogin auth=session",
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
    expect(contents).toMatchObject({
      outcome: "ok",
      data: [
        { remoteArticleId: "42", link: "https://article.example.test/42" },
      ],
    });
  });

  it("converts canonical Google Reader IDs back to decimal for content requests", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({ items: [] }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await client.getItemContents([
      "tag:google.com,2005:reader/item/ffffffffffffffff",
    ]);

    expect(request).toHaveBeenCalledWith({
      url: "https://reader.test/reader/api/0/stream/items/contents",
      method: "POST",
      body: "output=json&i=18446744073709551615",
      headers: {
        Authorization: "GoogleLogin auth=session",
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
  });

  it("maps recent article content and falls back to its canonical link", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        items: [
          {
            id: "article/42",
            title: "Article title",
            canonical: [{ href: "https://article.example.test/42" }],
            summary: { content: "<p>Article body</p>" },
            author: "Author",
            published: 1_800_000_000,
          },
        ],
      }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.getItemContents(["article/42"])).resolves.toEqual({
      outcome: "ok",
      data: [
        {
          remoteArticleId: "article/42",
          guid: "article/42",
          title: "Article title",
          link: "https://article.example.test/42",
          content: "<p>Article body</p>",
          author: "Author",
          publishedMs: 1_800_000_000_000,
        },
      ],
    });
    expect(request).toHaveBeenCalledWith({
      url: "https://reader.test/reader/api/0/stream/items/contents",
      method: "POST",
      body: "output=json&i=article%2F42",
      headers: {
        Authorization: "GoogleLogin auth=session",
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
  });
});
