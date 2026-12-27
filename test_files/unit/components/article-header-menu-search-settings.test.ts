import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  ArticleHeaderMenu,
  type ArticleHeaderMenuCallbacks,
} from "../../../src/components/article-header-menu";
import type { RssDashboardSettings } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

// Match case, the Search settings toggle, and the Search options it shows: the
// Query breakdown and the scope row (#1927). Neither control submits the draft.
describe("ArticleHeaderMenu search settings (#1927)", () => {
  let container: HTMLElement;
  let settings: RssDashboardSettings;
  let callbacks: ArticleHeaderMenuCallbacks;

  beforeEach(() => {
    installObsidianDomPolyfills();
    vi.restoreAllMocks();
    container = createDiv();
    document.body.appendChild(container);
    settings = {
      viewStyle: "list",
      articleSort: "newest",
      articleGroupBy: "none",
      articleFilter: { type: "none", value: 0 },
      display: { cardColumnsPerRow: 0, cardSpacing: 15 },
    } as unknown as RssDashboardSettings;
    callbacks = {
      onSearch: vi.fn(),
      onSearchSubmit: vi.fn(),
      onSearchScopeChange: vi.fn(),
      onSearchMatchCaseChange: vi.fn(),
      onSortChange: vi.fn(),
      onGroupChange: vi.fn(),
      onFilterChange: vi.fn(),
      onToggleViewStyle: vi.fn(),
      onPersistSettings: vi.fn(),
      onSearchOptionsToggled: vi.fn(),
      onRefreshFeeds: vi.fn(),
      onMarkAllAsRead: vi.fn(),
      onMarkAllAsUnread: vi.fn(),
    } satisfies ArticleHeaderMenuCallbacks;
  });

  afterEach(() => {
    document.body.empty();
  });

  function render(
    query = "",
    matchCase = false,
    scope: "page" | "all" = "page",
  ): ArticleHeaderMenu {
    const menu = new ArticleHeaderMenu(
      settings,
      query,
      callbacks,
      scope,
      null,
      matchCase,
    );
    menu.render(container);
    return menu;
  }

  function openDropdown(): void {
    container
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")
      ?.click();
  }

  function dropdownOpen(): boolean {
    return (
      container
        .querySelector(".rss-dashboard-dropdown-menu")
        ?.classList.contains("is-menu-open") ?? false
    );
  }

  function searchInput(): HTMLInputElement {
    const input = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    );
    if (!input) throw new Error("Article search input did not render");
    return input;
  }

  function button(label: string): HTMLButtonElement {
    const found = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    );
    if (!found) throw new Error(`${label} button did not render`);
    return found;
  }

  function breakdown(): HTMLElement | null {
    return container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-breakdown",
    );
  }

  /** Whether the search area lays out its Search options. */
  function optionsShown(): boolean {
    return (
      container
        .querySelector(".rss-dashboard-article-search-area")
        ?.classList.contains("has-search-options") ?? false
    );
  }

  function typeDraft(value: string): void {
    const input = searchInput();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  describe("Match case", () => {
    it("sits inside the query field as an unpressed toggle by default", () => {
      render();

      const toggle = button("Match case");
      expect(
        toggle.closest(".rss-dashboard-article-search-container"),
      ).not.toBeNull();
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
    });

    it("is reached by Tab after Clear search, in the order they are drawn", () => {
      render("Samsung");

      const field = searchInput().closest(
        ".rss-dashboard-article-search-container",
      );
      const order = Array.from(
        field?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      ).map((control) => control.getAttribute("aria-label"));
      expect(order).toEqual(["Clear search", "Match case"]);
    });

    it("changes the draft's Match case without submitting it", () => {
      render("Samsung");

      button("Match case").click();

      expect(button("Match case").getAttribute("aria-pressed")).toBe("true");
      expect(callbacks.onSearchMatchCaseChange).toHaveBeenCalledWith(true);
      expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
    });

    it("says what the toggle did", () => {
      const notice = vi.spyOn(obsidian, "Notice");
      render("Samsung");

      button("Match case").click();
      button("Match case").click();

      expect(notice.mock.calls.map(([message]) => message)).toEqual([
        "Match case on",
        "Match case off",
      ]);
      notice.mockRestore();
    });

    it("shows the Match case it was given and follows a restored draft", () => {
      const menu = render("Samsung", true);
      expect(button("Match case").getAttribute("aria-pressed")).toBe("true");

      menu.setSearchDraft("Samsung", "page", false);

      expect(button("Match case").getAttribute("aria-pressed")).toBe("false");
    });
  });

  describe("Search settings toggle", () => {
    it("is a collapsed disclosure button in the query row, not a menu", () => {
      render();

      const toggle = button("Search settings");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(toggle.hasAttribute("aria-haspopup")).toBe(false);
      expect(
        toggle.closest(".rss-dashboard-article-search-query-row"),
      ).not.toBeNull();
      expect(optionsShown()).toBe(false);
    });

    it("uses the sliders icon that core search uses for its settings", () => {
      render();

      expect(
        button("Search settings").querySelector(
          "svg.lucide-sliders-horizontal",
        ),
      ).not.toBeNull();
    });

    it("shows the Search options, saves the choice, and keeps focus on itself", () => {
      render("Samsung");
      openDropdown();
      const toggle = button("Search settings");
      toggle.focus();

      toggle.click();

      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(optionsShown()).toBe(true);
      expect(breakdown()?.textContent).toContain(
        "Plain text: titles containing “Samsung”, ignoring case.",
      );
      expect(settings.display.showSearchOptions).toBe(true);
      expect(callbacks.onPersistSettings).toHaveBeenCalledOnce();
      expect(callbacks.onSearchOptionsToggled).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(toggle);
      expect(dropdownOpen()).toBe(true);
      expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
    });

    it("follows a change made by the sidebar's toggle without saving again (#2090)", () => {
      const menu = render("Samsung");
      openDropdown();
      searchInput().focus();

      settings.display.showSearchOptions = true;
      menu.syncSearchOptions();

      expect(button("Search settings").getAttribute("aria-expanded")).toBe(
        "true",
      );
      expect(optionsShown()).toBe(true);
      expect(breakdown()).not.toBeNull();
      expect(document.activeElement).toBe(searchInput());
      expect(searchInput().value).toBe("Samsung");
      expect(callbacks.onPersistSettings).not.toHaveBeenCalled();
      expect(callbacks.onSearchOptionsToggled).not.toHaveBeenCalled();
    });

    it("hides the Search options again on a second press", () => {
      settings.display.showSearchOptions = true;
      render("Samsung");
      openDropdown();
      const toggle = button("Search settings");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(optionsShown()).toBe(true);

      toggle.click();

      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(optionsShown()).toBe(false);
      expect(breakdown()).toBeNull();
      expect(settings.display.showSearchOptions).toBe(false);
      expect(document.activeElement).not.toBe(searchInput());
    });

    it("keeps the Search options open when the menu is closed and reopened", () => {
      settings.display.showSearchOptions = true;
      render();

      openDropdown();
      openDropdown();
      expect(dropdownOpen()).toBe(false);
      openDropdown();

      expect(optionsShown()).toBe(true);
      expect(button("Search settings").getAttribute("aria-expanded")).toBe(
        "true",
      );
    });

    it("keeps the draft's scope while the options are hidden", () => {
      render("Samsung", false, "all");

      button("Search settings").click();
      button("Search settings").click();
      button("Search settings").click();

      expect(callbacks.onSearchScopeChange).not.toHaveBeenCalled();
      expect(
        container.querySelector(
          ".rss-dashboard-article-search-scope .rss-dashboard-themed-select-value",
        )?.textContent,
      ).toBe("All articles");
    });
  });

  describe("Query breakdown", () => {
    it("shows no regex help or breakdown while the Search options are hidden", () => {
      render("/^OpenAI/i");

      expect(breakdown()).toBeNull();
      expect(container.textContent).not.toContain("JavaScript regex examples");
      expect(searchInput().getAttribute("aria-describedby")).not.toContain(
        "breakdown",
      );
    });

    it("describes the unsubmitted draft and its Match case as they change", () => {
      settings.display.showSearchOptions = true;
      render("", false, "all");

      expect(breakdown()?.textContent).toContain(
        "JavaScript regex examples: /^OpenAI/i and /podcast|video/.",
      );
      typeDraft("Samsung");
      button("Match case").click();

      expect(breakdown()?.textContent).toContain(
        "Plain text: titles containing “Samsung”, matching case.",
      );
      expect(breakdown()?.textContent).not.toContain("Search in:");
      expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
    });

    it("is described by the field and stays shown whatever has focus", () => {
      settings.display.showSearchOptions = true;
      render("Samsung");
      openDropdown();
      const element = breakdown();
      if (!element) throw new Error("Query breakdown did not render");

      expect(searchInput().getAttribute("aria-describedby")).toContain(
        element.id,
      );
      expect(element.getAttribute("aria-live")).toBeNull();

      for (const focus of [
        () => searchInput().focus(),
        () => button("Match case").focus(),
        () => searchInput().blur(),
      ]) {
        focus();
        expect(element.isConnected).toBe(true);
        expect(optionsShown()).toBe(true);
      }
    });

    it("is not revealed by focusing the field", () => {
      render("Samsung");
      openDropdown();

      searchInput().focus();

      expect(optionsShown()).toBe(false);
      expect(breakdown()).toBeNull();
    });
  });
});
