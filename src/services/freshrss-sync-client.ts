import { isRecord, isRejectedStatus } from "./freshrss-type-guards";
import type { FreshRssHttpClient } from "./freshrss-connection-service";

export type FreshRssRequestOutcome<T> =
  | { outcome: "ok"; data: T }
  | { outcome: "auth-rejected" }
  | { outcome: "unavailable" };

export interface FreshRssSubscription {
  remoteSubscriptionId: string;
  title: string;
  url: string;
  categoryLabel: string | null;
}

export interface FreshRssItemIdsPage {
  itemRefs: string[];
  continuation: string | null;
}

export interface FreshRssRemoteArticle {
  remoteArticleId: string;
  guid: string;
  title: string;
  link: string | null;
  content: string | null;
  author: string | null;
  publishedMs: number | null;
}

const GOOGLE_READER_ITEM_ID_PREFIX = "tag:google.com,2005:reader/item/";

function canonicalItemId(id: string): string {
  if (!/^\d{1,20}$/.test(id)) return id;

  const hex = BigInt(id).toString(16);
  if (hex.length > 16) return id;
  return `${GOOGLE_READER_ITEM_ID_PREFIX}${hex.padStart(16, "0")}`;
}

function freshRssItemId(id: string): string {
  if (!id.startsWith(GOOGLE_READER_ITEM_ID_PREFIX)) return id;

  const hex = id.slice(GOOGLE_READER_ITEM_ID_PREFIX.length);
  if (!/^[\da-f]+$/i.test(hex)) return id;
  return BigInt(`0x${hex}`).toString(10);
}

function parseSubscriptionListResponse(
  text: string,
): FreshRssSubscription[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.subscriptions)) {
      return null;
    }

    const subscriptions: FreshRssSubscription[] = [];
    for (const entry of parsed.subscriptions) {
      if (
        !isRecord(entry) ||
        typeof entry.id !== "string" ||
        !entry.id ||
        typeof entry.url !== "string" ||
        !entry.url.trim()
      ) {
        return null;
      }
      const firstCategory = Array.isArray(entry.categories)
        ? entry.categories.find(
            (category): category is Record<string, unknown> =>
              isRecord(category) &&
              typeof category.label === "string" &&
              Boolean(category.label),
          )
        : undefined;
      subscriptions.push({
        remoteSubscriptionId: entry.id,
        title: typeof entry.title === "string" ? entry.title : entry.id,
        url: entry.url,
        categoryLabel:
          firstCategory && typeof firstCategory.label === "string"
            ? firstCategory.label
            : null,
      });
    }

    return subscriptions;
  } catch {
    return null;
  }
}

function parseItemIdsResponse(
  text: string,
  limit: number,
): FreshRssItemIdsPage | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.itemRefs)) return null;

    const itemRefs: string[] = [];
    for (const entry of parsed.itemRefs) {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) {
        return null;
      }
      itemRefs.push(canonicalItemId(entry.id));
    }

    return {
      itemRefs: itemRefs.slice(0, Math.max(0, Math.floor(limit))),
      continuation:
        typeof parsed.continuation === "string" && parsed.continuation
          ? parsed.continuation
          : null,
    };
  } catch {
    return null;
  }
}

function firstHref(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const first = value.find(
    (entry): entry is Record<string, unknown> =>
      isRecord(entry) && typeof entry.href === "string" && Boolean(entry.href),
  );
  return first && typeof first.href === "string" ? first.href : null;
}

