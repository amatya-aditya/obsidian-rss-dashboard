import { describe, expect, it } from "vitest";
import {
  getFreshRssRefreshFeedback,
  needsFreshRssAttention,
} from "../../../src/services/freshrss-refresh-feedback";
import type { FreshRssStateExchangeSummary } from "../../../src/services/freshrss-sync-coordinator";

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

describe("two-way sync in the refresh notice", () => {
  const synced = (articleStates: Partial<FreshRssStateExchangeSummary>) =>
    ({
      outcome: "synced",
      createdFeedCount: 0,
      linkedFeedCount: 1,
      ambiguousSubscriptionCount: 0,
      ambiguousArticleCount: 0,
      failedFeedCount: 0,
      limitedFeedCount: 0,
      importedArticleCount: 0,
      partial: false,
      articleStates: {
        outcome: "exchanged",
        sentCount: 0,
        receivedCount: 0,
        goneCount: 0,
        unsentCount: 0,
        ...articleStates,
      },
    }) as const;

  it("names what was sent, received and left for later", () => {
    const message = getFreshRssRefreshFeedback(
      synced({ sentCount: 1, receivedCount: 2, unsentCount: 3 }),
    );
    expect(message).toContain("Sent 1 change to FreshRSS.");
    expect(message).toContain("Received 2 changes from FreshRSS.");
    expect(message).toContain("3 changes will be sent with the next refresh.");
  });

  it("reports a dropped change, also after a scheduled refresh", () => {
    const outcome = synced({ goneCount: 1 });
    expect(getFreshRssRefreshFeedback(outcome)).toContain(
      "1 changed article could not be updated, because FreshRSS no longer has it.",
    );
    expect(needsFreshRssAttention(outcome)).toBe(true);
  });

  it("stays quiet after a scheduled refresh that worked", () => {
    expect(needsFreshRssAttention(synced({ sentCount: 4 }))).toBe(false);
    expect(needsFreshRssAttention(synced({ outcome: "unavailable" }))).toBe(
      true,
    );
  });
});
