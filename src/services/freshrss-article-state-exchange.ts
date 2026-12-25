import type { Feed } from "../types/types";
import type { FreshRssArticleBinding } from "./freshrss-connection-scope-repository";
import {
  freshRssStateChangeKey,
  type FreshRssSeenState,
  type FreshRssSeenStates,
  type FreshRssStateChange,
  type FreshRssUnsentChange,
} from "./freshrss-device-state";
import type {
  FreshRssArticleState,
  FreshRssArticleStateField,
  FreshRssSyncClient,
} from "./freshrss-sync-client";

const SEND_BATCH_SIZE = 100;
const CHECK_BATCH_SIZE = 50;

/**
 * How long a change waits for its article to be linked. The links can arrive
 * later through sync; an article FreshRSS never delivered is never linked.
 */
const UNLINKED_CHANGE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const FIELDS: readonly FreshRssArticleStateField[] = ["read", "starred"];

export type FreshRssStateClient = Pick<
  FreshRssSyncClient,
  "listState" | "getItemContents" | "getWriteToken" | "setArticleState"
>;

/** The IDs FreshRSS lists as unread and as starred at one moment. */
export interface FreshRssServerLists {
  unread: ReadonlySet<string>;
  starred: ReadonlySet<string>;
}

type ServerListsResult =
  | { outcome: "ok"; lists: FreshRssServerLists }
  | { outcome: "too-many" }
  | { outcome: "unavailable" };

export interface FreshRssStateExchange {
  outcome: "exchanged" | "too-many" | "unavailable";
  /** Changes that need no further sending: confirmed, or without an article. */
  settled: FreshRssUnsentChange[];
  sentCount: number;
  /** Articles with an unsent change that the server no longer has. */
  goneCount: number;
  /** What changed on the server since this device last looked. */
  received: FreshRssStateChange[];
  /** Null when the server state could not be read; the earlier one stays valid. */
  seen: FreshRssSeenStates | null;
}

export interface LinkedArticle {
  feedId: string;
  guid: string;
  remoteArticleId: string;
  state: FreshRssArticleState;
}

function articleKey(feedId: string, guid: string): string {
  return JSON.stringify([feedId, guid]);
}

/** The articles this vault holds that are linked to a FreshRSS article. */
export function listLinkedArticles(
  feeds: readonly Feed[],
  bindings: readonly FreshRssArticleBinding[],
): LinkedArticle[] {
  const remoteIds = mapRemoteIds(bindings);
  return feeds.flatMap((feed) => {
    const { feedId } = feed;
    if (!feedId) return [];
    return feed.items.flatMap((item) => {
      const remoteArticleId = remoteIds.get(articleKey(feedId, item.guid));
      return remoteArticleId
        ? [
            {
              feedId,
              guid: item.guid,
              remoteArticleId,
              state: {
                read: item.read === true,
                starred: item.starred === true,
              },
            },
          ]
        : [];
    });
  });
}

function mapRemoteIds(
  bindings: readonly FreshRssArticleBinding[],
): Map<string, string> {
  return new Map(
    bindings.map((binding) => [
      articleKey(binding.feedId, binding.guid),
      binding.remoteArticleId,
    ]),
  );
}

export async function readServerLists(
  client: FreshRssStateClient,
): Promise<ServerListsResult> {
  const unread = await client.listState("unread");
  if (unread.outcome !== "ok") return { outcome: unread.outcome };
  const starred = await client.listState("starred");
  if (starred.outcome !== "ok") return { outcome: starred.outcome };
  return {
    outcome: "ok",
    lists: { unread: unread.articleIds, starred: starred.articleIds },
  };
}

export function toSeenState(
  lists: FreshRssServerLists,
  remoteArticleId: string,
): FreshRssSeenState {
  return {
    unread: lists.unread.has(remoteArticleId),
    starred: lists.starred.has(remoteArticleId),
  };
}

/**
 * True or false when a list names the article, otherwise null: an article
 * missing from a list can also be deleted, or in a feed FreshRSS hides there.
 */