function parseItemContentsResponse(
  text: string,
): FreshRssRemoteArticle[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.items)) return null;

    const articles: FreshRssRemoteArticle[] = [];
    for (const entry of parsed.items) {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) {
        return null;
      }

      const content =
        isRecord(entry.content) && typeof entry.content.content === "string"
          ? entry.content.content
          : isRecord(entry.summary) && typeof entry.summary.content === "string"
            ? entry.summary.content
            : null;
      const candidatePublishedMs =
        typeof entry.published === "number" && Number.isFinite(entry.published)
          ? entry.published * 1000
          : null;
      const publishedMs =
        candidatePublishedMs !== null &&
        Number.isFinite(new Date(candidatePublishedMs).getTime())
          ? candidatePublishedMs
          : null;

      articles.push({
        remoteArticleId: entry.id,
        guid: entry.id,
        title: typeof entry.title === "string" ? entry.title : "",
        link: firstHref(entry.alternate) ?? firstHref(entry.canonical),
        content,
        author: typeof entry.author === "string" ? entry.author : null,
        publishedMs,
      });
    }

    return articles;
  } catch {
    return null;
  }
}

/** Read-only Google Reader client; the caller controls request ordering. */
export class FreshRssSyncClient {
  constructor(
    private readonly httpClient: FreshRssHttpClient,
    private readonly endpoint: string,
    private readonly authToken: string,
    private readonly signal?: AbortSignal,
  ) {}

  private authHeaders(): Record<string, string> {
    return { Authorization: `GoogleLogin auth=${this.authToken}` };
  }

  public async listSubscriptions(): Promise<
    FreshRssRequestOutcome<FreshRssSubscription[]>
  > {
    try {
      const response = await this.httpClient.request({
        url: `${this.endpoint}/reader/api/0/subscription/list?output=json`,
        method: "GET",
        headers: this.authHeaders(),
        ...(this.signal ? { signal: this.signal } : {}),
      });
      if (isRejectedStatus(response.status))
        return { outcome: "auth-rejected" };
      if (response.status !== 200) return { outcome: "unavailable" };

      const subscriptions = parseSubscriptionListResponse(response.text);
      return subscriptions
        ? { outcome: "ok", data: subscriptions }
        : { outcome: "unavailable" };
    } catch {
      return { outcome: "unavailable" };
    }
  }

  public async listItemIds(
    remoteSubscriptionId: string,
    limit: number,
    continuation?: string,
  ): Promise<FreshRssRequestOutcome<FreshRssItemIdsPage>> {
    try {
      const continuationParam = continuation
        ? `&c=${encodeURIComponent(continuation)}`
        : "";
      const response = await this.httpClient.request({
        url: `${this.endpoint}/reader/api/0/stream/items/ids?output=json&n=${limit}&s=${encodeURIComponent(remoteSubscriptionId)}${continuationParam}`,
        method: "GET",
        headers: this.authHeaders(),
        ...(this.signal ? { signal: this.signal } : {}),
      });
      if (isRejectedStatus(response.status))
        return { outcome: "auth-rejected" };
      if (response.status !== 200) return { outcome: "unavailable" };

      const page = parseItemIdsResponse(response.text, limit);
      return page ? { outcome: "ok", data: page } : { outcome: "unavailable" };
    } catch {
      return { outcome: "unavailable" };
    }
  }

  public async getItemContents(
    remoteArticleIds: string[],
  ): Promise<FreshRssRequestOutcome<FreshRssRemoteArticle[]>> {
    if (remoteArticleIds.length === 0) return { outcome: "ok", data: [] };

    try {
      const body = [
        "output=json",
        ...remoteArticleIds.map(
          (id) => `i=${encodeURIComponent(freshRssItemId(id))}`,
        ),
      ].join("&");
      const response = await this.httpClient.request({
        url: `${this.endpoint}/reader/api/0/stream/items/contents`,
        method: "POST",
        body,
        headers: {
          ...this.authHeaders(),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        ...(this.signal ? { signal: this.signal } : {}),
      });
      if (isRejectedStatus(response.status))
        return { outcome: "auth-rejected" };
      if (response.status !== 200) return { outcome: "unavailable" };

      const articles = parseItemContentsResponse(response.text);
      return articles
        ? { outcome: "ok", data: articles }
        : { outcome: "unavailable" };
    } catch {
      return { outcome: "unavailable" };
    }
  }
}
