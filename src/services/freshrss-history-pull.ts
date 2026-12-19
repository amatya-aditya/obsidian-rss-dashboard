import type {
  FreshRssArticleBinding,
  FreshRssHeadMarker,
  FreshRssSyncContinuation,
} from "./freshrss-connection-scope-repository";
import type {
  FreshRssRemoteArticle,
  FreshRssSyncClient,
} from "./freshrss-sync-client";

export const FRESHRSS_SYNC_ARTICLES_PER_SUBSCRIPTION = 50;
export const FRESHRSS_SYNC_PAGES_PER_SUBSCRIPTION = 5;

/** A stretch of history between two imported stretches, still to be pulled. */
interface FreshRssHistoryGap {
  cursor: string;
  /** Newest article of the imported stretch below, or null when none exists. */
  stopAtArticleId: string | null;
}

/**
 * How far one subscription has been pulled. Everything from `headArticleId`
 * down is imported except the gaps, which are ordered newest first.
 */
export interface FreshRssPullPosition {
  headArticleId: string | null;
  gaps: FreshRssHistoryGap[];
}

/** The saved form of every subscription's position. */
interface FreshRssPullProgress {
  continuations: FreshRssSyncContinuation[];
  headMarkers: FreshRssHeadMarker[];
}

type FreshRssPullFailure = { outcome: "failed" | "credentials-rejected" };

type FreshRssHistoryWalk =
  | {
      outcome: "ok";
      articles: FreshRssRemoteArticle[];
      newestArticleId: string | null;
      pageCount: number;
      end:
        | { kind: "history-end" }
        | { kind: "imported-stretch" }
        | { kind: "budget"; cursor: string };
    }
  | FreshRssPullFailure;

interface FreshRssHistoryPullInput {
  remoteSubscriptionId: string;
  client: FreshRssSyncClient;
  articleBindings: readonly FreshRssArticleBinding[];
  position: FreshRssPullPosition;
  throwIfInactive(): void;
}

export function readPullPosition(
  progress: FreshRssPullProgress,
  remoteSubscriptionId: string,
): FreshRssPullPosition {
  const headArticleId =
    progress.headMarkers.find(
      (marker) => marker.remoteSubscriptionId === remoteSubscriptionId,
    )?.remoteArticleId ?? null;
  // Cursors saved before head markers existed do not say which newer articles
  // were missed, so that history is walked again from the newest article.
  if (headArticleId === null) return { headArticleId, gaps: [] };
  return {
    headArticleId,
    gaps: progress.continuations
      .filter((saved) => saved.remoteSubscriptionId === remoteSubscriptionId)
      .map((saved) => ({
        cursor: saved.cursor,
        stopAtArticleId: saved.stopAtRemoteArticleId ?? null,
      })),
  };
}

export function writePullPosition(
  progress: FreshRssPullProgress,
  remoteSubscriptionId: string,
  position: FreshRssPullPosition,
): void {
  progress.headMarkers = progress.headMarkers.filter(
    (marker) => marker.remoteSubscriptionId !== remoteSubscriptionId,
  );
  if (position.headArticleId !== null) {
    progress.headMarkers.push({
      remoteSubscriptionId,
      remoteArticleId: position.headArticleId,
    });
  }
  progress.continuations = [
    ...progress.continuations.filter(
      (saved) => saved.remoteSubscriptionId !== remoteSubscriptionId,
    ),
    ...position.gaps.map((gap) => ({
      remoteSubscriptionId,
      cursor: gap.cursor,
      ...(gap.stopAtArticleId !== null
        ? { stopAtRemoteArticleId: gap.stopAtArticleId }
        : {}),
    })),
  ];
}

/**
 * Pages down from `start.cursor` until it meets `start.stopAtArticleId`, the
 * end of the history, or the page budget. An already imported article is not a
 * reason to stop: only the position says that everything below it was pulled.
 */
