import type { Feed, FeedItem } from "../types/types";
import { canonicalizeItemIdentityUrl } from "../utils/url-utils";
import { mergeTagArrays } from "../utils/tag-utils";

/**
 * Idempotent re-import support (GH Issue #234, ticket 234-05).
 *
 * Re-running the starred-import against the same or an updated export must
 * not duplicate articles already imported into a target feed. This module
 * matches a starred-import candidate against a feed's existing `items` using
 * `canonicalizeItemIdentityUrl` on guid-or-link — the exact identity logic
 * feed-refresh merging already uses (see `mergeFeedHistoryItems` and
 * `FeedParser`'s existing-item lookup in
 * `src/services/feed-parser/feed-retention.ts` and
 * `src/services/feed-parser/feed-parser-class.ts`) — so a matched item is
 * treated as an update rather than a new insertion.
 */

function identityKey(item: Pick<FeedItem, "guid" | "link">): string {
  return canonicalizeItemIdentityUrl(item.guid || item.link || "");
}

/**
 * Finds the existing item in `existingItems` whose guid-or-link identity
 * matches `candidateItem`, if any. Two items with no identity at all (empty
 * guid and link) never match each other, to avoid false-positive matches on
 * an empty key.
 */
export function findMatchingFeedItem(
  existingItems: readonly FeedItem[],
  candidateItem: Pick<FeedItem, "guid" | "link">,
): FeedItem | undefined {
  const candidateKey = identityKey(candidateItem);
  if (!candidateKey) return undefined;

  return existingItems.find(
    (existing) => identityKey(existing) === candidateKey,
  );
}

/** Two copies of one article carry the same publish time, give or take rounding. */
const SAME_PUBLISH_TIME_MS = 60_000;

function publishedTogether(
  a: Pick<FeedItem, "pubDate">,
  b: Pick<FeedItem, "pubDate">,
): boolean {
  const gap = Math.abs(Date.parse(a.pubDate) - Date.parse(b.pubDate));
  // An unreadable date gives NaN, which is never a match.
  return gap <= SAME_PUBLISH_TIME_MS;
}

/**
 * The feed's own copy of an article whose export ID differs from the feed's
 * (#2116). A link can be shared by many articles, so this matches only when
 * exactly one fetched item has the candidate's link and it has the same title and
 * publish time. The time matters because a feed can hold only its latest
 * article of a series that reuses one link and title. Items from an earlier
 * import never match, so two export entries are both kept. In any doubt the
 * candidate is added, never dropped.
 */
function findFetchedItemByLink(
  existingItems: readonly FeedItem[],
  candidateItem: Pick<FeedItem, "link" | "title" | "pubDate">,
): FeedItem | undefined {
  const link = canonicalizeItemIdentityUrl(candidateItem.link || "");
  const title = candidateItem.title?.trim();
  if (!link || !title) return undefined;

  const [match, ...others] = existingItems.filter(
    (existing) =>
      existing.starredImportedAt === undefined &&
      canonicalizeItemIdentityUrl(existing.link || "") === link,
  );
  if (!match || others.length > 0) return undefined;
  return match.title?.trim() === title &&
    publishedTogether(match, candidateItem)
    ? match
    : undefined;
}

/**
 * Produces the updated form of an already-imported article for a re-import
 * match. Only two fields are ever changed:
 *
 * - `tags`: newly-present labels from `candidateItem.tags` are merged into
 *   `existingItem.tags` via `mergeTagArrays`, which never drops a tag the
 *   user added locally that isn't present in the new label set.
 * - `starred`: forced to `true` — re-import always (re)confirms starred
 *   state.
 *
 * Every other field — including `read`, `saved`, `savedFilePath`,
 * `playbackProgress`, and anything else on `existingItem` — is carried
 * forward completely untouched, since it may have been edited locally since
 * the article was first imported.
 */
export function mergeStarredImportIntoExistingItem(
  existingItem: FeedItem,
  candidateItem: FeedItem,
): FeedItem {
  return {
    ...existingItem,
    tags: mergeTagArrays(existingItem.tags, candidateItem.tags),
    starred: true,
  };
}

/**
 * Applies a single starred-import candidate item to its target feed in
 * place: if an existing item with the same guid-or-link identity is found,
 * or the feed already fetched the article itself, it is replaced with the merged (update) form; otherwise the candidate is
 * appended as a brand-new item, unchanged from 234-01's original behavior.
 */
export function applyStarredImportCandidateToFeed(
  feed: Feed,
  candidateItem: FeedItem,
): "inserted" | "updated" {
  const existingItem =
    findMatchingFeedItem(feed.items, candidateItem) ??
    findFetchedItemByLink(feed.items, candidateItem);
  if (!existingItem) {
    feed.items.push(candidateItem);
    return "inserted";
  }

  const index = feed.items.indexOf(existingItem);
  feed.items[index] = mergeStarredImportIntoExistingItem(
    existingItem,
    candidateItem,
  );
  return "updated";
}