function listedValue(
  lists: FreshRssServerLists,
  remoteArticleId: string,
  field: FreshRssArticleStateField,
): boolean | null {
  if (field === "read") {
    return lists.unread.has(remoteArticleId) ? false : null;
  }
  return lists.starred.has(remoteArticleId) ? true : null;
}

/** Asks for the articles themselves. Null when a request failed. */
async function readArticleStates(
  client: FreshRssStateClient,
  remoteArticleIds: readonly string[],
  throwIfInactive: () => void,
): Promise<Map<string, FreshRssArticleState> | null> {
  const states = new Map<string, FreshRssArticleState>();
  const ids = [...new Set(remoteArticleIds)];
  for (let start = 0; start < ids.length; start += CHECK_BATCH_SIZE) {
    const result = await client.getItemContents(
      ids.slice(start, start + CHECK_BATCH_SIZE),
    );
    throwIfInactive();
    if (result.outcome !== "ok") return null;
    for (const article of result.data) {
      states.set(article.remoteArticleId, article.state);
    }
  }
  return states;
}

interface PendingSend {
  change: FreshRssUnsentChange;
  remoteArticleId: string;
}

interface SendResult {
  settled: FreshRssUnsentChange[];
  sentCount: number;
  goneCount: number;
  /** The server state after sending. */
  lists: FreshRssServerLists;
}

/** Splits off the changes whose article is not linked, dropping the expired ones. */
function resolveUnsent(
  unsent: readonly FreshRssUnsentChange[],
  bindings: readonly FreshRssArticleBinding[],
  now: number,
): { pending: PendingSend[]; expired: FreshRssUnsentChange[] } {
  const remoteIds = mapRemoteIds(bindings);
  const pending: PendingSend[] = [];
  const expired: FreshRssUnsentChange[] = [];
  for (const change of unsent) {
    const remoteArticleId = remoteIds.get(
      articleKey(change.feedId, change.guid),
    );
    if (remoteArticleId) pending.push({ change, remoteArticleId });
    else if (now - change.changedAt > UNLINKED_CHANGE_LIFETIME_MS) {
      expired.push(change);
    }
  }
  return { pending, expired };
}

/** Sorts changes by whether the server already has them, lacks them, or lost the article. */
async function compareWithServer(
  client: FreshRssStateClient,
  pending: readonly PendingSend[],
  lists: FreshRssServerLists,
  throwIfInactive: () => void,
): Promise<{
  matching: PendingSend[];
  different: PendingSend[];
  gone: PendingSend[];
} | null> {
  const valueOf = ({ change, remoteArticleId }: PendingSend) =>
    listedValue(lists, remoteArticleId, change.field);
  const states = await readArticleStates(
    client,
    pending
      .filter((entry) => valueOf(entry) === null)
      .map((entry) => entry.remoteArticleId),
    throwIfInactive,
  );
  if (!states) return null;
  const matching: PendingSend[] = [];
  const different: PendingSend[] = [];
  const gone: PendingSend[] = [];
  for (const entry of pending) {
    const { field, value } = entry.change;
    const current =
      valueOf(entry) ?? states.get(entry.remoteArticleId)?.[field];
    if (current === undefined) gone.push(entry);
    else if (current === value) matching.push(entry);
    else different.push(entry);
  }
  return { matching, different, gone };
}

/** Sends the changes in batches. Stops at the first failure; the rest wait. */
async function sendChanges(
  client: FreshRssStateClient,
  changes: readonly PendingSend[],
  throwIfInactive: () => void,
): Promise<void> {
  const token = await client.getWriteToken();
  throwIfInactive();
  if (token.outcome !== "ok") return;
  for (const field of FIELDS) {
    for (const value of [true, false]) {
      const ids = changes
        .filter(
          ({ change }) => change.field === field && change.value === value,
        )
        .map(({ remoteArticleId }) => remoteArticleId);
      for (let start = 0; start < ids.length; start += SEND_BATCH_SIZE) {
        const result = await client.setArticleState(
          ids.slice(start, start + SEND_BATCH_SIZE),
          field,
          value,
          token.data,
        );
        throwIfInactive();
        if (result.outcome !== "ok") return;
      }
    }
  }
}