async function walkHistory(
  input: FreshRssHistoryPullInput,
  start: { cursor: string | null; stopAtArticleId: string | null },
  pageBudget: number,
  seenIds: Set<string>,
): Promise<FreshRssHistoryWalk> {
  const articles: FreshRssRemoteArticle[] = [];
  let newestArticleId: string | null = null;
  let cursor = start.cursor;
  for (let pageCount = 1; ; pageCount++) {
    const idsResult = await input.client.listItemIds(
      input.remoteSubscriptionId,
      FRESHRSS_SYNC_ARTICLES_PER_SUBSCRIPTION,
      cursor ?? undefined,
    );
    input.throwIfInactive();
    if (idsResult.outcome === "auth-rejected") {
      return { outcome: "credentials-rejected" };
    }
    if (idsResult.outcome === "unavailable") return { outcome: "failed" };

    const { itemRefs, continuation } = idsResult.data;
    newestArticleId ??= itemRefs[0] ?? null;
    const requestedIds = [...new Set(itemRefs)].filter(
      (id) => !seenIds.has(id),
    );
    for (const id of requestedIds) seenIds.add(id);
    if (requestedIds.length > 0) {
      const contentsResult = await input.client.getItemContents(requestedIds);
      input.throwIfInactive();
      if (contentsResult.outcome === "auth-rejected") {
        return { outcome: "credentials-rejected" };
      }
      if (contentsResult.outcome === "unavailable") {
        return { outcome: "failed" };
      }

      const requestedIdSet = new Set(requestedIds);
      const returnedById = new Map(
        contentsResult.data
          .filter((article) => requestedIdSet.has(article.remoteArticleId))
          .map((article) => [article.remoteArticleId, article]),
      );
      if (requestedIds.some((id) => !returnedById.has(id))) {
        return { outcome: "failed" };
      }
      articles.push(...returnedById.values());
    }

    const walked = {
      outcome: "ok" as const,
      articles,
      newestArticleId,
      pageCount,
    };
    if (
      start.stopAtArticleId !== null &&
      itemRefs.includes(start.stopAtArticleId)
    ) {
      return { ...walked, end: { kind: "imported-stretch" } };
    }
    if (continuation === null) {
      return { ...walked, end: { kind: "history-end" } };
    }
    cursor = continuation;
    if (pageCount >= pageBudget) {
      return { ...walked, end: { kind: "budget", cursor } };
    }
  }
}

/**
 * Pulls the newest articles first, then spends the rest of the page budget on
 * the gaps earlier pulls left behind. A gap that fails to load keeps its saved
 * cursor and does not hold back the new articles.
 */
export async function pullSubscriptionHistory(
  input: FreshRssHistoryPullInput,
): Promise<
  | {
      outcome: "ok";
      articles: FreshRssRemoteArticle[];
      position: FreshRssPullPosition;
      backlogFailed: boolean;
    }
  | FreshRssPullFailure
> {
  const seenIds = new Set(
    input.articleBindings.map((binding) => binding.remoteArticleId),
  );
  const previousHeadId = input.position.headArticleId;
  const head = await walkHistory(
    input,
    { cursor: null, stopAtArticleId: previousHeadId },
    FRESHRSS_SYNC_PAGES_PER_SUBSCRIPTION,
    seenIds,
  );
  if (head.outcome !== "ok") return head;

  const articles = [...head.articles];
  let gaps = [...input.position.gaps];
  if (head.end.kind === "history-end") gaps = [];
  if (head.end.kind === "budget") {
    gaps.unshift({
      cursor: head.end.cursor,
      stopAtArticleId: previousHeadId,
    });
  }

  let pagesLeft = FRESHRSS_SYNC_PAGES_PER_SUBSCRIPTION - head.pageCount;
  let backlogFailed = false;
  while (gaps[0] && pagesLeft > 0) {
    const gap = gaps[0];
    const walk = await walkHistory(input, gap, pagesLeft, seenIds);
    if (walk.outcome !== "ok") {
      if (walk.outcome === "credentials-rejected") return walk;
      backlogFailed = true;
      break;
    }
    articles.push(...walk.articles);
    pagesLeft -= walk.pageCount;
    if (walk.end.kind === "history-end") gaps = [];
    else if (walk.end.kind === "imported-stretch") gaps.shift();
    else gaps[0] = { ...gap, cursor: walk.end.cursor };
  }

  return {
    outcome: "ok",
    articles,
    position: { headArticleId: head.newestArticleId, gaps },
    backlogFailed,
  };
}
