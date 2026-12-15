import { describe, expect, it, vi } from "vitest";
import type { FreshRssHttpClient } from "../../../src/services/freshrss-connection-service";
import { FreshRssSyncClient } from "../../../src/services/freshrss-sync-client";

describe("FreshRSS read client", () => {
  it("normalizes 64-bit decimal references without changing opaque IDs", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({
        itemRefs: [
          { id: "18446744073709551615" },
          { id: "article/42" },
          { id: "18446744073709551616" },
        ],
      }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.listItemIds("feed/6", 3)).resolves.toEqual({
      outcome: "ok",
      data: {
        itemRefs: [
          "tag:google.com,2005:reader/item/ffffffffffffffff",
          "article/42",
          "18446744073709551616",
        ],
        continuation: null,
      },
    });
  });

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

  it("rejects item ID pages larger than the requested limit", async () => {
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
    expect(result).toEqual({ outcome: "unavailable" });
  });

  it("uses a continuation cursor when scanning a state stream", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 200,
      text: JSON.stringify({ itemRefs: [{ id: "article/42" }] }),
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await client.listItemIds("user/-/state/com.google/unread", 1000, "next/1");

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://reader.test/reader/api/0/stream/items/ids?output=json&n=1000&s=user%2F-%2Fstate%2Fcom.google%2Funread&c=next%2F1",
      }),
    );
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

  it("uses a modification token and adds or removes the read state", async () => {
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 200, text: "token-123\n" })
      .mockResolvedValueOnce({ status: 200, text: "OK" })
      .mockResolvedValueOnce({ status: 200, text: "OK" });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.getModificationToken()).resolves.toEqual({
      outcome: "ok",
      data: "token-123",
    });
    await expect(
      client.updateReadState(["article/42"], true, "token-123"),
    ).resolves.toEqual({ outcome: "ok", data: undefined });
    await expect(
      client.updateReadState(["article/42"], false, "token-123"),
    ).resolves.toEqual({ outcome: "ok", data: undefined });
    expect(request).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        url: "https://reader.test/reader/api/0/token",
      }),
    );
    expect(request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        url: "https://reader.test/reader/api/0/edit-tag",
        method: "POST",
        body: "T=token-123&i=article%2F42&a=user%2F-%2Fstate%2Fcom.google%2Fread",
      }),
    );
    expect(request).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        body: "T=token-123&i=article%2F42&r=user%2F-%2Fstate%2Fcom.google%2Fread",
      }),
    );
  });

  it("keeps terminal mutation errors distinct from retryable failures", async () => {
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockResolvedValueOnce({ status: 422, text: "invalid item" })
      .mockResolvedValueOnce({ status: 503, text: "busy" });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(
      client.updateReadState(["article/42"], true, "token"),
    ).resolves.toEqual({ outcome: "terminal-error", status: 422 });
    await expect(
      client.updateReadState(["article/42"], true, "token"),
    ).resolves.toEqual({ outcome: "transient-error" });
  });

  it("distinguishes retryable modification-token failures", async () => {
    const request = vi.fn<FreshRssHttpClient["request"]>().mockResolvedValue({
      status: 503,
      text: "temporarily unavailable",
    });
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(client.getModificationToken()).resolves.toEqual({
      outcome: "transient-error",
    });
  });

  it("classifies a transport failure as retryable", async () => {
    const request = vi
      .fn<FreshRssHttpClient["request"]>()
      .mockRejectedValue(new Error("network timeout"));
    const client = new FreshRssSyncClient(
      { request },
      "https://reader.test",
      "session",
    );

    await expect(
      client.updateReadState(["article/42"], true, "token"),
    ).resolves.toEqual({ outcome: "transient-error" });
  });
});
