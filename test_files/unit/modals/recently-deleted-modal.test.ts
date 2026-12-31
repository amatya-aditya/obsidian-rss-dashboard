import { App } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RecentlyDeletedModal,
  type RecentlyDeletedSource,
} from "../../../src/modals/recently-deleted-modal";
import type { RecentlyDeletedArticle } from "../../../src/services/recently-deleted-store";

function deleted(title: string, feedTitle = "Feed"): RecentlyDeletedArticle {
  return {
    feedId: feedTitle,
    guid: title,
    feedTitle,
    deletedAt: Date.now(),
    item: { title, guid: title } as RecentlyDeletedArticle["item"],
  };
}

describe("RecentlyDeletedModal (#2407)", () => {
  let modal: RecentlyDeletedModal;

  async function open(
    articles: RecentlyDeletedArticle[],
    source: Partial<RecentlyDeletedSource> = {},
  ) {
    const restore = vi.fn(() => true);
    modal = new RecentlyDeletedModal(new App(), {
      list: () => Promise.resolve(articles),
      hasFeed: () => true,
      restore,
      ...source,
    });
    modal.open();
    await vi.waitFor(() => {
      if (
        !modal.contentEl.querySelector(".rss-dashboard-recently-deleted-list")
      )
        throw new Error("not loaded");
    });
    return { restore };
  }

  const buttons = (text: string) =>
    Array.from(modal.contentEl.querySelectorAll("button")).filter(
      (button) => button.textContent === text,
    );

  const count = () =>
    modal.contentEl.querySelector("[role=status]")?.textContent;

  beforeEach(() => {
    document.body.empty();
  });

  afterEach(() => {
    modal.close();
    vi.restoreAllMocks();
  });

  it("restores one article and takes it off the list", async () => {
    const articles = [deleted("One"), deleted("Two")];
    const { restore } = await open(articles);
    expect(count()).toBe("2 deleted articles");
    buttons("Restore")[1]?.click();
    expect(count()).toBe("1 deleted article");
    expect(restore).toHaveBeenCalledWith(articles[1]);
    expect(buttons("Restore")).toHaveLength(1);
    expect(modal.contentEl.textContent).not.toContain("Two");
  });

  it("does not offer an article whose feed is gone", async () => {
    await open([deleted("One")], { hasFeed: () => false });
    expect(buttons("Restore")[0]?.disabled).toBe(true);
    expect(modal.contentEl.textContent).toContain("no longer have this feed");
  });

  it("shows a long list in parts", async () => {
    await open(Array.from({ length: 60 }, (_, index) => deleted(`A${index}`)));
    expect(buttons("Restore")).toHaveLength(50);
    buttons("Show more (10)")[0]?.click();
    expect(buttons("Restore")).toHaveLength(60);
  });

  it("finds articles by title or feed", async () => {
    await open([deleted("One", "News"), deleted("Two", "Sport")]);
    const search = modal.contentEl.querySelector("input");
    if (!search) throw new Error("no search field");
    search.value = "news";
    search.dispatchEvent(new Event("input"));
    expect(count()).toBe("1 of 2 deleted articles");
    expect(buttons("Restore")).toHaveLength(1);
    expect(modal.contentEl.textContent).toContain("One");
  });

  it("says when nothing was deleted", async () => {
    await open([]);
    expect(count()).toBe("0 deleted articles");
  });
});
