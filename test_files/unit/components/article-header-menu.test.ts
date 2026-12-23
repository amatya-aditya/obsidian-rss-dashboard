import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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

describe("ArticleHeaderMenu Component", () => {
  let container: HTMLElement;
  let settings: RssDashboardSettings;
  let callbacks: ArticleHeaderMenuCallbacks;

  beforeEach(() => {
    installObsidianDomPolyfills();
    container = createDiv();
    document.body.appendChild(container);

    settings = {
      viewStyle: "list",
      articleSort: "newest",
      articleGroupBy: "none",
      articleFilter: { type: "none", value: 0 },
      display: {
        cardColumnsPerRow: 0,
        cardSpacing: 15,
      },
    } as unknown as RssDashboardSettings;

    callbacks = {
      onSearch: vi.fn(),
      onSearchSubmit: vi.fn(),
      onExplainSearch: vi.fn(),
      onSearchScopeChange: vi.fn(),
      onSortChange: vi.fn(),
      onGroupChange: vi.fn(),
      onFilterChange: vi.fn(),
      onToggleViewStyle: vi.fn(),
      onPersistSettings: vi.fn(),
      onRefreshFeeds: vi.fn(),
      onMarkAllAsRead: vi.fn(),
      onMarkAllAsUnread: vi.fn(),
    } satisfies ArticleHeaderMenuCallbacks;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("renders the hamburger trigger and dropdown structure", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    menu.render(container);

    expect(
      container.querySelector(".rss-dashboard-hamburger-button"),
    ).not.toBeNull();
    expect(
      container.querySelector(".rss-dashboard-dropdown-menu"),
    ).not.toBeNull();
  });

  it("offers the search scope selector without focusing the field", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks, "all");
    menu.render(container);

    const scope = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-scope",
    );
    expect(
      scope?.querySelector(".rss-dashboard-themed-select-value")?.textContent,
    ).toBe("All articles");
    expect(scope?.getAttribute("aria-valuetext")).toBe("All articles");

    if (!scope) throw new Error("Search scope selector did not render");
    scope.click();
    const pageOption = document.querySelector<HTMLElement>(
      '.rss-dashboard-themed-menu-portal [role="option"][data-value="page"]',
    );
    if (!pageOption) throw new Error("This page option did not render");
    pageOption.click();

    expect(callbacks.onSearchScopeChange).toHaveBeenCalledWith("page");
    expect(
      scope
        .closest(".rss-dashboard-select-with-icon")
        ?.querySelector(".rss-dashboard-select-label")?.textContent,
    ).toBe("Search in:");
  });

  // The menu must not show the search options before the field is reached, and
  // it must not take them away again while a press is in progress either
  // (#1931, #1977). The rows are collapsed by stylesheet until the search area
  // carries the reveal class, which the first focus adds and only closing the
  // menu clears: no blur ever collapses them.
  it("shows the search options once the field takes focus and keeps them there", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const searchArea = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-area",
    );
    const searchInput = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    );
    const scopeRow = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-scope-row",
    );
    const markAllButton = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-mark-all-button",
    );
    if (!searchArea) throw new Error("Search area did not render");
    if (!searchInput) throw new Error("Article search input did not render");
    if (!markAllButton) throw new Error("Mark all buttons did not render");

    const revealed = () => searchArea.classList.contains("has-search-options");

    expect(revealed()).toBe(false);

    searchInput.focus();
    expect(revealed()).toBe(true);
    expect(
      scopeRow?.querySelector(
        '[role="combobox"] .rss-dashboard-themed-select-value',
      )?.textContent,
    ).toBe("This page");

    // A control outside the search area takes focus: this is the blur that used
    // to collapse the row under the user's finger between press and release.
    markAllButton.focus();
    expect(revealed()).toBe(true);

    searchInput.focus();
    searchInput.value = "bulk";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(revealed()).toBe(true);

    searchInput.blur();
    expect(revealed()).toBe(true);
  });

  it("collapses the search options again when the menu is closed", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const hamburger = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    const searchArea = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-area",
    )!;
    const searchInput = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    )!;

    hamburger.click();
    searchInput.focus();
    expect(searchArea.classList.contains("has-search-options")).toBe(true);

    hamburger.click();
    expect(searchArea.classList.contains("has-search-options")).toBe(false);

    hamburger.click();
    expect(searchArea.classList.contains("has-search-options")).toBe(false);
  });

  it("collapses the search options on a click elsewhere in the menu", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const find = <T extends HTMLElement>(selector: string) =>
      container.querySelector<T>(selector)!;
    const area = find(".rss-dashboard-article-search-area");
    const input = find<HTMLInputElement>(".rss-dashboard-article-search-input");
    const revealed = () => area.classList.contains("has-search-options");

    find(".rss-dashboard-hamburger-button").click();
    input.focus();
    input.value = "bulk";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    find(".rss-dashboard-article-search-submit-button").click();
    input.click();
    expect(revealed()).toBe(true);
    expect(callbacks.onSearchSubmit).toHaveBeenCalledTimes(1);

    find(".rss-dashboard-mark-read").click();
    expect(callbacks.onMarkAllAsRead).toHaveBeenCalledTimes(1);
    expect(revealed()).toBe(false);
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("bulk");

    input.focus();
    expect(revealed()).toBe(true);
  });

  it("submits non-empty search only by button or Enter", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const input = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    )!;
    const button = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-article-search-submit-button",
    );

    expect(button).not.toBeNull();
    expect(button?.textContent).toBe("Search");
    expect(button?.disabled).toBe(true);

    input.value = "x";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(callbacks.onSearch).toHaveBeenCalledWith("x");
    expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
    expect(button?.disabled).toBe(false);

    button?.click();
    expect(callbacks.onSearchSubmit).toHaveBeenCalledOnce();

    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(callbacks.onSearchSubmit).toHaveBeenCalledTimes(2);
  });

  it("offers an explanation for the current draft without submitting it", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const input = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    );
    if (!input) throw new Error("Article search input did not render");
    input.value = "/^OpenAI/i";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    const explainButton = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-article-search-explain-button",
    );
    expect(explainButton?.textContent).toBe("Explain search");
    expect(
      explainButton?.parentElement?.classList.contains(
        "rss-dashboard-article-search-actions",
      ),
    ).toBe(true);
    expect(
      explainButton?.parentElement?.querySelector(
        ".rss-dashboard-article-search-submit-button",
      ),
    ).not.toBeNull();
    explainButton?.click();

    expect(callbacks.onExplainSearch).toHaveBeenCalledWith(
      "/^OpenAI/i",
      "page",
      explainButton,
    );
    expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
  });

  it("keeps the search scope control reachable after the query is cleared", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const input = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    )!;

    input.focus();
    input.value = "workout";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.blur();

    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.blur();

    const scope = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-scope",
    );
    if (!scope) throw new Error("Search scope selector did not render");
    scope.click();
    expect(callbacks.onSearchScopeChange).not.toHaveBeenCalled();
    expect(
      document.querySelector(
        '.rss-dashboard-themed-menu-portal [role="option"][data-value="all"]',
      ),
    ).not.toBeNull();
  });

  it("keeps Search disabled for whitespace and clears the draft through the input clear control", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const input = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-article-search-input",
    )!;
    const button = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-article-search-submit-button",
    )!;

    input.value = "   ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(button.disabled).toBe(true);

    input.value = "query";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    container
      .querySelector<HTMLButtonElement>(".search-input-clear-button")
      ?.click();

    expect(callbacks.onSearch).toHaveBeenLastCalledWith("");
    expect(callbacks.onSearchSubmit).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
  });

  it("offers Select articles when the current tag filter can be batch-edited", () => {
    const onSelectArticles = vi.fn();
    callbacks.onSelectArticles = onSelectArticles;
    callbacks.showSelectArticles = true;
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const selectButton = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-select-articles-button",
    );
    expect(selectButton?.textContent).toBe("Select articles");
    selectButton?.click();
    expect(onSelectArticles).toHaveBeenCalledOnce();
  });

  it("associates the visible Card spacing label with its range control", () => {
    settings.viewStyle = "card";
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const spacingInput = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-dropdown-card-spacing-input",
    );

    const spacingLabel = container.querySelector<HTMLElement>(
      ".rss-dashboard-dropdown-card-spacing-group .rss-dashboard-dropdown-card-layout-label",
    );

    expect(spacingLabel?.textContent).toContain("Card spacing: 15px");
    expect(spacingLabel?.id).toBe("rss-dashboard-card-spacing-label");
    expect(spacingInput?.getAttribute("aria-labelledby")).toBe(
      "rss-dashboard-card-spacing-label",
    );
    expect(spacingInput?.value).toBe("15");
    expect(spacingInput?.min).toBe("0");
    expect(spacingInput?.max).toBe("40");
  });

  it("gives the refresh button an accessible name and preserves its action", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);

    const refreshButton = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-view-refresh-button",
    );
    expect(refreshButton?.getAttribute("aria-label")).toBe("Refresh feeds");
    refreshButton?.click();
    expect(callbacks.onRefreshFeeds).toHaveBeenCalledOnce();
  });

  it("toggles is-menu-open classes on button and dropdown", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    menu.render(container);

    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;
    const dropdown = container.querySelector(
      ".rss-dashboard-dropdown-menu",
    ) as HTMLElement;

    button.click();
    expect(button.classList.contains("is-menu-open")).toBe(true);
    expect(dropdown.classList.contains("is-menu-open")).toBe(true);

    button.click();
    expect(button.classList.contains("is-menu-open")).toBe(false);
    expect(dropdown.classList.contains("is-menu-open")).toBe(false);
  });

  it("focusSearch opens the closed menu and focuses its search input", async () => {
    const menu = new ArticleHeaderMenu(settings, "query", callbacks);
    menu.render(container);
    const dropdown = container.querySelector(
      ".rss-dashboard-dropdown-menu",
    ) as HTMLElement;
    const input = container.querySelector(
      ".rss-dashboard-article-search-input",
    ) as HTMLInputElement;
    expect(dropdown.classList.contains("is-menu-open")).toBe(false);

    await expect(menu.focusSearch()).resolves.toBe(true);

    expect(dropdown.classList.contains("is-menu-open")).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(5);
  });

  describe("focusSearch while the opening menu refuses focus", () => {
    let frames: FrameRequestCallback[];

    beforeEach(() => {
      frames = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        frames.push(cb);
        return frames.length;
      });
    });

    function renderMenu(query: string) {
      const menu = new ArticleHeaderMenu(settings, query, callbacks);
      menu.render(container);
      const input = container.querySelector(
        ".rss-dashboard-article-search-input",
      ) as HTMLInputElement;
      return { menu, input };
    }

    it("retries on animation frames and resolves true once focus lands", async () => {
      const { menu, input } = renderMenu("query");
      const realFocus = input.focus.bind(input);
      let refusals = 2;
      vi.spyOn(input, "focus").mockImplementation(() => {
        if (refusals-- > 0) return;
        realFocus();
      });

      const result = menu.focusSearch();
      expect(document.activeElement).not.toBe(input);
      frames.shift()?.(0);
      expect(document.activeElement).not.toBe(input);
      frames.shift()?.(0);

      await expect(result).resolves.toBe(true);
      expect(document.activeElement).toBe(input);
      expect(input.selectionEnd).toBe(5);
      expect(frames).toHaveLength(0);
    });

    it("resolves false after a bounded number of frames", async () => {
      const { menu, input } = renderMenu("");
      vi.spyOn(input, "focus").mockImplementation(() => {});

      const result = menu.focusSearch();
      for (let i = 0; i < 50 && frames.length > 0; i++) frames.shift()?.(0);

      await expect(result).resolves.toBe(false);
      expect(window.requestAnimationFrame).toHaveBeenCalledTimes(10);
    });

    it("resolves false and stops retrying when a re-render detaches the input", async () => {
      const { menu, input } = renderMenu("");
      vi.spyOn(input, "focus").mockImplementation(() => {});

      const result = menu.focusSearch();
      input.remove();
      frames.shift()?.(0);

      await expect(result).resolves.toBe(false);
      expect(frames).toHaveLength(0);
    });
  });

  describe("focusSearchControl while the rebuilt menu refuses focus", () => {
    let frames: FrameRequestCallback[];

    beforeEach(() => {
      frames = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        frames.push(cb);
        return frames.length;
      });
    });

    // A non-empty draft leaves the Search button enabled: a disabled control
    // cannot take focus, and this test is about focus.
    function renderMenu() {
      const menu = new ArticleHeaderMenu(settings, "lantern", callbacks);
      menu.render(container);
      const area = container.querySelector<HTMLElement>(
        ".rss-dashboard-article-search-area",
      )!;
      const input = container.querySelector<HTMLInputElement>(
        ".rss-dashboard-article-search-input",
      )!;
      const submit = container.querySelector<HTMLButtonElement>(
        ".rss-dashboard-article-search-submit-button",
      )!;
      return { menu, area, input, submit };
    }

    // The menu a search-state render rebuilds is still fading in, so the field
    // refuses focus and the reveal latch never fires; the retry is what keeps
    // the options laid out where the user left them (#1977).
    it("reveals the options and focuses the control once the menu accepts focus", async () => {
      const { menu, area, input, submit } = renderMenu();
      // The rebuilt menu is still hidden: everything refuses focus until it has
      // faded in, which is the state a rejected submit renders into.
      let menuHidden = true;
      const realInputFocus = input.focus.bind(input);
      const realSubmitFocus = submit.focus.bind(submit);
      vi.spyOn(input, "focus").mockImplementation(() => {
        if (menuHidden) return;
        realInputFocus();
      });
      vi.spyOn(submit, "focus").mockImplementation(() => {
        if (menuHidden) return;
        realSubmitFocus();
      });

      const result = menu.focusSearchControl("submit");
      expect(area.classList.contains("has-search-options")).toBe(false);
      expect(frames, "a refused attempt schedules a retry").toHaveLength(1);

      menuHidden = false;
      frames.shift()?.(0);

      await expect(result).resolves.toBe(true);
      expect(document.activeElement).toBe(submit);
      expect(area.classList.contains("has-search-options")).toBe(true);
      expect(frames).toHaveLength(0);
    });

    it("resolves false after a bounded number of frames", async () => {
      const { menu, input, submit } = renderMenu();
      vi.spyOn(input, "focus").mockImplementation(() => {});
      vi.spyOn(submit, "focus").mockImplementation(() => {});

      const result = menu.focusSearchControl("submit");
      for (let i = 0; i < 50 && frames.length > 0; i++) frames.shift()?.(0);

      await expect(result).resolves.toBe(false);
    });
  });

  it("focusSearch keeps an already open menu open", async () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    (
      container.querySelector(".rss-dashboard-hamburger-button") as HTMLElement
    ).click();

    await menu.focusSearch();

    expect(
      container
        .querySelector(".rss-dashboard-dropdown-menu")
        ?.classList.contains("is-menu-open"),
    ).toBe(true);
  });

  it("focusSearch resolves false before the menu is rendered", async () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    await expect(menu.focusSearch()).resolves.toBe(false);
  });

  it("keeps handled selector keys from reaching document-level shortcuts", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const trigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-filter",
    )!;
    const documentKeydown = vi.fn();
    trigger.ownerDocument.addEventListener("keydown", documentKeydown);

    try {
      trigger.focus();
      for (const key of ["Enter", "ArrowDown", "ArrowDown", "Escape"]) {
        const event = new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        });
        trigger.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }

      for (const key of ["Enter", "ArrowDown", "Enter"]) {
        const event = new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        });
        trigger.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }

      expect(documentKeydown).not.toHaveBeenCalled();
    } finally {
      trigger.ownerDocument.removeEventListener("keydown", documentKeydown);
    }
  });

  it("restores focus to the replacement selector after a keyboard commit rerenders the menu", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    callbacks.onFilterChange = vi.fn(() => {
      container.empty();
      menu.render(container);
    });
    menu.render(container);
    const trigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-filter",
    )!;

    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    const replacementTrigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-filter",
    )!;
    expect(replacementTrigger).not.toBe(trigger);
    expect(trigger.ownerDocument.activeElement).toBe(replacementTrigger);
  });

  it("returns focus to the menu button when a rerender hides the committed selector", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    callbacks.onFilterChange = vi.fn(() => {
      container.empty();
      menu.render(container);
      // jsdom allows focus in visibility-hidden content, so simulate the browser refusing it.
      const replacementTrigger = container.querySelector<HTMLElement>(
        ".rss-dashboard-filter",
      )!;
      vi.spyOn(replacementTrigger, "focus").mockImplementation(() => {});
    });
    menu.render(container);
    const trigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-filter",
    )!;

    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );

    const menuButton = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    expect(trigger.ownerDocument.activeElement).toBe(menuButton);
  });

  it("opens and closes the menu with keyboard activation and exposes its state", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;

    button.focus();
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    // jsdom does not synthesize the native button click that a browser emits for keyboard activation.
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.ownerDocument.activeElement).toBe(button);

    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true }),
    );
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("allows Tab through the menu and closes it after focus leaves the last row", async () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;
    button.focus();
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    button.click();

    const firstTab = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(firstTab);
    expect(firstTab.defaultPrevented).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");

    // Without Select articles, the Mark all row is the menu's last row, so its
    // last button is the control Tab leaves from.
    const lastButton = container.querySelectorAll<HTMLElement>(
      ".rss-dashboard-mark-all-buttons-row button",
    );
    const lastControl = lastButton[lastButton.length - 1];
    lastControl.focus();
    const leavingTab = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    lastControl.dispatchEvent(leavingTab);
    expect(leavingTab.defaultPrevented).toBe(false);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes the menu after Tab from Select articles once that row is offered", async () => {
    callbacks.showSelectArticles = true;
    callbacks.onSelectArticles = vi.fn();
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const button = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    button.click();

    const lastControl = container.querySelector<HTMLElement>(
      ".rss-dashboard-select-articles-button",
    )!;
    lastControl.focus();
    lastControl.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("stops the menu above Obsidian's bottom bar (#2207)", () => {
    const bar = document.body.createDiv({ cls: "mobile-navbar" });
    bar.getBoundingClientRect = () => ({ top: 542, height: 52 }) as DOMRect;
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const trigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    trigger.getBoundingClientRect = () => ({ bottom: 100 }) as DOMRect;

    trigger.click();

    const height = container
      .querySelector<HTMLElement>(".rss-dashboard-dropdown-menu")!
      .style.getPropertyValue("--rss-dashboard-dropdown-max-height");
    expect(parseInt(height, 10)).toBeLessThan(442);
    expect(parseInt(height, 10)).toBeGreaterThan(400);
  });

  it("closes the open hamburger menu with Escape and restores focus", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const button = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    button.click();

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(
      container
        .querySelector(".rss-dashboard-dropdown-menu")
        ?.classList.contains("is-menu-open"),
    ).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("closes an open selector before closing the hamburger menu on a second Escape", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const button = container.querySelector<HTMLElement>(
      ".rss-dashboard-hamburger-button",
    )!;
    const trigger = container.querySelector<HTMLElement>(
      ".rss-dashboard-filter",
    )!;
    button.click();
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-expanded")).toBe("true");

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  it("opens a themed selector, moves among choices, and commits with Enter", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const trigger = container.querySelector(
      ".rss-dashboard-filter",
    ) as HTMLElement;

    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-valuetext")).toBe("All");

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    const activeOption = document.getElementById(
      trigger.getAttribute("aria-activedescendant") ?? "",
    );
    expect(activeOption?.getAttribute("role")).toBe("option");
    expect(trigger.ownerDocument.activeElement).toBe(trigger);

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "age",
      value: 3600000,
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.ownerDocument.activeElement).toBe(trigger);
  });

  it("supports keyboard selection on every ArticleHeaderMenu selector", () => {
    settings.viewStyle = "card";
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const selectors = [
      ".rss-dashboard-filter",
      ".rss-dashboard-sort",
      ".rss-dashboard-group",
      ".rss-dashboard-view-style-selector",
      ".rss-dashboard-dropdown-cards-per-row-trigger",
    ];

    selectors.forEach((selector) => {
      const trigger = container.querySelector<HTMLElement>(selector)!;
      trigger.focus();
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(trigger.ownerDocument.activeElement).toBe(trigger);
    });

    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "age",
      value: 3600000,
    });
    expect(callbacks.onSortChange).toHaveBeenCalledWith("oldest");
    expect(callbacks.onGroupChange).toHaveBeenCalledWith("feed");
    expect(callbacks.onToggleViewStyle).toHaveBeenCalledWith("feed");
    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "batch",
      value: null,
      batch: { cardColumnsPerRow: 1 },
    });
    expect(callbacks.onPersistSettings).toHaveBeenCalledTimes(selectors.length);
  });

  it("keeps pointer selection available and announces the committed choice", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const trigger = container.querySelector(
      ".rss-dashboard-filter",
    ) as HTMLElement;

    trigger.click();
    const option = document.querySelector(
      '.rss-dashboard-filter-menu-item[data-value="3600000"]',
    ) as HTMLElement;
    option.click();

    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "age",
      value: 3600000,
    });
    expect(callbacks.onPersistSettings).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-valuetext")).toBe("1 hour");
  });

  it("cancels a themed selector with Escape and leaves Tab untrapped", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const trigger = container.querySelector(
      ".rss-dashboard-sort",
    ) as HTMLElement;

    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(callbacks.onSortChange).not.toHaveBeenCalled();
    expect(trigger.ownerDocument.activeElement).toBe(trigger);

    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    trigger.dispatchEvent(tab);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(tab.defaultPrevented).toBe(false);
  });

  it("gives every custom selector an accessible name, choice, and open state", () => {
    settings.viewStyle = "card";
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    const triggers = container.querySelectorAll<HTMLElement>(
      ".rss-dashboard-themed-select-trigger, .rss-dashboard-view-style-selector",
    );

    expect(triggers.length).toBe(6);
    triggers.forEach((trigger) => {
      expect(trigger.getAttribute("role")).toBe("combobox");
      expect(trigger.getAttribute("aria-label")).toBeTruthy();
      expect(trigger.getAttribute("aria-valuetext")).toBeTruthy();
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
    });
  });

  it("renders card layout controls only for card view", () => {
    const listMenu = new ArticleHeaderMenu(settings, "", callbacks);
    listMenu.render(container);
    expect(container.textContent).not.toContain("Cards / row:");
    listMenu.destroy();
    container.empty();

    settings.viewStyle = "card";

    const cardMenu = new ArticleHeaderMenu(settings, "", callbacks);
    cardMenu.render(container);

    expect(container.textContent).toContain("Cards / row:");
    expect(container.textContent).toContain("Card spacing: 15px");
  });

  it("forwards refresh and mark-all actions unchanged", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    menu.render(container);
    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;
    button.click();

    (
      container.querySelector(
        ".rss-dashboard-view-refresh-button",
      ) as HTMLButtonElement
    ).click();
    (
      container.querySelector(".rss-dashboard-mark-read") as HTMLButtonElement
    ).click();
    (
      container.querySelectorAll(
        ".rss-dashboard-mark-all-button",
      )[1] as HTMLButtonElement
    ).click();

    expect(callbacks.onRefreshFeeds).toHaveBeenCalledTimes(1);
    expect(callbacks.onMarkAllAsRead).toHaveBeenCalledTimes(1);
    expect(callbacks.onMarkAllAsUnread).toHaveBeenCalledTimes(1);
  });

  // The reference lives in Settings → General → Keyboard shortcuts and in the
  // always-available palette command, so the menu does not repeat it (#1977).
  it("offers no Keyboard shortcuts row in the menu", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);
    menu.render(container);
    container
      .querySelector<HTMLElement>(".rss-dashboard-hamburger-button")!
      .click();

    expect(
      container.querySelector(".rss-dashboard-shortcuts-button"),
    ).toBeNull();
    expect(
      container.querySelector(".rss-dashboard-menu-shortcuts-row"),
    ).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some((button) =>
        button.textContent?.includes("Keyboard shortcuts"),
      ),
    ).toBe(false);
  });

  it("emits live and commit events for card spacing changes", () => {
    settings.viewStyle = "card";
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    menu.render(container);
    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;
    button.click();

    const spacingInput = container.querySelector(
      ".rss-dashboard-dropdown-card-spacing-input",
    ) as HTMLInputElement;
    spacingInput.value = "23";
    spacingInput.dispatchEvent(new Event("input", { bubbles: true }));
    spacingInput.dispatchEvent(new Event("change", { bubbles: true }));

    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "card-spacing-live",
      value: 23,
    });
    expect(callbacks.onFilterChange).toHaveBeenCalledWith({
      type: "card-spacing-commit",
      value: 23,
    });
  });

  it("closes cleanly and removes outside-click handling on destroy", () => {
    const menu = new ArticleHeaderMenu(settings, "", callbacks);

    menu.render(container);
    const button = container.querySelector(
      ".rss-dashboard-hamburger-button",
    ) as HTMLElement;
    const dropdown = container.querySelector(
      ".rss-dashboard-dropdown-menu",
    ) as HTMLElement;

    button.click();
    expect(dropdown.classList.contains("is-menu-open")).toBe(true);

    menu.destroy();

    expect(dropdown.classList.contains("is-menu-open")).toBe(false);
    expect(button.classList.contains("is-menu-open")).toBe(false);

    document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

    expect(dropdown.classList.contains("is-menu-open")).toBe(false);
  });
});
