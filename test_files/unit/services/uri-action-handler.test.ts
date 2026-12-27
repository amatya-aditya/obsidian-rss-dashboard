import { describe, expect, it, vi } from "vitest";
import { UriActionHandler } from "../../../src/services/uri-action-handler";

describe("YouTube timestamp URI action", () => {
  it("routes a validated video id and timestamp with optional origin hints", async () => {
    const openYouTubeTimestamp = vi.fn(async () => {});
    const handler = new UriActionHandler({
      pluginId: "rss-dashboard",
      openDashboard: vi.fn(async () => {}),
      openAddFeed: vi.fn(async () => {}),
      getDefaultRssFolder: () => "RSS",
      openYouTubeTimestamp,
    });

    await handler.dispatch({
      action: "rss-dashboard",
      uriAction: "seek-youtube",
      video: "dQw4w9WgXcQ",
      time: "179",
      feed: "channel",
      guid: "item",
    });

    expect(openYouTubeTimestamp).toHaveBeenCalledWith({
      video: "dQw4w9WgXcQ",
      seconds: 179,
      feed: "channel",
      guid: "item",
    });
  });

  it("rejects malformed YouTube timestamp URIs without dispatching", async () => {
    const openYouTubeTimestamp = vi.fn(async () => {});
    const handler = new UriActionHandler({
      pluginId: "rss-dashboard",
      openDashboard: vi.fn(async () => {}),
      openAddFeed: vi.fn(async () => {}),
      getDefaultRssFolder: () => "RSS",
      openYouTubeTimestamp,
    });

    await handler.dispatch({
      action: "rss-dashboard",
      uriAction: "seek-youtube",
      video: "bad",
      time: "-1",
    });

    expect(openYouTubeTimestamp).not.toHaveBeenCalled();
  });
});
