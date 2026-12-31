import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { JSDOM } from "jsdom";
import { renderCardView } from "../../../../../src/components/article-list/views/card-view";
import type { BaseViewContext } from "../../../../../src/components/article-list/views/view-types";
import { baseViewContext, baseViewDeps, makeArticle } from "./test-helpers";

describe("card-view", () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = createDiv();
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.clearAllMocks();
  });

  it("renders article cards with title", () => {
    renderCardView(
      container,
      [makeArticle()],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const card = container.querySelector(".rss-dashboard-article-card");
    expect(card).toBeTruthy();
    expect(
      card?.querySelector(".rss-dashboard-article-title")?.textContent,
    ).toBe("Test Article");
  });

  it("tracks focus-visible state on the card without changing the focused control", () => {
    renderCardView(
      container,
      [makeArticle()],
      { ...baseViewContext(), showCardToolbar: true },
      baseViewDeps(),
    );

    const card = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-card",
    );
    const title = card?.querySelector<HTMLElement>(
      ".rss-dashboard-article-title",
    );
    if (!card || !title) throw new Error("card title was not rendered");
    const matches = vi
      .spyOn(title, "matches")
      .mockImplementation((selector) => selector === ":focus-visible");

    title.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));

    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(true);
    expect(document.activeElement).not.toBe(title);

    matches.mockReturnValue(false);
    title.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));

    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(false);
  });

  it("clears the card focus-visible state when focus moves outside the card", () => {
    renderCardView(
      container,
      [makeArticle()],
      { ...baseViewContext(), showCardToolbar: true },
      baseViewDeps(),
    );

    const card = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-card",
    );
    const title = card?.querySelector<HTMLElement>(
      ".rss-dashboard-article-title",
    );
    if (!card || !title) throw new Error("card title was not rendered");
    const outside = container.createEl("button");
    vi.spyOn(title, "matches").mockReturnValue(true);
    vi.spyOn(outside, "matches").mockReturnValue(true);

    title.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(true);

    title.dispatchEvent(
      new FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: outside,
      }),
    );

    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(false);
  });

  it("tracks focus-visible state for controls adopted from a popout window", () => {
    renderCardView(
      container,
      [makeArticle()],
      { ...baseViewContext(), showCardToolbar: true },
      baseViewDeps(),
    );

    const card = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-card",
    );
    if (!card) throw new Error("article card was not rendered");

    const popout = new JSDOM("<!doctype html><html><body></body></html>");
    const popoutControl = popout.window.document.createElement("button");
    card.appendChild(popoutControl);
    vi.spyOn(popoutControl, "matches").mockReturnValue(true);
    const outside = container.createEl("button");

    popoutControl.dispatchEvent(
      new popout.window.FocusEvent("focusin", { bubbles: true }),
    );
    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(true);

    popoutControl.dispatchEvent(
      new popout.window.FocusEvent("focusout", {
        bubbles: true,
        relatedTarget: outside,
      }),
    );
    expect(
      card.classList.contains("rss-dashboard-article-card--focus-visible"),
    ).toBe(false);
    popout.window.close();
  });

  it("renders card tags from the registry when article copies are stale", () => {
    const context = baseViewContext();
    context.tagAppearanceSettings = {
      availableTags: [
        { name: "Topic", color: "#234567", textColor: "#765432" },
      ],
    };
    renderCardView(
      container,
      [
        makeArticle({
          tags: [{ name: "Topic", color: "#stale", textColor: "#stale" }],
        }),
      ],
      { ...context, showCardToolbar: false },
      baseViewDeps(),
    );

    const chip = container.querySelector<HTMLElement>(
      ".rss-dashboard-card-tags-region .rss-dashboard-tag-badge",
    );
    expect(chip?.style.getPropertyValue("--tag-color")).toBe("#234567");
    expect(chip?.style.getPropertyValue("--tag-text-color")).toBe("#765432");
  });

  it("orders keyboard stops as card opener, text, toolbar actions, then the next card", () => {
    const toolbarActions = [
      "Mark as read",
      "Save article",
      "Star article",
      "Manage tags",
    ];
    const createArticleActionButtons = (toolbar: HTMLElement) => {
      toolbarActions.forEach((label) => {
        toolbar.createEl("button", {
          text: label,
          attr: { "aria-label": label },
        });
      });
    };
    const ctx = baseViewContext();
    const firstArticle = makeArticle({
      coverImage: "https://example.com/cover.jpg",
    });
    const secondArticle = makeArticle({
      guid: "second-article-guid",
      title: "Second Article",
    });

    renderCardView(
      container,
      [firstArticle, secondArticle],
      { ...ctx, showCardToolbar: true },
      baseViewDeps({ createArticleActionButtons }),
    );

    const firstCard = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-card",
    )!;
    const firstStops = Array.from(
      firstCard.querySelectorAll<HTMLElement>('button, [tabindex="0"]'),
    );
    const allStops = Array.from(
      container.querySelectorAll<HTMLElement>('button, [tabindex="0"]'),
    );
    const secondOpener = container
      .querySelectorAll<HTMLElement>(".rss-dashboard-article-card")[1]
      .querySelector<HTMLElement>(".rss-dashboard-card-open-button");

    expect(
      firstStops.map((stop) =>
        stop.classList.contains("rss-dashboard-card-open-button")
          ? "open"
          : stop.classList.contains("rss-dashboard-article-title")
            ? "title"
            : stop.classList.contains("rss-dashboard-article-feed")
              ? "feed"
              : stop.matches(
                    ".rss-dashboard-summary-overlay, .rss-dashboard-cover-summary-only",
                  )
                ? "description"
                : stop.getAttribute("aria-label"),
      ),
    ).toEqual(["open", "title", "feed", "description", ...toolbarActions]);
    const lastFirstCardStop = firstStops[firstStops.length - 1];
    expect(allStops[allStops.indexOf(lastFirstCardStop) + 1]).toBe(
      secondOpener,
    );
    expect(firstStops[0].getAttribute("aria-label")).toContain(
      firstArticle.title,
    );
    expect(firstStops[0].getAttribute("aria-label")).toContain(
      firstArticle.feedTitle,
    );
    expect(firstStops[0].getAttribute("aria-describedby")).toBeTruthy();
    expect(firstStops[1].getAttribute("role")).toBe("heading");
    expect(firstStops[1].getAttribute("aria-level")).toBe("3");
  });

  it("opens a card from its primary button but not from its text stops", () => {
    const article = makeArticle();
    const onArticleClick = vi.fn();
    renderCardView(
      container,
      [article],
      {
        ...baseViewContext({
          callbacks: { onArticleClick },
        }),
        showCardToolbar: false,
      },
      baseViewDeps(),
    );

    const card = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-card",
    )!;
    const openButton = card.querySelector<HTMLButtonElement>(
      ".rss-dashboard-card-open-button",
    )!;
    const globalEnterForButton = vi.fn();
    document.addEventListener("keydown", globalEnterForButton);
    const enterEvent = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    openButton.dispatchEvent(enterEvent);
    expect(globalEnterForButton).not.toHaveBeenCalled();
    expect(enterEvent.defaultPrevented).toBe(false);
    document.removeEventListener("keydown", globalEnterForButton);

    openButton.click();
    expect(onArticleClick).toHaveBeenCalledTimes(1);
    expect(onArticleClick).toHaveBeenCalledWith(article);

    onArticleClick.mockClear();
    const textStops = card.querySelectorAll<HTMLElement>(
      ".rss-dashboard-article-title, .rss-dashboard-article-feed, .rss-dashboard-summary-overlay, .rss-dashboard-cover-summary-only",
    );
    const globalEnterFromText = vi.fn();
    document.addEventListener("keydown", globalEnterFromText);
    textStops.forEach((stop) => {
      stop.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    document.removeEventListener("keydown", globalEnterFromText);
    expect(globalEnterFromText).not.toHaveBeenCalled();
    expect(onArticleClick).not.toHaveBeenCalled();
  });

  it("schedules math rendering for a card title while preserving its source", () => {
    const scheduleMathRendering = vi.fn();
    const rawTitle = String.raw`Direct product of $\mathrm{SL}_n$`;
    renderCardView(
      container,
      [makeArticle({ title: rawTitle })],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps({ scheduleMathRendering }),
    );

    const title = container.querySelector<HTMLElement>(
      ".rss-dashboard-article-title",
    );
    expect(scheduleMathRendering).toHaveBeenCalledWith(title);
    expect(title?.dataset.articleTitle).toBe(rawTitle);
  });

  it("adds has-tags class when article has tags", () => {
    renderCardView(
      container,
      [
        makeArticle({
          tags: [{ name: "tech", color: "#ff0000" }],
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(
      container.querySelector(".rss-dashboard-article-card--has-tags"),
    ).toBeTruthy();
    expect(
      container.querySelector(".rss-dashboard-card-tags-region"),
    ).toBeTruthy();
  });

  it("shows the first-seen date in the card footer when pubDate is empty and the fallback setting is on", () => {
    const firstSeenMs = Date.parse("2026-01-01T00:00:00Z");
    const ctx = baseViewContext();
    ctx.settings.useFirstSeenDateFallback = true;
    renderCardView(
      container,
      [makeArticle({ pubDate: "", firstSeenMs })],
      {
        ...ctx,
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const dateEl = container.querySelector(".rss-dashboard-article-date");
    expect(dateEl?.textContent).not.toMatch(/Invalid date/i);
    expect(dateEl?.textContent).toMatch(/\*$/);
    expect(dateEl?.getAttribute("aria-label")).toContain("First seen:");
  });

  it("shows 'Unknown date', not the first-seen date, in the card footer when pubDate is empty and the fallback setting is off", () => {
    const firstSeenMs = Date.parse("2026-01-01T00:00:00Z");
    renderCardView(
      container,
      [makeArticle({ pubDate: "", firstSeenMs })],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const dateEl = container.querySelector(".rss-dashboard-article-date");
    expect(dateEl?.textContent).not.toMatch(/Invalid date/i);
    expect(dateEl?.textContent).toBe("Unknown date");
    expect(dateEl?.textContent).not.toMatch(/\*$/);
    expect(dateEl?.getAttribute("aria-label")).not.toContain("First seen:");
  });

  it("renders cover image when coverImage is set", () => {
    renderCardView(
      container,
      [makeArticle({ coverImage: "https://example.com/cover.jpg" })],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeTruthy();
  });

  it("uses a cached preview URL only when image caching is enabled", () => {
    const resolveCachedImageUrl = vi.fn(() => "app://local/cache/cover.jpg");
    renderCardView(
      container,
      [makeArticle({ coverImage: "https://example.com/cover.jpg" })],
      {
        ...baseViewContext(),
        settings: {
          ...baseViewContext().settings,
          display: {
            ...baseViewContext().settings.display,
            allowImageCaching: true,
          },
        },
        resolveCachedImageUrl,
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(resolveCachedImageUrl).toHaveBeenCalledWith(
      "https://example.com/cover.jpg",
    );
    expect(
      container
        .querySelector(".rss-dashboard-cover-image")
        ?.getAttribute("src"),
    ).toBe("app://local/cache/cover.jpg");
  });

  it("retries the remote preview URL when a cached Card image fails", () => {
    renderCardView(
      container,
      [makeArticle({ coverImage: "https://example.com/cover.jpg" })],
      {
        ...baseViewContext(),
        settings: {
          ...baseViewContext().settings,
          display: {
            ...baseViewContext().settings.display,
            allowImageCaching: true,
          },
        },
        resolveCachedImageUrl: () => "app://local/cache/cover.jpg",
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const image = container.querySelector(
      ".rss-dashboard-cover-image",
    ) as HTMLImageElement;
    image.dispatchEvent(new Event("error"));

    expect(image.getAttribute("src")).toBe("https://example.com/cover.jpg");
  });

  it.each([
    { showCoverImage: true, showSummary: true, image: true, summary: true },
    { showCoverImage: true, showSummary: false, image: true, summary: false },
    { showCoverImage: false, showSummary: true, image: false, summary: true },
    { showCoverImage: false, showSummary: false, image: false, summary: false },
  ])(
    "renders Card View previews independently when cover images are $showCoverImage and summaries are $showSummary",
    ({ showCoverImage, showSummary, image, summary }) => {
      renderCardView(
        container,
        [makeArticle({ coverImage: "https://example.com/cover.jpg" })],
        {
          ...baseViewContext(),
          settings: {
            highlights: {
              highlightInTitles: false,
              highlightInSummaries: false,
            },
            display: {
              showCoverImage,
              showSummary,
              articleDateStyle: "relative",
            },
          } as BaseViewContext["settings"],
          showCardToolbar: true,
        },
        baseViewDeps(),
      );

      expect(!!container.querySelector(".rss-dashboard-cover-image")).toBe(
        image,
      );
      expect(
        !!container.querySelector(
          ".rss-dashboard-summary-overlay, .rss-dashboard-cover-summary-only",
        ),
      ).toBe(summary);
      expect(
        !!container.querySelector(".rss-dashboard-card-preview-region"),
      ).toBe(image || summary);
    },
  );

  it("renders summary-only preview when no image is available", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "",
          fallbackIconUrl: "https://example.com/logo.png",
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only")?.textContent,
    ).toBe("Article description text");
  });

  it("renders summary-only preview when stale cover media is a LaTeX formula", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "https://s0.wp.com/latex.php?latex=%7Bx%7D&bg=ffffff",
          content:
            '<p>Formula <img class="latex" src="https://s0.wp.com/latex.php?latex=%7Bx%7D&amp;bg=ffffff" /></p>',
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only")?.textContent,
    ).toBe("Article description text");
  });

  it("uses a valid stored image when the preferred cover is a stale formula", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "https://s0.wp.com/latex.php?latex=%7Bx%7D&bg=ffffff",
          image: "https://example.com/article-photo.jpg",
          content: "",
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(
      container
        .querySelector(".rss-dashboard-cover-image")
        ?.getAttribute("src"),
    ).toBe("https://example.com/article-photo.jpg");
  });

  it("renders summary-only preview when a cover image fails", () => {
    renderCardView(
      container,
      [makeArticle({ coverImage: "https://example.com/broken.jpg" })],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const image = container.querySelector(
      "img.rss-dashboard-cover-image",
    ) as HTMLImageElement;
    image.dispatchEvent(new Event("error"));

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only")?.textContent,
    ).toBe("Article description text");
  });

  it("does not render a summary fallback after an image error when summaries are disabled", () => {
    renderCardView(
      container,
      [makeArticle({ coverImage: "https://example.com/broken.jpg" })],
      {
        ...baseViewContext(),
        settings: {
          highlights: {
            highlightInTitles: false,
            highlightInSummaries: false,
          },
          display: {
            showCoverImage: true,
            showSummary: false,
            articleDateStyle: "relative",
          },
        } as BaseViewContext["settings"],
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    const image = container.querySelector(
      "img.rss-dashboard-cover-image",
    ) as HTMLImageElement;
    image.dispatchEvent(new Event("error"));

    expect(
      container.querySelector(".rss-dashboard-card-preview-region"),
    ).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only"),
    ).toBeFalsy();
  });

  it("shows a placeholder when no image or summary text is available", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "",
          content: "",
          description: "",
          fallbackIconUrl: "https://example.com/logo.png",
          summary: "",
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(
      container.querySelector(".rss-dashboard-card-preview-placeholder")
        ?.textContent,
    ).toBe("No description");
  });

  it("renders card footer toolbar when showCardToolbar is true", () => {
    const deps = baseViewDeps();
    renderCardView(
      container,
      [makeArticle()],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      deps,
    );

    expect(container.querySelector(".rss-dashboard-card-footer")).toBeTruthy();
    expect(deps.createArticleActionButtons).toHaveBeenCalled();
    expect(deps.scheduleCardTagLayout).toHaveBeenCalled();
  });

  it("omits card footer when showCardToolbar is false", () => {
    const deps = baseViewDeps();
    renderCardView(
      container,
      [makeArticle()],
      {
        ...baseViewContext(),
        showCardToolbar: false,
      },
      deps,
    );

    expect(container.querySelector(".rss-dashboard-card-footer")).toBeFalsy();
    expect(deps.createArticleActionButtons).not.toHaveBeenCalled();
    expect(deps.scheduleCardTagLayout).toHaveBeenCalled();
  });

  it("calls onArticleClick when card is clicked", () => {
    const article = makeArticle();
    const onArticleClick = vi.fn();
    renderCardView(
      container,
      [article],
      {
        ...baseViewContext({ callbacks: { onArticleClick } }),
        showCardToolbar: false,
      },
      baseViewDeps(),
    );

    container
      .querySelector(".rss-dashboard-article-card")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(onArticleClick).toHaveBeenCalledWith(article);
  });

  it("shows summary-only when content contains only a tracking pixel image", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "",
          content:
            "<img src='https://media.npr.org/include/images/tracking/npr-rss-pixel.png?story=123' />",
          description: "U.S. launches a second-round of strikes against Iran.",
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only")?.textContent,
    ).toBe("U.S. launches a second-round of strikes against Iran.");
  });

  it("shows summary-only when the only content image is a 1 by 1 counter", () => {
    renderCardView(
      container,
      [
        makeArticle({
          coverImage: "",
          content:
            '<p>An invented description of an invented discovery.</p><img src="https://counter.example.com/content/123456/count.gif" width="1" height="1">',
          description: "An invented description of an invented discovery.",
        }),
      ],
      {
        ...baseViewContext(),
        showCardToolbar: true,
      },
      baseViewDeps(),
    );

    expect(container.querySelector(".rss-dashboard-cover-image")).toBeFalsy();
    expect(
      container.querySelector(".rss-dashboard-cover-summary-only")?.textContent,
    ).toBe("An invented description of an invented discovery.");
  });

  describe("fetch cover image affordance (#1314)", () => {
    function fetchButton(): HTMLButtonElement | null {
      return container.querySelector<HTMLButtonElement>(
        ".rss-dashboard-fetch-cover-button",
      );
    }

    function renderWith(overrides: {
      article?: Parameters<typeof makeArticle>[0];
      deps?: Parameters<typeof baseViewDeps>[0];
      context?: Parameters<typeof baseViewContext>[0];
    }) {
      renderCardView(
        container,
        [makeArticle(overrides.article)],
        { ...baseViewContext(overrides.context), showCardToolbar: false },
        baseViewDeps({ fetchCoverImage: vi.fn(), ...overrides.deps }),
      );
    }

    it("offers to fetch a cover when the item has none", () => {
      renderWith({});

      const button = fetchButton();
      expect(button?.tagName).toBe("BUTTON");
      expect(button?.getAttribute("type")).toBe("button");
      expect(button?.getAttribute("aria-label")).toBe(
        "Fetch and replace cover image (Shift + c)",
      );
    });

    it("offers to replace the cover the item already has", () => {
      renderWith({
        article: { coverImage: "https://cdn.example.com/old.jpg" },
      });

      expect(fetchButton()?.getAttribute("aria-label")).toBe(
        "Replace cover image from the fetch (Shift + c)",
      );
    });

    it("puts the control at the end of the card's tag row, after the chips", () => {
      renderWith({
        article: {
          tags: [
            { name: "tech", color: "#ff0000" },
            { name: "news", color: "#00ff00" },
          ],
        },
      });

      const region = container.querySelector<HTMLElement>(
        ".rss-dashboard-card-tags-region",
      );
      const button = fetchButton();

      // Beside the tag container, never inside it: the layout pass empties and
      // re-measures the container, and the `+n` count would count the control.
      expect(button?.parentElement).toBe(region);
      expect(region?.lastElementChild).toBe(button);
      expect(
        region?.querySelector(".rss-dashboard-tag-container")
          ?.nextElementSibling,
      ).toBe(button);
    });

    it("renders the tag row for an untagged card when the control lives in it", () => {
      renderWith({ article: { tags: [] } });

      const region = container.querySelector<HTMLElement>(
        ".rss-dashboard-card-tags-region",
      );
      expect(region).not.toBeNull();
      expect(
        region?.querySelector(".rss-dashboard-tag-container")?.children.length,
      ).toBe(0);
      expect(fetchButton()?.parentElement).toBe(region);
    });

    it("renders no tag row when it would hold nothing", () => {
      renderCardView(
        container,
        [makeArticle()],
        { ...baseViewContext(), showCardToolbar: false },
        baseViewDeps(),
      );

      expect(
        container.querySelector(".rss-dashboard-card-tags-region"),
      ).toBeNull();
    });

    it("omits the control when the dashboard offers no cover fetch", () => {
      renderCardView(
        container,
        [makeArticle()],
        { ...baseViewContext(), showCardToolbar: false },
        baseViewDeps(),
      );

      expect(fetchButton()).toBeNull();
    });

    it("omits the control while cover images are hidden", () => {
      renderWith({
        context: {
          settings: {
            ...baseViewContext().settings,
            display: {
              ...baseViewContext().settings.display,
              showCoverImage: false,
            },
          },
        },
      });

      expect(fetchButton()).toBeNull();
    });

    it("omits the control for an item with no article link", () => {
      renderWith({ article: { link: "" } });

      expect(fetchButton()).toBeNull();
    });

    it("fetches on activation without opening the article, rebuilding the card when a cover was found", async () => {
      const onArticleClick = vi.fn();
      const fetchCoverImage = vi.fn().mockResolvedValue(true);
      const replaceArticle = vi.fn();
      renderCardView(
        container,
        [makeArticle()],
        {
          ...baseViewContext({ callbacks: { onArticleClick } }),
          showCardToolbar: false,
        },
        baseViewDeps({ fetchCoverImage, replaceArticle }),
      );

      fetchButton()?.click();

      await vi.waitFor(() => expect(replaceArticle).toHaveBeenCalledTimes(1));
      expect(fetchCoverImage).toHaveBeenCalledTimes(1);
      expect(onArticleClick).not.toHaveBeenCalled();
    });

    it("ignores a card click that began on the control", () => {
      const onArticleClick = vi.fn();
      const fetchCoverImage = vi.fn().mockResolvedValue(false);
      renderCardView(
        container,
        [makeArticle()],
        {
          ...baseViewContext({ callbacks: { onArticleClick } }),
          showCardToolbar: false,
        },
        baseViewDeps({ fetchCoverImage }),
      );
      const card = container.querySelector<HTMLElement>(
        ".rss-dashboard-article-card",
      )!;

      // A tap that starts on the control and drifts before release is
      // dispatched at the nearest common ancestor, so the card sees it.
      fetchButton()!.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(onArticleClick).not.toHaveBeenCalled();
      expect(fetchCoverImage).not.toHaveBeenCalled();

      // The press is spent: the next plain card click opens it again.
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(onArticleClick).toHaveBeenCalledTimes(1);
    });

    it("leaves the card in place when the page had no cover", async () => {
      const fetchCoverImage = vi.fn().mockResolvedValue(false);
      const replaceArticle = vi.fn();
      renderCardView(
        container,
        [makeArticle()],
        { ...baseViewContext(), showCardToolbar: false },
        baseViewDeps({ fetchCoverImage, replaceArticle }),
      );

      fetchButton()?.click();

      await vi.waitFor(() => expect(fetchCoverImage).toHaveBeenCalledTimes(1));
      expect(replaceArticle).not.toHaveBeenCalled();
    });

    it("stops Enter and Space from reaching dashboard shortcuts", () => {
      const onArticleClick = vi.fn();
      const seen: string[] = [];
      container.addEventListener("keydown", (event) => {
        seen.push(event.key);
      });
      renderCardView(
        container,
        [makeArticle()],
        {
          ...baseViewContext({ callbacks: { onArticleClick } }),
          showCardToolbar: false,
        },
        baseViewDeps({ fetchCoverImage: vi.fn() }),
      );
      const button = fetchButton()!;

      button.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      button.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true }),
      );
      expect(seen).toEqual([]);
      expect(onArticleClick).not.toHaveBeenCalled();

      // A key the control does not handle still reaches the dashboard.
      button.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      );
      expect(seen).toEqual(["Tab"]);
    });

    it("marks the card busy while the fetch runs and clears it afterwards", async () => {
      let finish!: (found: boolean) => void;
      const fetchCoverImage = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
      );
      renderCardView(
        container,
        [makeArticle()],
        { ...baseViewContext(), showCardToolbar: false },
        baseViewDeps({ fetchCoverImage }),
      );
      const card = container.querySelector<HTMLElement>(
        ".rss-dashboard-article-card",
      )!;

      fetchButton()?.click();

      expect(card.classList.contains("rss-dashboard-cover-fetching")).toBe(
        true,
      );
      expect(card.getAttribute("aria-busy")).toBe("true");

      finish(false);
      await vi.waitFor(() =>
        expect(card.classList.contains("rss-dashboard-cover-fetching")).toBe(
          false,
        ),
      );
      expect(card.hasAttribute("aria-busy")).toBe(false);
    });

    describe("restore states (#1330)", () => {
      const FETCHED_COVER = "https://page.example.com/hero.jpg";
      const FEED_COVER = "https://img.example.com/feed.jpg";

      function fetchedArticle(
        overrides: Parameters<typeof makeArticle>[0] = {},
      ) {
        return makeArticle({
          coverImage: FETCHED_COVER,
          coverImageFromPage: true,
          content: `<p><img src="${FEED_COVER}"></p>`,
          ...overrides,
        });
      }

      it("offers the restore, with the restore icon, when the feed still has an image", () => {
        renderWith({
          article: fetchedArticle(),
          deps: { restoreCoverImage: vi.fn() },
        });

        const button = fetchButton();
        expect(button?.getAttribute("aria-label")).toBe(
          "Restore cover image from feed (Shift + c)",
        );
        expect(button?.querySelector("svg.lucide-rotate-ccw")).not.toBeNull();
        expect(button?.querySelector("svg.lucide-download")).toBeNull();
      });

      it("offers the removal when the feed supplies no image", () => {
        renderWith({
          article: fetchedArticle({ content: "", description: "" }),
          deps: { restoreCoverImage: vi.fn() },
        });

        expect(fetchButton()?.getAttribute("aria-label")).toBe(
          "Remove fetched cover image (Shift + c)",
        );
      });

      it("runs the restore on activation and rebuilds the card, fetching nothing", async () => {
        const restoreCoverImage = vi.fn().mockResolvedValue(true);
        const fetchCoverImage = vi.fn().mockResolvedValue(true);
        const replaceArticle = vi.fn();
        renderCardView(
          container,
          [fetchedArticle()],
          { ...baseViewContext(), showCardToolbar: false },
          baseViewDeps({ restoreCoverImage, fetchCoverImage, replaceArticle }),
        );

        fetchButton()?.click();

        await vi.waitFor(() => expect(replaceArticle).toHaveBeenCalledTimes(1));
        expect(restoreCoverImage).toHaveBeenCalledTimes(1);
        expect(fetchCoverImage).not.toHaveBeenCalled();
      });

      it("leaves the card in place when the restore could not be written", async () => {
        const restoreCoverImage = vi.fn().mockResolvedValue(false);
        const replaceArticle = vi.fn();
        renderCardView(
          container,
          [fetchedArticle()],
          { ...baseViewContext(), showCardToolbar: false },
          baseViewDeps({ restoreCoverImage, replaceArticle }),
        );

        fetchButton()?.click();

        await vi.waitFor(() =>
          expect(restoreCoverImage).toHaveBeenCalledTimes(1),
        );
        expect(replaceArticle).not.toHaveBeenCalled();
      });

      it("does not dim the card, since a restore has nothing to wait for", async () => {
        const restoreCoverImage = vi.fn().mockResolvedValue(true);
        renderCardView(
          container,
          [fetchedArticle()],
          { ...baseViewContext(), showCardToolbar: false },
          baseViewDeps({ restoreCoverImage }),
        );
        const card = container.querySelector<HTMLElement>(
          ".rss-dashboard-article-card",
        )!;

        fetchButton()?.click();

        expect(card.classList.contains("rss-dashboard-cover-fetching")).toBe(
          false,
        );
        expect(card.hasAttribute("aria-busy")).toBe(false);
      });
    });
  });
});
