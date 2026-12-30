import { ItemView, type Menu, type WorkspaceLeaf } from "obsidian";
import {
  openAfterArticleLoad,
  type ArticleLoadStatus,
} from "./articles-loading";
import { addSettingsItem, RSS_QUEUE_VIEW_TYPE } from "./queue-tab";
import { QueueView, type QueueViewHost } from "./queue-view";

/** The queue in a tab or window of its own, beside the dashboard (#2318). */
export class QueueTabView extends ItemView {
  private queueView: QueueView | null = null;
  private cancelWaitForArticles: (() => void) | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly host: QueueViewHost & { articles?: ArticleLoadStatus },
  ) {
    super(leaf);
  }

  getViewType(): string {
    return RSS_QUEUE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Queue";
  }

  getIcon(): string {
    return "list-music";
  }

  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (source === "more-options") {
      addSettingsItem(menu, "Queue settings", () => this.host.openSettings());
    }
  }

  onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("rss-dashboard-queue-tab");
    const { articles } = this.host;
    if (articles?.areArticlesLoading) {
      this.cancelWaitForArticles = openAfterArticleLoad(
        articles,
        container,
        () => this.showQueue(container),
      );
    } else {
      this.showQueue(container);
    }
    return Promise.resolve();
  }

  private showQueue(container: HTMLElement): void {
    this.queueView = new QueueView(this.host);
    this.queueView.render(container);
  }

  onClose(): Promise<void> {
    this.cancelWaitForArticles?.();
    this.queueView?.destroy();
    this.queueView = null;
    return Promise.resolve();
  }
}
