import { ItemView, type WorkspaceLeaf } from "obsidian";
import { RSS_DASHBOARD_VIEW_TYPE } from "./dashboard-view";

/** The tabs that Discover and Kagi Smallweb had before 3.0 (#2322). */
export const OLD_DISCOVER_VIEW_TYPES = [
  "rss-discover-view",
  "rss-smallweb-view",
];

/** Replaces a tab saved by an older version with the dashboard on Discover. */
export class DiscoverRedirectView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly viewType: string,
    private readonly openDiscover: () => Promise<void>,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return this.viewType;
  }

  getDisplayText(): string {
    return "RSS Discover";
  }

  getIcon(): string {
    return "compass";
  }

  onOpen(): Promise<void> {
    // The leaf cannot change its view while it is still opening this one.
    window.setTimeout(() => void this.redirect(), 0);
    return Promise.resolve();
  }

  private async redirect(): Promise<void> {
    const { leaf } = this;
    if (leaf.view !== this) return;
    const { workspace } = this.app;
    if (workspace.getLeavesOfType(RSS_DASHBOARD_VIEW_TYPE).length > 0) {
      leaf.detach();
    } else {
      await leaf.setViewState({ type: RSS_DASHBOARD_VIEW_TYPE, active: true });
    }
    await this.openDiscover();
  }
}
