import { ItemView, type Menu, type WorkspaceLeaf } from "obsidian";
import { addSettingsItem, RSS_QUEUE_VIEW_TYPE } from "./queue-tab";
import { QueueView, type QueueViewHost } from "./queue-view";

/** The queue in a tab or window of its own, beside the dashboard (#2318). */
export class QueueTabView extends ItemView {
  private queueView: QueueView | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly host: QueueViewHost,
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
    this.queueView = new QueueView(this.host);
    this.queueView.render(container);
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.queueView?.destroy();
    this.queueView = null;
    return Promise.resolve();
  }
}
