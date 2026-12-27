import { describe, expect, it } from "vitest";
import type { QueuedMedia } from "../../../src/services/playback-queue-service";
import {
  queueToM3u,
  queueToMarkdown,
} from "../../../src/services/queue-export";
import { queueFeed, queueItem } from "./playback-queue-fixtures";

function entry(
  kind: QueuedMedia["kind"],
  overrides: Parameters<typeof queueItem>[0],
): QueuedMedia {
  const item = queueItem(overrides);
  return { key: item.guid, item, kind, feed: queueFeed("u", [item], "Show") };
}

const entries = [
  entry("podcast", {
    guid: "a",
    title: "One [part 1]\nof *two*",
    link: "https://example.com/a(1)",
  }),
  entry("video", { guid: "b", title: "Clip", link: "https://example.com/b" }),
  entry("podcast", { guid: "c", title: "No audio", audioUrl: undefined }),
];

describe("queue export", () => {
  it("lists titles, links and lengths in order", () => {
    expect(queueToMarkdown(entries).split("\n")[0]).toBe(
      "1. [One \\[part 1\\] of \\*two\\*](https://example.com/a%281%29) · Show · Podcast · 10 min",
    );
    expect(queueToMarkdown(entries)).toContain(
      "2. [Clip](https://example.com/b) · Show · Video",
    );
  });

  it("writes only podcast audio to the playlist", () => {
    expect(queueToM3u(entries)).toBe(
      "#EXTM3U\n#EXTINF:600,Show - One [part 1] of *two*\nhttps://media.example/a.mp3\n",
    );
  });

  it("makes no link of an address that is not a web page", () => {
    expect(
      queueToMarkdown([entry("video", { title: "x", link: "javascript:a" })]),
    ).toMatch(/^1\. x · Show/);
  });
});