/** Null when the server state could not be read. */
async function deliverUnsent(
  input: FreshRssStateExchangeInput,
  lists: FreshRssServerLists,
): Promise<SendResult | null> {
  const { client, throwIfInactive } = input;
  const { pending, expired } = resolveUnsent(
    input.unsent,
    input.articleBindings,
    Date.now(),
  );
  const before = await compareWithServer(
    client,
    pending,
    lists,
    throwIfInactive,
  );
  if (!before) return null;
  const settled = [
    ...expired,
    ...[...before.matching, ...before.gone].map(({ change }) => change),
  ];
  const goneCount = new Set(
    before.gone.map(({ remoteArticleId }) => remoteArticleId),
  ).size;
  if (before.different.length === 0) {
    return { settled, sentCount: 0, goneCount, lists };
  }

  await sendChanges(client, before.different, throwIfInactive);
  // FreshRSS answers OK even when nothing changed, so only its state confirms.
  const reread = await readServerLists(client);
  throwIfInactive();
  if (reread.outcome !== "ok") return null;
  const after = await compareWithServer(
    client,
    before.different,
    reread.lists,
    throwIfInactive,
  );
  if (!after) return null;
  return {
    settled: [...settled, ...after.matching.map(({ change }) => change)],
    sentCount: after.matching.length,
    goneCount,
    lists: reread.lists,
  };
}

/**
 * Finds what changed on the server since this device last looked. A server
 * value that only differs from the local one is not a change: another device
 * can hold a change that it has not sent yet, and it must not be undone here.
 */
async function collectReceived(
  input: FreshRssStateExchangeInput,
  lists: FreshRssServerLists,
): Promise<{ received: FreshRssStateChange[]; seen: FreshRssSeenStates }> {
  const linked = listLinkedArticles(input.feeds, input.articleBindings);
  const seen: FreshRssSeenStates = new Map();
  const received: FreshRssStateChange[] = [];
  const unclear: {
    article: LinkedArticle;
    field: FreshRssArticleStateField;
  }[] = [];
  for (const article of linked) {
    const { remoteArticleId } = article;
    const current = toSeenState(lists, remoteArticleId);
    const previous = input.seen?.get(remoteArticleId);
    seen.set(remoteArticleId, current);
    if (!previous) continue;
    for (const field of FIELDS) {
      const changed =
        field === "read"
          ? previous.unread !== current.unread
          : previous.starred !== current.starred;
      if (!changed) continue;
      const value = listedValue(lists, remoteArticleId, field);
      if (value === null) {
        // It left the list, so it now holds the other value, or is gone.
        if (article.state[field] !== (field === "read")) {
          unclear.push({ article, field });
        }
      } else if (article.state[field] !== value) {
        received.push({
          feedId: article.feedId,
          guid: article.guid,
          field,
          value,
        });
      }
    }
  }

  const states = await readArticleStates(
    input.client,
    unclear.map(({ article }) => article.remoteArticleId),
    input.throwIfInactive,
  );
  for (const { article, field } of unclear) {
    const { feedId, guid, remoteArticleId } = article;
    if (!states) {
      // Not known yet: keep the earlier state, so the next refresh asks again.
      const previous = input.seen?.get(remoteArticleId);
      if (previous) seen.set(remoteArticleId, previous);
      continue;
    }
    const value = states.get(remoteArticleId)?.[field];
    if (value !== undefined && value !== article.state[field]) {
      received.push({ feedId, guid, field, value });
    }
  }
  return { received, seen };
}

export interface FreshRssStateExchangeInput {
  client: FreshRssStateClient;
  feeds: readonly Feed[];
  articleBindings: readonly FreshRssArticleBinding[];
  unsent: readonly FreshRssUnsentChange[];
  /** Null on this device's first refresh with two-way sync on. */
  seen: FreshRssSeenStates | null;
  throwIfInactive: () => void;
}

function failedExchange(
  outcome: "too-many" | "unavailable",
): FreshRssStateExchange {
  return {
    outcome,
    settled: [],
    sentCount: 0,
    goneCount: 0,
    received: [],
    seen: null,
  };
}

