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
          state: { read: false, starred: false },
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

describe("FreshRSS article states", () => {
  const respond = (...texts: string[]) => {
    const request = vi.fn<FreshRssHttpClient["request"]>();
    for (const text of texts) {
      request.mockResolvedValueOnce({ status: 200, text });
    }
    request.mockResolvedValue({ status: 500, text: "" });
    return {
      request,
      client: new FreshRssSyncClient(
        { request },
        "https://reader.test",
        "session",
      ),
    };
  };
  const page = (ids: string[], continuation?: string) =>
    JSON.stringify({ itemRefs: ids.map((id) => ({ id })), continuation });

  it("reads a state list to its end", async () => {
    const { client, request } = respond(page(["a"], "next"), page(["b"]));

    await expect(client.listState("unread")).resolves.toEqual({
      outcome: "ok",
      articleIds: new Set(["a", "b"]),
    });
    expect(request.mock.calls[1]?.[0].url).toContain("&c=next");
  });

  it("returns no list when a later page fails or repeats", async () => {
    const failed = respond(page(["a"], "next"));
    await expect(failed.client.listState("starred")).resolves.toEqual({
      outcome: "unavailable",
    });
    const repeating = respond(page(["a"], "x"), page(["a"], "x"));
    await expect(repeating.client.listState("starred")).resolves.toEqual({
      outcome: "unavailable",
    });
  });

  it("sends article IDs in decimal with the token and the state tag", async () => {
    const { client, request } = respond("OK");

    await expect(
      client.setArticleState(
        ["tag:google.com,2005:reader/item/000000000000001f"],
        "starred",
        false,
        "tok/en",
      ),
    ).resolves.toEqual({ outcome: "ok", data: undefined });
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      url: "https://reader.test/reader/api/0/edit-tag",
      method: "POST",
      body: "T=tok%2Fen&r=user%2F-%2Fstate%2Fcom.google%2Fstarred&i=31",
    });
  });

  it("does not take another answer than OK for success", async () => {
    const { client } = respond("<html>Sign in</html>");
    await expect(
      client.setArticleState(["1"], "read", true, "token"),
    ).resolves.toEqual({ outcome: "unavailable" });
  });
});
