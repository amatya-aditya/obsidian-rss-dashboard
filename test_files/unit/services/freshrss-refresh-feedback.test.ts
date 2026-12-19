import { describe, expect, it } from "vitest";
import { getFreshRssRefreshFeedback } from "../../../src/services/freshrss-refresh-feedback";

describe("FreshRSS refresh feedback", () => {
  it("tells the user to refresh again when a feed reaches the import limit", () => {
    const message = getFreshRssRefreshFeedback({
      outcome: "synced",
      createdFeedCount: 0,
      linkedFeedCount: 1,
      ambiguousSubscriptionCount: 0,
      ambiguousArticleCount: 0,
      failedFeedCount: 0,
      limitedFeedCount: 1,
      importedArticleCount: 250,
      partial: true,
    });

    expect(message).toContain("1 feed reached the per-refresh import limit");
    expect(message).toContain("250 new articles imported");
    expect(message).toContain(
      "Refresh again to continue importing the remaining articles.",
    );
  });
});