/** Sends this device's changes, then collects the server's. Changes no local state. */
export async function exchangeArticleStates(
  input: FreshRssStateExchangeInput,
): Promise<FreshRssStateExchange> {
  const before = await readServerLists(input.client);
  input.throwIfInactive();
  if (before.outcome !== "ok") return failedExchange(before.outcome);
  const delivered = await deliverUnsent(input, before.lists);
  if (!delivered) return failedExchange("unavailable");
  const waiting = new Set(
    input.unsent
      .filter((change) => !delivered.settled.includes(change))
      .map(freshRssStateChangeKey),
  );
  const { received, seen } = await collectReceived(input, delivered.lists);
  return {
    outcome: "exchanged",
    settled: delivered.settled,
    sentCount: delivered.sentCount,
    goneCount: delivered.goneCount,
    received: received.filter(
      (change) => !waiting.has(freshRssStateChangeKey(change)),
    ),
    seen,
  };
}

export interface FreshRssFirstExchangePlan {
  /** Articles whose state will change on the server. */
  serverReadCount: number;
  serverStarredCount: number;
  /** Articles whose state will change in this vault. */
  localReadCount: number;
  localStarredCount: number;
  /** What this device has to send. */
  changes: FreshRssStateChange[];
  /**
   * The seen state to start from. Where the server has a mark this vault
   * lacks, it holds the opposite, so the next refresh receives that mark.
   */
  seen: FreshRssSeenStates;
}

/**
 * Compares both sides before two-way sync is turned on. An article read or
 * starred on either side becomes so on both, and a change left unsent from an
 * earlier time keeps its value. Null when the server state could not be read.
 */
export async function planFirstExchange(input: {
  client: FreshRssStateClient;
  feeds: readonly Feed[];
  articleBindings: readonly FreshRssArticleBinding[];
  unsent: readonly FreshRssUnsentChange[];
  throwIfInactive: () => void;
}): Promise<
  FreshRssFirstExchangePlan | { outcome: "too-many" | "unavailable" }
> {
  const { client, throwIfInactive } = input;
  const listed = await readServerLists(client);
  throwIfInactive();
  if (listed.outcome !== "ok") return { outcome: listed.outcome };
  const { lists } = listed;
  const articles = listLinkedArticles(input.feeds, input.articleBindings);
  const unsent = new Map(
    input.unsent.map((change) => [freshRssStateChangeKey(change), change]),
  );
  const wantedValue = (
    { feedId, guid, state }: LinkedArticle,
    field: FreshRssArticleStateField,
  ) =>
    unsent.get(freshRssStateChangeKey({ feedId, guid, field }))?.value ??
    state[field];
  const states = await readArticleStates(
    client,
    articles
      .filter(
        (article) =>
          (!wantedValue(article, "read") &&
            !lists.unread.has(article.remoteArticleId)) ||
          (wantedValue(article, "starred") &&
            !lists.starred.has(article.remoteArticleId)),
      )
      .map((article) => article.remoteArticleId),
    throwIfInactive,
  );
  if (!states) return { outcome: "unavailable" };

  const plan: FreshRssFirstExchangePlan = {
    serverReadCount: 0,
    serverStarredCount: 0,
    localReadCount: 0,
    localStarredCount: 0,
    changes: [],
    seen: new Map(),
  };
  for (const article of articles) {
    const { feedId, guid, remoteArticleId } = article;
    const seen = toSeenState(lists, remoteArticleId);
    plan.seen.set(remoteArticleId, seen);
    for (const field of FIELDS) {
      const server =
        listedValue(lists, remoteArticleId, field) ??
        states.get(remoteArticleId)?.[field];
      // Unknown means both agree already, or the server lost the article.
      const wanted = wantedValue(article, field);
      if (server === undefined || server === wanted) continue;
      const isUnsent = unsent.has(
        freshRssStateChangeKey({ feedId, guid, field }),
      );
      if (wanted || isUnsent) {
        if (!isUnsent) {
          plan.changes.push({ feedId, guid, field, value: true });
        }
        if (field === "read") plan.serverReadCount += 1;
        else plan.serverStarredCount += 1;
      } else if (field === "read") {
        seen.unread = true;
        plan.localReadCount += 1;
      } else {
        seen.starred = false;
        plan.localStarredCount += 1;
      }
    }
  }
  return plan;
}
