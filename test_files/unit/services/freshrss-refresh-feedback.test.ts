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

  it("tells the user to test the connection when it is already configured", () => {
    expect(getFreshRssRefreshFeedback({ outcome: "test-required" }, 0)).toMatch(
      /^FreshRSS pull failed\. Open FreshRSS settings and test the connection, then refresh again\. Last successful pull: /,
    );
  });

  it("keeps the configure wording for a missing endpoint or credential", () => {
    expect(
      getFreshRssRefreshFeedback({ outcome: "connection-required" }, 0),
    ).toContain(
      "Configure a FreshRSS endpoint and credential reference, then test the connection.",
    );
  });

  it("keeps the server notice for a server that is still down", () => {
    expect(
      getFreshRssRefreshFeedback({ outcome: "server-unavailable" }, 0),
    ).toContain("Check the FreshRSS endpoint and server, then refresh again.");
  });
});
