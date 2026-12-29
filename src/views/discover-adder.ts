import { type App, Notice } from "obsidian";
import { discoverMediaType } from "../discover/discover-topics";
import { resolveAndLoadPreview } from "../modals/feed-manager/feed-preview-loader";
import { askAboutAutoQueue } from "../modals/queue-question-modal";
import type { FeedMetadata } from "../types/discover-types";
import type {
  Feed,
  FeedIngestionCandidate,
  FeedIngestionOptions,
  FeedIngestionResult,
  RssDashboardSettings,
} from "../types/types";

const ADDED_NOTICE_MS = 8000;
export const DEFAULT_FOLDER = "Uncategorized";

/** What adding feeds needs from the plugin. */
export interface DiscoverAdderHost {
  readonly app: App;
  readonly settings: RssDashboardSettings;
  readonly isMultiFeedRefreshActive: boolean;
  saveSettings(): Promise<void>;
  /** Adds one feed and resolves true when it was stored. */
  addFeed(title: string, url: string, folder: string): Promise<boolean>;
  moveFeed(feed: Feed, folder: string): Promise<void>;
  addFeeds(
    candidates: FeedIngestionCandidate[],
    options: FeedIngestionOptions,
  ): Promise<FeedIngestionResult>;
  /** Shows the folder list beside an element. */
  pickFolder(
    anchorEl: HTMLElement,
    current: string,
    onSelect: (folder: string) => void,
  ): void;
}

interface FoundFeed {
  title: string;
  url: string;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : "Unknown error";

/** Adds feeds from Discover, one after another, and tells the page about it. */
export class DiscoverAdder {
  /** What is being added now, by feed address or by the page it is found on. */
  private readonly pending = new Set<string>();
  private addedUrls: string[] = [];
  /** The feed that was found on a page, by the address of that page. */
  private readonly feedsByPage = new Map<string, string>();
  private lastAdd: Promise<void> = Promise.resolve();
  private isBulkRunning = false;

  constructor(
    private readonly plugin: DiscoverAdderHost,
    private readonly onChange: () => void,
  ) {}

  /** The added feed with this address, or the one found on this page. */
  findFeed(key: string): Feed | undefined {
    const url = this.feedsByPage.get(key) ?? key;
    return this.plugin.settings.feeds.find((feed) => feed.url === url);
  }

  isAdding(key: string): boolean {
    return this.pending.has(key);
  }

  isAddingAll(): boolean {
    return this.isBulkRunning;
  }

  add(feed: FoundFeed, folder = DEFAULT_FOLDER): Promise<void> {
    return this.enqueue(feed.url, () => this.addNow(feed, folder));
  }

  /** Adds the feed that a page or an address leads to. */
  addFromPage(page: {
    address: string;
    title?: string;
    folder?: string;
    notFound: string;
  }): Promise<void> {
    return this.enqueue(page.address, async () => {
      const { corsProxyEnabled, corsProxyUrl } = this.plugin.settings;
      let found: FoundFeed;
      try {
        const preview = await resolveAndLoadPreview(page.address, {
          corsProxyEnabled,
          corsProxyUrl,
        });
        const url = preview.finalUrl;
        found = { url, title: page.title || preview.title || url };
      } catch {
        new Notice(page.notFound);
        return;
      }
      this.feedsByPage.set(page.address, found.url);
      await this.addNow(found, page.folder ?? DEFAULT_FOLDER);
    });
  }

  async addAll(
    feeds: readonly FeedMetadata[],
    folderOf: (feed: FeedMetadata) => string,
  ): Promise<void> {
    if (this.isBulkRunning) return;
    this.isBulkRunning = true;
    this.onChange();
    try {
      const result = await this.plugin.addFeeds(
        feeds.map((feed) => ({
          title: feed.title,
          url: feed.url,
          folder: folderOf(feed),
          mediaType: discoverMediaType(feed.type),
        })),
        { mode: "update", globalOperation: true },
      );
      if (result.refused) return;
      const count = result.addedCount;
      new Notice(
        `Added ${count} feed${count === 1 ? "" : "s"}. The articles load in the background.`,
      );
      askAboutAutoQueue(
        this.plugin,
        result.queuedFeeds.map((feed) => feed.url),
      );
    } catch (error) {
      new Notice(`Failed to add feeds: ${messageOf(error)}`);
    } finally {
      this.isBulkRunning = false;
      this.onChange();
    }
  }

  chooseFolder(anchorEl: HTMLElement, url: string): void {
    const feed = this.findFeed(url);
    if (!feed) return;
    this.plugin.pickFolder(
      anchorEl,
      feed.folder,
      (folder) => void this.move(feed, folder),
    );
  }

  private async move(feed: Feed, folder: string): Promise<void> {
    await this.plugin.moveFeed(feed, folder);
    new Notice(`Moved "${feed.title}" to "${folder}"`);
  }

  /** Only one add can run at a time, so the next tap waits for its turn. */
  private enqueue(key: string, run: () => Promise<void>): Promise<void> {
    if (this.pending.has(key)) return this.lastAdd;
    this.pending.add(key);
    this.onChange();
    this.lastAdd = this.lastAdd.then(async () => {
      try {
        await run();
      } catch (error) {
        new Notice(`Failed to add feed: ${messageOf(error)}`);
      }
      this.pending.delete(key);
      this.onChange();
      if (this.pending.size > 0) return;
      const urls = this.addedUrls;
      this.addedUrls = [];
      askAboutAutoQueue(this.plugin, urls);
    });
    return this.lastAdd;
  }

  private async addNow(feed: FoundFeed, folder: string): Promise<void> {
    if (this.findFeed(feed.url)) {
      new Notice(`You already have "${feed.title}".`);
      return;
    }
    if (this.plugin.isMultiFeedRefreshActive) {
      new Notice(
        "Another feed operation is in progress. Please try again in a moment.",
      );
      return;
    }
    const isAdded = await this.plugin.addFeed(feed.title, feed.url, folder);
    // A failed or stopped add has already said why.
    if (!isAdded) return;
    this.addedUrls.push(feed.url);
    // The plugin may have chosen a folder for podcasts, videos or Small Web.
    this.showAdded(feed, this.findFeed(feed.url)?.folder || folder);
  }

  private showAdded(feed: FoundFeed, folder: string): void {
    new Notice(
      createFragment((fragment) => {
        fragment.createSpan({ text: `Added "${feed.title}" to ${folder}` });
        const button = fragment.createEl("button", {
          cls: "rss-dashboard-queue-notice-button",
          text: "Move",
          attr: { type: "button" },
        });
        button.addEventListener("click", () =>
          this.chooseFolder(button, feed.url),
        );
      }),
      ADDED_NOTICE_MS,
    );
  }
}
