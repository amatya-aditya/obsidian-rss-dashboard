import type { Feed, FeedItem } from "../types/types";
import { canonicalizeItemIdentityUrl } from "../utils/url-utils";
import { mergeTagArrays } from "../utils/tag-utils";
import { mergeFeedHistoryItems } from "./feed-parser/feed-retention";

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

function isSameArticle(
  a: Pick<FeedItem, "link" | "title" | "pubDate">,
  b: Pick<FeedItem, "link" | "title" | "pubDate">,
): boolean {
  const link = canonicalizeItemIdentityUrl(a.link || "");
  const title = a.title?.trim();
  return (
    !!link &&
    !!title &&
    canonicalizeItemIdentityUrl(b.link || "") === link &&
    b.title?.trim() === title &&
    publishedTogether(a, b)
  );
}

/**
 * Adds what the export lacked, such as podcast audio or a cover. Every value
 * the import already has stays, including its guid, which keys its saved state.
 */
function fillImportFromFeed(imported: FeedItem, fetched: FeedItem): FeedItem {
  const own = Object.fromEntries(
    Object.entries(imported).filter(
      ([, value]) => value !== undefined && value !== "",
    ),
  );
  return { ...fetched, ...own, starredImportFeedGuid: fetched.guid };
}

/**
 * Recognizes articles that were imported as starred before the feed supplied
 * them (#2180), so a fetch does not add a second copy. Returns both lists with
 * each recognized copy moved out of `fetched` and into its import.
 *
 * The first match needs the same link, title and publish time, and no other
 * article on either side that shares all three. In any doubt both are kept.
 *
 * @param stored Items the feed holds that this fetch did not match by ID
 * @param fetched Items of this fetch that the feed does not hold by ID
 * @param matchedById Items on both sides, which can only make a match doubtful
 */
export function absorbFetchedCopiesOfImports(
  stored: readonly FeedItem[],
  fetched: readonly FeedItem[],
  matchedById: readonly FeedItem[],
): { stored: FeedItem[]; fetched: FeedItem[] } {
  const absorbed = new Set<FeedItem>();

  const findCopy = (imported: FeedItem): FeedItem | undefined => {
    const feedGuid = imported.starredImportFeedGuid;
    if (feedGuid) return fetched.find((item) => item.guid === feedGuid);

    const copies = fetched.filter((item) => isSameArticle(imported, item));
    if (copies.length !== 1) return undefined;
    const isShared = [...stored, ...matchedById].some(
      (item) => item !== imported && isSameArticle(imported, item),
    );
    return isShared ? undefined : copies[0];
  };

  const nextStored = stored.map((item) => {
    if (item.starredImportedAt === undefined) return item;
    const copy = findCopy(item);
    if (!copy || absorbed.has(copy)) return item;
    absorbed.add(copy);
    return fillImportFromFeed(item, copy);
  });

  return {
    stored: nextStored,
    fetched: fetched.filter((item) => !absorbed.has(item)),
  };
}

/**
 * Merges a feed's first fetch into the items it already holds, such as starred
 * ones imported while that fetch was still waiting. Stored items win.
 */
export function mergeFirstFetchItems(
  fetchedItems: readonly FeedItem[],
  storedItems: readonly FeedItem[],
): FeedItem[] {
  const storedKeys = new Set(storedItems.map(identityKey));
  const fetchedKeys = new Set(fetchedItems.map(identityKey));
  const isStored = (item: FeedItem) => storedKeys.has(identityKey(item));
  const isFetched = (item: FeedItem) => fetchedKeys.has(identityKey(item));

  const matchedById = storedItems.filter(isFetched);
  const { stored, fetched } = absorbFetchedCopiesOfImports(
    storedItems.filter((item) => !isFetched(item)),
    fetchedItems.filter((item) => !isStored(item)),
    matchedById,
  );
  return mergeFeedHistoryItems(fetched, [...matchedById, ...stored]);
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
