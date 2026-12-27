import { Notice, setIcon } from "obsidian";
import {
  ArticleGroupByOption,
  DisplaySettings,
  RssDashboardSettings,
} from "../types/types";
import { FilterChangeEvent } from "./article-filter-menu";
import { SelectOptionEntries, ThemedSelectPopup } from "./themed-select-popup";
import { addInputClearButton } from "../utils/input-clear-button";
import {
  articleSearchScopeLabel,
  type ArticleSearchScope,
} from "../utils/article-search";
import { describeArticleSearchDraft } from "../utils/article-search-breakdown";
import { createIconButton } from "../utils/icon-button";

let menuInstanceId = 0;

/** The dropdown's `margin-top`, so the measured top matches where it renders. */
const MENU_TRIGGER_GAP_PX = 8;
/** Space kept clear below the menu: the window edge plus the status bar. */
const MENU_BOTTOM_GAP_PX = 16;
/** A scrollable menu never shrinks below this, even on a short viewport. */
const MENU_MIN_HEIGHT_PX = 160;

const CARD_COLUMN_OPTIONS: SelectOptionEntries = [
  ["Auto", "0"],
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
  ["4", "4"],
  ["5", "5"],
  ["6", "6"],
];

export interface ArticleHeaderMenuCallbacks {
  onSearch: (query: string) => void;
  onSearchSubmit?: () => void;
  onSearchScopeChange?: (scope: ArticleSearchScope) => void;
  /** The draft's Match case changed; like the scope, it applies on submit. */
  onSearchMatchCaseChange?: (matchCase: boolean) => void;
  onSortChange: (value: "newest" | "oldest") => void;
  onGroupChange: (value: ArticleGroupByOption) => void;
  onFilterChange: (event: FilterChangeEvent) => void;
  onToggleViewStyle: (style: "list" | "card" | "feed") => void;
  onPersistSettings: () => Promise<void> | void;
  /** The Search settings toggle changed the preference the sidebar shares. */
  onSearchOptionsToggled?: () => void;
  onRefreshFeeds: () => Promise<void>;
  onMarkAllAsRead: () => void;
  onMarkAllAsUnread: () => void;
  onSelectArticles?: () => void;
  showSelectArticles?: boolean;
}

/** The search controls a re-render can hand focus back to. */
export type ArticleMenuSearchControl = "search" | "scope";

/** Where each search control lives inside the menu. */
const SEARCH_CONTROL_SELECTORS: Record<ArticleMenuSearchControl, string> = {
  search: ".rss-dashboard-article-search-input",
  scope: ".rss-dashboard-article-search-scope",
};

/** The controls Tab moves through inside the menu, in DOM order. */
const MENU_FOCUSABLE_CONTROLS = 'button, input, [tabindex="0"]';
/**
 * State class on the search area while its Search options are laid out. It
 * follows the Search settings toggle (#1927). The stylesheet keys the reveal on
 * it, and the Tab-close rule has to know which controls it takes out of the Tab
 * order.
 */
const SEARCH_OPTIONS_REVEALED_CLASS = "has-search-options";

export class ArticleHeaderMenu {
  private settings: RssDashboardSettings;
  private searchQuery: string;
  private searchScope: ArticleSearchScope;
  private searchMatchCase: boolean;
  private callbacks: ArticleHeaderMenuCallbacks;
  private searchInput: HTMLInputElement | null = null;
  private selectArticlesParent: HTMLElement | null = null;
  private selectArticlesRow: HTMLElement | null = null;
  private searchQueryRow: HTMLElement | null = null;
  private matchCaseButton: HTMLButtonElement | null = null;
  private searchSettingsButton: HTMLButtonElement | null = null;
  private queryBreakdown: HTMLElement | null = null;
  private searchInstanceId = 0;
  private searchOptionsArea: HTMLElement | null = null;
  private searchFeedback: string | null = null;
  private hamburgerBtn: HTMLElement | null = null;
  private dropdownMenu: HTMLElement | null = null;
  private rootEl: HTMLElement | null = null;
  private popup = new ThemedSelectPopup({
    addDocumentListener: (target, type, listener) =>
      this.addDocumentListener(target, type, listener),
    persistSettings: () => this.callbacks.onPersistSettings(),
  });
  private documentListeners: Array<{
    target: Document | Window;
    type: string;
    listener: EventListenerOrEventListenerObject;
    capture: boolean;
  }> = [];

