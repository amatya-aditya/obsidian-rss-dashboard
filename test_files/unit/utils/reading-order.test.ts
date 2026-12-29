import { describe, expect, it } from "vitest";
import { ReadingOrder } from "../../../src/utils/reading-order";
import type { Feed, FeedItem } from "../../../src/types/types";

const item = (guid: string, feedUrl = "feed") =>
  ({ guid, feedUrl, title: guid }) as FeedItem;

describe("ReadingOrder", () => {
  const items = ["a", "b", "c"].map((guid) => item(guid));
  const feed = { url: "feed", items: [...items] } as Feed;
  const order = new ReadingOrder(() => [feed]);
  order.capture(items);

  it("gives the articles before and after", () => {
    expect(order.neighbor(item("b"), -1)?.guid).toBe("a");
    expect(order.neighbor(item("b"), 1)?.guid).toBe("c");
  });

  it("stops at both ends", () => {
    expect(order.neighbor(item("a"), -1)).toBeNull();
    expect(order.neighbor(item("c"), 1)).toBeNull();
  });

  it("knows nothing about an article from elsewhere", () => {
    expect(order.neighbor(item("b", "other"), 1)).toBeNull();
  });

  it("passes over a deleted article and returns the stored one", () => {
    const stored = item("c");
    feed.items = [item("a"), stored];
    expect(order.neighbor(item("a"), 1)).toBe(stored);
  });
});
