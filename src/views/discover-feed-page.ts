import { type App, Menu } from "obsidian";
import { renderListView } from "../components/article-list/views/list-view";
import {
  parseFeedPreviewXml,
  type FeedPreviewArticle,
} from "../modals/feed-preview-parser";
import { fetchFeedXml } from "../services/feed-parser";
import type { FeedMetadata } from "../types/discover-types";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { closeOnAndroidBack } from "../utils/android-back-guard";
import { feedProxyFromSettings } from "../utils/proxy-utils";

export interface DiscoverFeedPageHost {
  app: App;
  getSettings: () => RssDashboardSettings;
  /** Runs when the articles have arrived, or could not be loaded. */
  onLoaded: () => void;
  onBack: () => void;
  openLink: (url: string) => void;
}

function toItem(article: FeedPreviewArticle, feed: FeedMetadata): FeedItem {
  return {
    title: article.title || "Untitled",
    link: article.link,
    description: article.description,
    pubDate: article.pubDate,
    guid: article.link || article.title,
    feedTitle: feed.title,
    feedUrl: feed.url,
    coverImage: "",
  };
}

/** The latest articles of a feed that may not be added. Stores nothing. */
export class DiscoverFeedPage {
  private items: FeedItem[] = [];
  private error: string | null = null;
  private isLoading = true;
  private isClosed = false;
  private releaseBack: (() => void) | null = null;

  constructor(
    readonly feed: FeedMetadata,
    private readonly host: DiscoverFeedPageHost,
  ) {
    this.catchBack(true);
    void this.load();
  }

  close(): void {
    this.isClosed = true;
    this.catchBack(false);
  }

  /** Takes the next Android Back press, unless another page is in front. */
  catchBack(isWanted: boolean): void {
    if (!isWanted) {
      this.releaseBack?.();
      this.releaseBack = null;
    } else if (!this.releaseBack && !this.isClosed) {
      this.releaseBack = closeOnAndroidBack(this.host.app, () => {
        this.releaseBack = null;
        this.host.onBack();
      });
    }
  }

  render(parent: HTMLElement): void {
    if (this.feed.summary) {
      parent.createDiv({
        cls: "rss-dashboard-discover-note",
        text: this.feed.summary,
      });
    }
    if (this.isLoading || this.error !== null || this.items.length === 0) {
      this.renderMessage(parent);
      return;
    }
    this.renderArticles(parent);
  }

  private async load(): Promise<void> {
    this.isLoading = true;
    this.error = null;
    try {
      const xml = await fetchFeedXml(
        this.feed.url,
        feedProxyFromSettings(this.host.getSettings()),
      );
      this.items = parseFeedPreviewXml(xml).map((article) =>
        toItem(article, this.feed),
      );
    } catch (error) {
      this.error = error instanceof Error ? error.message : "Unknown error";
    }
    this.isLoading = false;
    if (!this.isClosed) this.host.onLoaded();
  }

  private renderMessage(parent: HTMLElement): void {
    const message = parent.createDiv({
      cls: "rss-dashboard-discover-empty",
      attr: { role: this.error === null ? "status" : "alert" },
    });
    if (this.error === null) {
      message.setText(
        this.isLoading ? "Loading articles…" : "This feed has no articles.",
      );
      return;
    }
    message.createDiv({ text: `The feed could not be loaded: ${this.error}` });
    message
      .createEl("button", { text: "Try again", attr: { type: "button" } })
      .addEventListener("click", () => {
        void this.load();
        this.host.onLoaded();
      });
  }

  private renderArticles(parent: HTMLElement): void {
    const settings = this.host.getSettings();
    const list = parent.createDiv(
      "rss-dashboard-articles-list rss-dashboard-list-view",
    );
    list.toggleClass(
      "rss-dashboard-compact-list",
      settings.display.listDensity === "compact",
    );
    renderListView(
      list,
      this.items,
      {
        selectedArticle: null,
        showFeedSource: false,
        showListToolbar: false,
        listToolbarStyle: "minimal",
        settings,
        highlightService: null,
        callbacks: { onArticleClick: (item) => this.host.openLink(item.link) },
      },
      {
        renderFeedIcon: () => {},
        createArticleActionButtons: () => {},
        showArticleContextMenu: (event, item) => this.openMenu(event, item),
      },
    );
  }

  private openMenu(event: MouseEvent, item: FeedItem): void {
    new Menu()
      .addItem((entry) =>
        entry
          .setTitle("Open in browser")
          .setIcon("external-link")
          .onClick(() => this.host.openLink(item.link)),
      )
      .showAtMouseEvent(event);
  }
}
