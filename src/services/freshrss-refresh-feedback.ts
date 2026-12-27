import type {
  FreshRssStateExchangeSummary,
  FreshRssSyncOutcome,
} from "./freshrss-sync-coordinator";
import { queuedPhrase } from "./refresh-announcements";

function formatTimestamp(timestamp?: number): string {
  return typeof timestamp === "number" && Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : "none recorded";
}

function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function lastSuccessfulPull(timestamp?: number): string {
  return `Last successful pull: ${formatTimestamp(timestamp)}.`;
}

/** What the user should know about two-way sync. Empty when there is nothing. */
function describeArticleStates(summary?: FreshRssStateExchangeSummary): string {
  if (!summary) return "";
  const parts: string[] = [];
  if (summary.outcome === "too-many") {
    parts.push(
      "Read and starred articles were not synced, because FreshRSS lists more than 100,000 unread or starred articles.",
    );
  } else if (summary.outcome === "unavailable") {
    parts.push(
      "Read and starred articles were not synced. Refresh again to retry.",
    );
  }
  if (summary.sentCount > 0) {
    parts.push(`Sent ${pluralize(summary.sentCount, "change")} to FreshRSS.`);
  }
  if (summary.receivedCount > 0) {
    parts.push(
      `Received ${pluralize(summary.receivedCount, "change")} from FreshRSS.`,
    );
  }
  if (summary.goneCount > 0) {
    parts.push(
      `${pluralize(summary.goneCount, "changed article")} could not be updated, because FreshRSS no longer has ${summary.goneCount === 1 ? "it" : "them"}.`,
    );
  }
  if (summary.outcome === "exchanged" && summary.unsentCount > 0) {
    parts.push(
      `${pluralize(summary.unsentCount, "change")} will be sent with the next refresh.`,
    );
  }
  return parts.map((part) => `${part} `).join("");
}

/** Whether a scheduled refresh should report its result, which it does not for a plain success. */
export function needsFreshRssAttention(outcome: FreshRssSyncOutcome): boolean {
  if (outcome.outcome !== "synced" || outcome.partial) return true;
  const states = outcome.articleStates;
  return (
    states !== undefined &&
    (states.outcome !== "exchanged" || states.goneCount > 0)
  );
}

/** Builds one actionable user message for a normal FreshRSS pull. */
export function getFreshRssRefreshFeedback(
  outcome: FreshRssSyncOutcome,
  lastSuccessfulPullAt?: number,
): string | null {
  if (outcome.outcome === "not-started" || outcome.outcome === "cancelled") {
    return null;
  }

  if (outcome.outcome === "synced") {
    const queued = outcome.queuedCount
      ? `, ${queuedPhrase(outcome.queuedCount)}`
      : "";
    if (!outcome.partial) {
      return `FreshRSS pull completed: ${pluralize(outcome.importedArticleCount, "new article")}${queued}. ${describeArticleStates(outcome.articleStates)}${lastSuccessfulPull(lastSuccessfulPullAt)}`;
    }

    const details: string[] = [];
    if (outcome.failedFeedCount > 0) {
      details.push(
        `${pluralize(outcome.failedFeedCount, "feed request")} failed`,
      );
    }
    if (outcome.ambiguousSubscriptionCount > 0) {
      details.push(
        `${pluralize(outcome.ambiguousSubscriptionCount, "subscription")} matched multiple local feeds`,
      );
    }
    if (outcome.ambiguousArticleCount > 0) {
      details.push(
        `${pluralize(outcome.ambiguousArticleCount, "article")} matched multiple local articles`,
      );
    }
    if (outcome.limitedFeedCount > 0) {
      details.push(
        `${pluralize(outcome.limitedFeedCount, "feed")} reached the per-refresh import limit`,
      );
    }
    const cause =
      details.length > 0 ? details.join("; ") : "some feed history was limited";
    const actions: string[] = [];
    if (outcome.failedFeedCount > 0) {
      actions.push(
        "Check the FreshRSS server and refresh again to retry failed feeds.",
      );
    }
    if (
      outcome.ambiguousArticleCount > 0 ||
      outcome.ambiguousSubscriptionCount > 0
    ) {
      actions.push(
        "Resolve the duplicate local matches, then refresh again to retry skipped items.",
      );
    }
    if (outcome.limitedFeedCount > 0) {
      actions.push(
        "Refresh again to continue importing the remaining articles.",
      );
    }
    const retry = actions.join(" ");
    return `FreshRSS pull was partial: ${cause}. ${pluralize(outcome.importedArticleCount, "new article")} imported${queued}. ${retry} ${describeArticleStates(outcome.articleStates)}${lastSuccessfulPull(lastSuccessfulPullAt)}`;
  }

  const action = {
    "credentials-rejected":
      "Select a valid SecretStorage credential and test the FreshRSS connection again.",
    "scope-mismatch":
      "The FreshRSS account changed. Test the FreshRSS connection again before pulling.",
    "server-unavailable":
      "Check the FreshRSS endpoint and server, then refresh again.",
    "storage-migration-required":
      "Upgrade the vault to Shard v2 with vault-location metadata before pulling FreshRSS.",
    "connection-required":
      "Configure a FreshRSS endpoint and credential reference, then test the connection.",
    "test-required":
      "Open FreshRSS settings and test the connection, then refresh again.",
    "credentials-unavailable":
      "Select a SecretStorage credential reference before refreshing FreshRSS.",
    "secret-read-error":
      "Re-select the SecretStorage credential reference, then test the connection again.",
    "storage-failed":
      "Check vault storage and available space, then refresh again to retry the pull.",
    incomplete: "Refresh again to retry the incomplete FreshRSS pull.",
  }[outcome.outcome];

  return `FreshRSS pull failed. ${action} ${lastSuccessfulPull(lastSuccessfulPullAt)}`;
}
