import type {
  ArticleContentFirst,
  AutoQueueSettings,
  Feed,
  FeedEncoding,
  FeedKeywordRulesSettings,
} from "../../types/types";

/** The feed settings that the Edit feed window shows and saves. */
export interface EditFeedFields {
  url: string;
  title: string;
  folder: string;
  customTags: string[];
  feedEncoding: FeedEncoding;
  articleContentFirst: ArticleContentFirst | undefined;
  autoQueuePosition: AutoQueueSettings["position"] | undefined;
  autoDeleteDuration: number;
  maxItemsLimit: number;
  scanInterval: number;
  refreshTimeoutSeconds: number | undefined;
  excludeFromRefresh: boolean;
  customTemplate: string;
  feedKeywordRules: FeedKeywordRulesSettings;
}

/** Reads the window's fields from a feed, as copies the window may change. */
export function readEditFeedFields(
  feed: Feed,
  defaultMaxItems: number,
): EditFeedFields {
  return {
    url: feed.url,
    title: feed.title,
    folder: feed.folder,
    customTags: [...(feed.customTags ?? [])],
    feedEncoding: feed.feedEncoding ?? "auto",
    articleContentFirst: feed.articleContentFirst,
    autoQueuePosition: feed.autoQueue?.position,
    autoDeleteDuration: feed.autoDeleteDuration || 0,
    maxItemsLimit: feed.maxItemsLimit ?? defaultMaxItems,
    scanInterval: feed.scanInterval ?? 0,
    refreshTimeoutSeconds: feed.refreshTimeoutSeconds,
    excludeFromRefresh: !!feed.excludeFromRefresh,
    customTemplate: feed.customTemplate || "",
    feedKeywordRules: {
      overrideGlobalRules: feed.keywordRules?.overrideGlobalRules ?? false,
      includeLogic: feed.keywordRules?.includeLogic ?? "AND",
      rules: [...(feed.keywordRules?.rules ?? [])],
    },
  };
}

function isSame(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Applies the tags added and removed in the window to the feed's tags now. */
function rebaseTags(
  current: readonly string[],
  opened: readonly string[],
  live: readonly string[],
): string[] {
  const added = current.filter(
    (tag) => !opened.includes(tag) && !live.includes(tag),
  );
  const isRemoved = (tag: string): boolean =>
    opened.includes(tag) && !current.includes(tag);
  return [...live.filter((tag) => !isRemoved(tag)), ...added];
}

/**
 * The fields to write when synced files changed the feed while its window was
 * open (#2240): one changed in the window keeps its value, and any other takes
 * the feed's value now, so saving does not undo the synced change.
 */
export function rebaseEditFeedFields(
  current: EditFeedFields,
  opened: EditFeedFields,
  live: EditFeedFields,
): EditFeedFields {
  const changedElsewhere = (key: keyof EditFeedFields): boolean =>
    !isSame(live[key], opened[key]);
  const untouched = Object.fromEntries(
    (Object.keys(live) as (keyof EditFeedFields)[])
      .filter((key) => changedElsewhere(key))
      .filter((key) => isSame(current[key], opened[key]))
      .map((key) => [key, live[key]]),
  ) as Partial<EditFeedFields>;
  return {
    ...current,
    ...untouched,
    ...(changedElsewhere("customTags") && {
      customTags: rebaseTags(
        current.customTags,
        opened.customTags,
        live.customTags,
      ),
    }),
  };
}
