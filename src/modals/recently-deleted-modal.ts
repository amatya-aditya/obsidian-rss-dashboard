import { type App, Notice, Setting } from "obsidian";
import type { RecentlyDeletedArticle } from "../services/recently-deleted-store";
import { AccessibleModal } from "../utils/accessible-modal";
import { formatRelativeTime } from "../utils/platform-utils";

/** More rows than this make the window slow to open on a phone. */
const ROWS_AT_ONCE = 50;

export interface RecentlyDeletedSource {
  list: () => Promise<RecentlyDeletedArticle[]>;
  hasFeed: (article: RecentlyDeletedArticle) => boolean;
  /** Returns false when the article could not be put back. */
  restore: (article: RecentlyDeletedArticle) => boolean;
}

function describeCount(total: number, found: number): string {
  const all = `${total.toLocaleString()} deleted article${total === 1 ? "" : "s"}`;
  return found === total ? all : `${found.toLocaleString()} of ${all}`;
}

/** Lists the articles deleted on this device, each with a Restore button. */
export class RecentlyDeletedModal extends AccessibleModal {
  private articles: RecentlyDeletedArticle[] = [];
  private query = "";
  private shownRows = ROWS_AT_ONCE;
  private listEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly source: RecentlyDeletedSource,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Recently deleted articles" });
    contentEl.createEl("p", {
      text: "A deleted article is deleted on all your devices. This list shows what you deleted on this device in the last 30 days. An article you restore comes back on all your devices.",
    });
    void this.load();
  }

  onClose(): void {
    this.listEl = null;
    this.countEl = null;
    this.contentEl.empty();
  }

  private async load(): Promise<void> {
    try {
      this.articles = await this.source.list();
    } catch (error) {
      console.error("[RSS Dashboard] Could not read deleted articles:", error);
      this.contentEl.createEl("p", {
        text: "The list could not be read on this device.",
      });
      return;
    }
    if (this.articles.length > 0) {
      new Setting(this.contentEl).setName("Search").addSearch((search) =>
        search.setPlaceholder("Title or feed").onChange((value) => {
          this.query = value.trim().toLowerCase();
          this.shownRows = ROWS_AT_ONCE;
          this.renderList();
        }),
      );
    }
    this.countEl = this.contentEl.createEl("p", { attr: { role: "status" } });
    this.listEl = this.contentEl.createDiv({
      cls: "rss-dashboard-recently-deleted-list",
    });
    this.renderList();
  }

  private renderList(): void {
    const { listEl } = this;
    if (!listEl) return;
    listEl.empty();
    const found = this.articles.filter(({ item, feedTitle }) =>
      `${item.title}\n${feedTitle}`.toLowerCase().includes(this.query),
    );
    this.countEl?.setText(describeCount(this.articles.length, found.length));
    for (const article of found.slice(0, this.shownRows)) {
      this.renderRow(listEl, article);
    }
    const hiddenCount = found.length - this.shownRows;
    if (hiddenCount <= 0) return;
    new Setting(listEl).addButton((button) =>
      button.setButtonText(`Show more (${hiddenCount})`).onClick(() => {
        this.shownRows += ROWS_AT_ONCE;
        this.renderList();
      }),
    );
  }

  private renderRow(
    listEl: HTMLElement,
    article: RecentlyDeletedArticle,
  ): void {
    const { item, feedTitle, deletedAt } = article;
    const hasFeed = this.source.hasFeed(article);
    const time = formatRelativeTime(new Date(deletedAt));
    const title = item.title || "Untitled article";
    new Setting(listEl)
      .setName(title)
      .setDesc(
        hasFeed
          ? `${feedTitle} · Deleted: ${time}`
          : `${feedTitle} · Deleted: ${time} · You no longer have this feed.`,
      )
      .addButton((button) => {
        button
          .setButtonText("Restore")
          .setDisabled(!hasFeed)
          .onClick(() => this.restore(article));
        button.buttonEl.setAttr("aria-label", `Restore ${title}`);
      });
  }

  private restore(article: RecentlyDeletedArticle): void {
    if (!this.source.restore(article)) {
      new Notice("The article could not be restored.");
      return;
    }
    new Notice("Restored 1 article");
    this.articles = this.articles.filter((other) => other !== article);
    this.renderList();
  }
}