  constructor(
    settings: RssDashboardSettings,
    searchQuery: string,
    callbacks: ArticleHeaderMenuCallbacks,
    searchScope: ArticleSearchScope = "page",
    searchFeedback: string | null = null,
    searchMatchCase = false,
  ) {
    this.settings = settings;
    this.searchQuery = searchQuery;
    this.searchScope = searchScope;
    this.searchMatchCase = searchMatchCase;
    this.searchFeedback = searchFeedback;
    this.callbacks = callbacks;
  }

  public render(parent: HTMLElement): void {
    this.destroy();

    const hamburgerMenu = parent.createDiv({
      cls: "rss-dashboard-hamburger-menu",
    });
    this.rootEl = hamburgerMenu;

    const instanceId = ++menuInstanceId;
    const hamburgerBtn = hamburgerMenu.createEl("button", {
      cls: "rss-dashboard-hamburger-button clickable-icon",
      attr: {
        type: "button",
        "aria-label": "Menu",
        "aria-expanded": "false",
        "aria-controls": `rss-dashboard-dropdown-${instanceId}`,
      },
    });
    setIcon(hamburgerBtn, "menu");

    const dropdownMenu = hamburgerMenu.createDiv({
      cls: "rss-dashboard-dropdown-menu",
      attr: { id: `rss-dashboard-dropdown-${instanceId}` },
    });
    const dropdownControls = dropdownMenu.createDiv({
      cls: "rss-dashboard-dropdown-controls",
    });
    this.createControls(dropdownControls, instanceId);

    this.hamburgerBtn = hamburgerBtn;
    this.dropdownMenu = dropdownMenu;

    hamburgerBtn.addEventListener(
      "click",
      (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();

        this.toggleMenu();
      },
      { capture: true },
    );
    hamburgerBtn.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Tab" && e.shiftKey) {
        targetDocument.defaultView?.setTimeout(() => this.closeMenu(), 0);
      }
    });
    dropdownMenu.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.shiftKey) return;
      if (this.getLastFocusableControl() !== targetDocument.activeElement) {
        return;
      }
      targetDocument.defaultView?.setTimeout(() => this.closeMenu(), 0);
    });

    const targetDocument = parent.ownerDocument;
    this.addDocumentListener(targetDocument, "keydown", (e: Event) => {
      const keyboardEvent = e as KeyboardEvent;
      if (keyboardEvent.key !== "Escape") return;

      if (this.popup.isOpen) {
        this.popup.close();
        return;
      }
      if (!dropdownMenu.classList.contains("is-menu-open")) return;

      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeMenu();
      hamburgerBtn.focus();
    });
    let swallowClick = false;
    this.addDocumentListener(
      targetDocument,
      "pointerdown",
      (e: Event) => {
        swallowClick = false;
        if (!dropdownMenu.classList.contains("is-menu-open")) return;

        const target = e.target as Node | null;
        if (!target) return;
        if (hamburgerBtn.contains(target)) return;
        if (dropdownMenu.contains(target)) return;
        if (this.popup.contains(target)) return;

        this.closeMenu();
        // A touch outside only closes the menu. Without this it would also open,
        // swipe or long-press the article behind it (#2292).
        if ((e as PointerEvent).pointerType !== "touch") return;
        e.stopPropagation();
        swallowClick = true;
      },
      true,
    );
    this.addDocumentListener(
      targetDocument,
      "click",
      (e: Event) => {
        if (!swallowClick) return;
        swallowClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
    const menuView = targetDocument.defaultView;
    if (menuView) {
      this.addDocumentListener(menuView, "resize", () => {
        if (!dropdownMenu.classList.contains("is-menu-open")) return;
        this.fitMenuToViewport();
      });
    }
  }

  public destroy(): void {
    this.closeMenu();
    this.popup.close();
    this.documentListeners.forEach(({ target, type, listener, capture }) => {
      target.removeEventListener(type, listener, capture);
    });
    this.documentListeners = [];
  }

  public setSearchQuery(query: string): void {
    this.searchQuery = query;
    if (this.searchInput) {
      this.searchInput.value = query;
    }
    this.updateQueryBreakdownText();
  }

  public setSearchScope(scope: ArticleSearchScope): void {
    this.searchScope = scope;
    const trigger = this.rootEl?.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-scope",
    );
    if (!trigger) return;
    const label = articleSearchScopeLabel(scope);
    const value = trigger.querySelector<HTMLElement>(
      ".rss-dashboard-themed-select-value",
    );
    if (value) value.setText(label);
    trigger.setAttribute("aria-valuetext", label);
  }

  public setSearchDraft(
    query: string,
    scope: ArticleSearchScope,
    matchCase: boolean = this.searchMatchCase,
  ): void {
    this.setDraftMatchCase(matchCase);
    this.setSearchQuery(query);
    this.setSearchScope(scope);
  }

  private setDraftMatchCase(matchCase: boolean): void {
    this.searchMatchCase = matchCase;
    this.matchCaseButton?.setAttribute("aria-pressed", String(matchCase));
    this.updateQueryBreakdownText();
  }

  public setSearchFeedback(message: string | null): void {
    this.searchFeedback = message;
    const feedback = this.rootEl?.querySelector<HTMLElement>(
      ".rss-dashboard-article-search-feedback",
    );
    if (feedback) feedback.setText(message ?? "");
    if (this.searchInput) {
      if (message === null) this.searchInput.removeAttribute("aria-invalid");
      else this.searchInput.setAttribute("aria-invalid", "true");
    }
  }

  /**
   * Opens the dropdown if it is closed, then focuses and selects its search
   * input. Resolves true once the input has focus, and false when the menu is
   * not rendered, the input is detached by a re-render, or focus never lands.
   */
  public focusSearch(): Promise<boolean> {
    const input = this.searchInput;
    if (!input || !this.dropdownMenu) return Promise.resolve(false);
    if (!this.dropdownMenu.classList.contains("is-menu-open")) {
      this.toggleMenu();
    }
    return new Promise((resolve) => this.focusWhenVisible(input, 10, resolve));
  }

  /**
   * Focuses one of the search controls, retrying while the menu finishes
   * appearing, and resolves whether focus landed. A menu a render just rebuilt
   * starts hidden and refuses focus, which is how a rejected submit used to
   * lose the control the person was about to retry from (#1977).
   */
  public focusSearchControl(
    control: ArticleMenuSearchControl,
    framesLeft = 10,
  ): Promise<boolean> {
    const menu = this.dropdownMenu;
    if (!menu) return Promise.resolve(false);
    if (!menu.classList.contains("is-menu-open")) this.toggleMenu();
    return new Promise((resolve) =>
      this.focusControlWhenVisible(control, framesLeft, resolve),
    );
  }

  private focusControlWhenVisible(
    control: ArticleMenuSearchControl,
    framesLeft: number,
    done: (focused: boolean) => void,
  ): void {
    const target = this.dropdownMenu?.querySelector<HTMLElement>(
      SEARCH_CONTROL_SELECTORS[control],
    );
    if (!target || !target.isConnected) {
      done(false);
      return;
    }
    target.focus();
    if (target.ownerDocument.activeElement === target) {
      done(true);
      return;
    }
    const view = target.ownerDocument.defaultView;
    if (framesLeft <= 0 || !view) {
      done(false);
      return;
    }
    view.requestAnimationFrame(() =>
      this.focusControlWhenVisible(control, framesLeft - 1, done),
    );
  }

  /**
   * The dropdown fades in (`visibility` only flips once its transition has
   * started), and a hidden input refuses focus. Retry on animation frames until
   * the focus lands, giving up after `framesLeft` frames.
   */
  private focusWhenVisible(
    input: HTMLInputElement,
    framesLeft: number,
    done: (focused: boolean) => void,
  ): void {
    if (!input.isConnected) {
      done(false);
      return;
    }
    input.focus();
    if (input.ownerDocument.activeElement === input) {
      input.select();
      done(true);
      return;
    }
    const view = input.ownerDocument.defaultView;
    if (framesLeft <= 0 || !view) {
      done(false);
      return;
    }
    view.requestAnimationFrame(() =>
      this.focusWhenVisible(input, framesLeft - 1, done),
    );
  }

  private closeMenu(): void {
    this.popup.close();
    this.dropdownMenu?.classList.remove("is-menu-open");
    this.hamburgerBtn?.classList.remove("is-menu-open");
    this.hamburgerBtn?.setAttribute("aria-expanded", "false");
  }

  /**
   * The menu's last Tab stop, which Tab leaves the menu from. It is the last
   * control Tab can reach in DOM order rather than a named row, so adding or
   * removing a row cannot leave the close-on-Tab rule pointing at a control
   * that no longer exists (#1977).
   *
   * A control inside the collapsed search options is not a Tab stop even though
   * it still matches the selector, so it is skipped instead of becoming a "last"
   * control that can never hold focus.
   */
  private getLastFocusableControl(): HTMLElement | null {
    const menu = this.dropdownMenu;
    if (!menu) return null;
    const collapsedOptions = menu.querySelector(
      `.rss-dashboard-article-search-area:not(.${SEARCH_OPTIONS_REVEALED_CLASS})`,
    );
    const controls = Array.from(
      menu.querySelectorAll<HTMLElement>(MENU_FOCUSABLE_CONTROLS),
    )
      .filter((control) => !control.matches(":disabled"))
      .filter((control) => !collapsedOptions?.contains(control));
    return controls.at(-1) ?? null;
  }

  private toggleMenu(): void {
    if (this.dropdownMenu?.classList.contains("is-menu-open")) {
      this.closeMenu();
      return;
    }
    this.popup.close();
    this.dropdownMenu?.classList.add("is-menu-open");
    this.hamburgerBtn?.classList.add("is-menu-open");
    this.hamburgerBtn?.setAttribute("aria-expanded", "true");
    this.fitMenuToViewport();
  }

  /**
   * Caps the open menu at the height the viewport has left below its trigger,
   * so the menu scrolls inside itself on a phone instead of running under the
   * status bar (#1931). The trigger is measured rather than the menu because
   * the menu is still translating while it fades in. A viewport that reports no
   * height (jsdom) or no status bar leaves the stylesheet's fallback in place.
   */
  private fitMenuToViewport(): void {
    const menu = this.dropdownMenu;
    const trigger = this.hamburgerBtn;
    if (!menu || !trigger) return;
    const menuDocument = menu.ownerDocument;
    const view = menuDocument.defaultView;
    if (!view || view.innerHeight <= 0) return;
    const menuTop =
      trigger.getBoundingClientRect().bottom + MENU_TRIGGER_GAP_PX;
    const statusBarHeight =
      menuDocument
        .querySelector<HTMLElement>(".status-bar")
        ?.getBoundingClientRect().height ?? 0;
    // Obsidian's floating bottom bar on phones also covers the menu (#2207).
    const navbar = menuDocument
      .querySelector<HTMLElement>(".mobile-navbar")
      ?.getBoundingClientRect();
    const bottom = Math.min(
      view.innerHeight - statusBarHeight,
      navbar && navbar.height > 0 ? navbar.top : view.innerHeight,
    );
    const available = Math.round(bottom - menuTop - MENU_BOTTOM_GAP_PX);
    menu.style.setProperty(
      "--rss-dashboard-dropdown-max-height",
      `${Math.max(MENU_MIN_HEIGHT_PX, available)}px`,
    );
  }

  private clampCardColumnsPerRow(value: number): number {
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.max(0, Math.min(6, Math.round(value)));
  }

  private clampCardSpacing(value: number): number {
    if (!Number.isFinite(value)) {
      return 15;
    }
    return Math.max(0, Math.min(40, Math.round(value)));
  }

  private createControls(container: HTMLElement, instanceId: number): void {
    const controls = container.createDiv({
      cls: "rss-dashboard-article-controls",
    });

    this.createArticleSearchControls(controls, instanceId);

    const ageRow = controls.createDiv({ cls: "rss-dashboard-age-row" });
    this.popup.createSelector(
      ageRow,
      "history",
      "Age:",
      this.getAgeOptions(),
      () => this.getCurrentAgeFilterValue(),
      (val) =>
        this.callbacks.onFilterChange({
          type: Number(val) === 0 ? "none" : "age",
          value: Number(val),
        }),
      "rss-dashboard-filter",
    );
    this.createRefreshButton(ageRow, "rss-dashboard-view-refresh-button");

    this.popup.createSelector(
      controls,
      "sort-asc",
      "Sort:",
      { Newest: "newest", Oldest: "oldest" },
      () => this.settings.articleSort,
      (val) => this.callbacks.onSortChange(val as "newest" | "oldest"),
      "rss-dashboard-sort",
    );

    this.popup.createSelector(
      controls,
      "folders",
      "Grouping:",
      {
        None: "none",
        Feed: "feed",
        Date: "date",
        "Date > Feed": "date_feed",
        Folder: "folder",
        "Folder > Feed": "folder_feed",
      },
      () => this.settings.articleGroupBy,
      (val) => this.callbacks.onGroupChange(val as ArticleGroupByOption),
      "rss-dashboard-group",
    );

    const viewStyleRow = controls.createDiv({
      cls: "rss-dashboard-view-style-row",
    });
    viewStyleRow.createSpan({
      cls: "rss-dashboard-select-label",
      text: "View:",
    });
    this.popup.createViewStyleSelector(
      viewStyleRow,
      () => this.settings.viewStyle,
      (style) => this.callbacks.onToggleViewStyle(style),
    );

    if (this.settings.viewStyle === "card") {
      this.createDropdownCardLayoutControls(controls);
    } else if (this.settings.viewStyle === "list") {
      this.popup.createSelector(
        controls.createDiv({ cls: "rss-dashboard-view-style-row" }),
        "rows-3",
        "Style:",
        { Comfortable: "comfortable", Compact: "compact" },
        () => this.settings.display.listDensity ?? "comfortable",
        (val) =>
          this.callbacks.onFilterChange({
            type: "batch",
            value: null,
            batch: { listDensity: val as DisplaySettings["listDensity"] },
          }),
        "rss-dashboard-list-density",
      );
    }

    const markAllRow = controls.createDiv({
      cls: "rss-dashboard-mark-all-row",
    });
    markAllRow.createSpan({
      text: "Mark all:",
      cls: "rss-dashboard-mark-all-label",
    });
    const markAllBtns = markAllRow.createDiv({
      cls: "rss-dashboard-mark-all-buttons-row",
    });

    const readBtn = markAllBtns.createEl("button", {
      cls: "rss-dashboard-mark-all-button rss-dashboard-mark-read",
    });
    setIcon(readBtn.createDiv(), "check-circle");
    readBtn.createSpan({ text: "Read", cls: "rss-dashboard-mark-all-text" });
    readBtn.onclick = () => this.callbacks.onMarkAllAsRead();

    const unreadBtn = markAllBtns.createEl("button", {
      cls: "rss-dashboard-mark-all-button",
    });
    setIcon(unreadBtn.createDiv(), "circle");
    unreadBtn.createSpan({
      text: "Unread",
      cls: "rss-dashboard-mark-all-text",
    });
    unreadBtn.onclick = () => this.callbacks.onMarkAllAsUnread();

    this.selectArticlesParent = controls;
    this.createSelectArticlesRow(controls);
  }

  private createArticleSearchControls(
    controls: HTMLElement,
    instanceId: number,
  ): void {
    const searchArea = controls.createDiv({
      cls: "rss-dashboard-article-search-area",
    });
    this.searchOptionsArea = searchArea;
    // Only the Search settings toggle shows or hides the options; no focus
    // change does, because taking a control out of the layout while a press is
    // in progress is what moved the click onto its neighbour (#1931, #1977).
    searchArea.toggleClass(
      SEARCH_OPTIONS_REVEALED_CLASS,
      this.searchOptionsShown(),
    );

    this.searchInstanceId = instanceId;
    const queryRow = searchArea.createDiv({
      cls: "rss-dashboard-article-search-query-row",
    });
    this.searchQueryRow = queryRow;
    const searchContainer = queryRow.createDiv({
      cls: "rss-dashboard-article-search-container",
    });
    setIcon(
      searchContainer.createDiv({ cls: "rss-dashboard-article-search-icon" }),
      "search",
    );
    const searchInput = searchContainer.createEl("input", {
      cls: "rss-dashboard-article-search-input",
      attr: {
        type: "text",
        placeholder: "Search articles...",
        "aria-label":
          "Search article titles. Match case applies to plain text; regex flags decide case.",
        "aria-describedby": this.searchFeedbackId(),
        enterkeyhint: "search",
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    if (this.searchFeedback !== null) {
      searchInput.setAttribute("aria-invalid", "true");
    }
    searchInput.value = this.searchQuery;
    this.searchInput = searchInput;
    searchInput.addEventListener("input", (e) => {
      const val = (e.target as HTMLInputElement).value;
      this.searchQuery = val;
      this.updateQueryBreakdownText();
      this.callbacks.onSearch(val);
    });
    // Enter is the only submit, as in core Search; an empty field submits too,
    // which applies the empty search (#1927).
    searchInput.addEventListener("keydown", (event: KeyboardEvent) => {
      // An Enter that confirms an IME composition belongs to the composition.
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      this.callbacks.onSearchSubmit?.();
    });
    addInputClearButton(searchInput, {
      container: searchContainer,
      label: "Clear search",
    });
    // Match case is drawn right of the clear control, so it comes last in the
    // DOM to keep Tab order the same as what is seen.
    this.createMatchCaseToggle(searchContainer);
    this.createSearchSettingsButton(queryRow);
    this.renderQueryBreakdown();

    searchArea.createDiv({
      cls: "rss-dashboard-article-search-feedback",
      attr: {
        id: this.searchFeedbackId(),
        role: "status",
        "aria-live": "polite",
      },
      text: this.searchFeedback ?? "",
    });

    const scopeRow = searchArea.createDiv({
      cls: "rss-dashboard-article-search-scope-row",
    });
    this.popup.createSelector(
      scopeRow,
      "search",
      "Search in:",
      [
        ["This page", "page"],
        ["All articles", "all"],
      ],
      () => this.searchScope,
      (value) => {
        this.searchScope = value as ArticleSearchScope;
        this.callbacks.onSearchScopeChange?.(this.searchScope);
      },
      "rss-dashboard-article-search-scope",
    );
  }

  /** The Match case toggle, inside the query field beside its clear control. */
  private createMatchCaseToggle(searchContainer: HTMLElement): void {
    this.matchCaseButton = createIconButton({
      parent: searchContainer,
      cls: "rss-dashboard-article-search-match-case clickable-icon",
      label: "Match case",
      // The icon of Match case in Obsidian's own search.
      icon: "uppercase-lowercase-a",
      pressed: this.searchMatchCase,
      onClick: () => {
        this.setDraftMatchCase(!this.searchMatchCase);
        this.callbacks.onSearchMatchCaseChange?.(this.searchMatchCase);
        new Notice(this.searchMatchCase ? "Match case on" : "Match case off");
      },
    });
    // A press keeps focus (and a phone's keyboard) in the field, as the clear
    // control does.
    this.matchCaseButton.addEventListener("mousedown", (event) =>
      event.preventDefault(),
    );
  }

  /**
   * The Search settings disclosure toggle. It shows or hides the Search
   * options, saves the choice, and keeps focus on itself (#1927).
   */
  private createSearchSettingsButton(queryRow: HTMLElement): void {
    const button = createIconButton({
      parent: queryRow,
      cls: "rss-dashboard-article-search-settings clickable-icon",
      label: "Search settings",
      icon: "sliders-horizontal",
      expanded: this.searchOptionsShown(),
      onClick: () => this.toggleSearchOptions(),
    });
    this.searchSettingsButton = button;
  }

  private searchOptionsShown(): boolean {
    return this.settings.display.showSearchOptions === true;
  }

  private toggleSearchOptions(): void {
    this.settings.display.showSearchOptions = !this.searchOptionsShown();
    void this.callbacks.onPersistSettings();
    this.syncSearchOptions();
    this.callbacks.onSearchOptionsToggled?.();
  }

  /** Redraws the toggle and the Search options from the shared preference. */
  public syncSearchOptions(): void {
    const shown = this.searchOptionsShown();
    this.searchSettingsButton?.setAttribute("aria-expanded", String(shown));
    this.searchOptionsArea?.toggleClass(SEARCH_OPTIONS_REVEALED_CLASS, shown);
    this.renderQueryBreakdown();
  }

  /** Adds or removes the Query breakdown to match the preference. */
  private renderQueryBreakdown(): void {
    const input = this.searchInput;
    const queryRow = this.searchQueryRow;
    if (!input || !queryRow) return;
    const breakdownId = `rss-dashboard-article-search-breakdown-${this.searchInstanceId}`;
    const feedbackId = this.searchFeedbackId();

    this.queryBreakdown?.remove();
    this.queryBreakdown = null;
    if (!this.searchOptionsShown()) {
      input.setAttribute("aria-describedby", feedbackId);
      return;
    }

    // Built in the row so it belongs to the row's window, then moved after it.
    const breakdown = queryRow.createDiv({
      cls: "rss-dashboard-article-search-breakdown",
      attr: { id: breakdownId },
    });
    queryRow.after(breakdown);
    this.queryBreakdown = breakdown;
    input.setAttribute("aria-describedby", `${breakdownId} ${feedbackId}`);
    this.updateQueryBreakdownText();
  }

  /** The search feedback line's id, which the field is always described by. */
  private searchFeedbackId(): string {
    return `rss-dashboard-article-search-feedback-${this.searchInstanceId}`;
  }

  private updateQueryBreakdownText(): void {
    const breakdown = this.queryBreakdown;
    if (!breakdown) return;
    breakdown.empty();
    for (const line of describeArticleSearchDraft({
      query: this.searchQuery,
      matchCase: this.searchMatchCase,
    })) {
      breakdown.createDiv({ text: line });
    }
  }

  /** Adds or removes the Select articles row without rebuilding the menu. */
  public setSelectArticlesShown(shown: boolean): void {
    this.callbacks.showSelectArticles = shown;
    this.selectArticlesRow?.remove();
    this.selectArticlesRow = null;
    if (this.selectArticlesParent) {
      this.createSelectArticlesRow(this.selectArticlesParent);
    }
  }

  private createSelectArticlesRow(controls: HTMLElement): void {
    if (
      !this.callbacks.showSelectArticles ||
      !this.callbacks.onSelectArticles
    ) {
      return;
    }
    const row = controls.createDiv({ cls: "rss-dashboard-menu-select-row" });
    this.selectArticlesRow = row;
    const button = row.createEl("button", {
      cls: "rss-dashboard-select-articles-button",
      attr: { type: "button" },
      text: "Select articles",
    });
    button.addEventListener("click", () => {
      this.closeMenu();
      this.callbacks.onSelectArticles?.();
    });
  }

  private createDropdownCardLayoutControls(parent: HTMLElement): void {
    const cardLayoutControls = parent.createDiv({
      cls: "rss-dashboard-dropdown-card-layout-controls",
    });

    const cardsPerRowRow = cardLayoutControls.createDiv({
      cls: "rss-dashboard-dropdown-card-layout-row",
    });
    cardsPerRowRow.createSpan({
      cls: "rss-dashboard-dropdown-card-layout-label",
      text: "Cards / row:",
    });

    const cardsPerRowTrigger = cardsPerRowRow.createDiv({
      cls: "rss-dashboard-dropdown-card-layout-trigger rss-dashboard-themed-select-trigger rss-dashboard-dropdown-cards-per-row-trigger",
      attr: {
        role: "combobox",
        tabindex: "0",
        "aria-label": "Cards per row",
        "aria-haspopup": "listbox",
        "aria-expanded": "false",
      },
    });
    const getCardsPerRowLabel = () => {
      const currentValue = this.clampCardColumnsPerRow(
        this.settings.display.cardColumnsPerRow ?? 0,
      );
      return currentValue === 0 ? "Auto" : String(currentValue);
    };
    cardsPerRowTrigger.createSpan({
      text: getCardsPerRowLabel(),
      cls: "rss-dashboard-themed-select-value",
    });
    cardsPerRowTrigger.setAttribute("aria-valuetext", getCardsPerRowLabel());
    setIcon(
      cardsPerRowTrigger.createDiv({ cls: "rss-dashboard-selector-arrow" }),
      "chevron-down",
    );
    this.popup.bind(cardsPerRowTrigger, {
      options: CARD_COLUMN_OPTIONS,
      getValue: () =>
        String(
          this.clampCardColumnsPerRow(
            this.settings.display.cardColumnsPerRow ?? 0,
          ),
        ),
      onChange: (val) =>
        this.callbacks.onFilterChange({
          type: "batch",
          value: null,
          batch: {
            cardColumnsPerRow: this.clampCardColumnsPerRow(Number(val)),
          },
        }),
    });

    const cardSpacingGroup = cardLayoutControls.createDiv({
      cls: "rss-dashboard-dropdown-card-spacing-group",
    });
    const cardSpacingLabel = cardSpacingGroup.createDiv({
      cls: "rss-dashboard-dropdown-card-layout-label",
      attr: { id: "rss-dashboard-card-spacing-label" },
      text: `Card spacing: ${this.clampCardSpacing(
        this.settings.display.cardSpacing ?? 15,
      )}px`,
    });
    const cardSpacingInput = cardSpacingGroup.createEl("input", {
      cls: "rss-dashboard-dropdown-card-spacing-input",
      attr: {
        type: "range",
        min: "0",
        max: "40",
        step: "1",
        "aria-labelledby": "rss-dashboard-card-spacing-label",
      },
    });
    cardSpacingInput.value = String(
      this.clampCardSpacing(this.settings.display.cardSpacing ?? 15),
    );
    cardSpacingInput.addEventListener("click", (e) => e.stopPropagation());
    cardSpacingInput.addEventListener("input", () => {
      const nextValue = this.clampCardSpacing(Number(cardSpacingInput.value));
      cardSpacingInput.value = String(nextValue);
      cardSpacingLabel.setText(`Card spacing: ${nextValue}px`);
      this.callbacks.onFilterChange({
        type: "card-spacing-live",
        value: nextValue,
      });
    });
    cardSpacingInput.addEventListener("change", () => {
      const nextValue = this.clampCardSpacing(Number(cardSpacingInput.value));
      cardSpacingInput.value = String(nextValue);
      cardSpacingLabel.setText(`Card spacing: ${nextValue}px`);
      this.callbacks.onFilterChange({
        type: "card-spacing-commit",
        value: nextValue,
      });
    });
  }

  private createRefreshButton(parent: HTMLElement, cls: string): void {
    const btn = parent.createEl("button", {
      cls: "rss-dashboard-refresh-button " + cls,
      attr: { "aria-label": "Refresh feeds" },
    });
    setIcon(btn.createDiv({ cls: "rss-dashboard-refresh-icon" }), "refresh-cw");
    btn.onclick = () => this.callbacks.onRefreshFeeds();
  }

  private getAgeOptions(): Record<string, string> {
    return {
      All: "0",
      "1 hour": "3600000",
      "2 hours": "7200000",
      "4 hours": "14400000",
      "8 hours": "28800000",
      "24 hours": "86400000",
      "48 hours": "172800000",
      "3 days": "259200000",
      "1 week": "604800000",
      "2 weeks": "1209600000",
      "1 month": "2592000000",
      "6 months": "15552000000",
      "1 year": "31536000000",
    };
  }

  private getCurrentAgeFilterValue(): string {
    if (this.settings.articleFilter.type !== "age") {
      return "0";
    }

    const currentValue = this.settings.articleFilter.value;
    if (typeof currentValue !== "number" || currentValue <= 0) {
      return "0";
    }

    return String(currentValue);
  }

  private addDocumentListener(
    target: Document | Window,
    type: string,
    listener: EventListenerOrEventListenerObject,
    capture = false,
  ): () => void {
    target.addEventListener(type, listener, capture);
    const entry = { target, type, listener, capture };
    this.documentListeners.push(entry);
    return () => {
      target.removeEventListener(type, listener, capture);
      this.documentListeners = this.documentListeners.filter(
        (existingEntry) => existingEntry !== entry,
      );
    };
  }
}
