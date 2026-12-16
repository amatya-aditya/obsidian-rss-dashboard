import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { FeedItem } from "../../../../../src/types/types";
import { App, Menu } from "obsidian";
import { PodcastDownloadService } from "../../../../../src/services/podcast-download-service";
import {
  createSaveButton,
  createReadToggle,
  createStarToggle,
  createTagsToggle,
  createActionButtons,
  type CreateActionButtonArgs,
} from "../../../../../src/components/article-list/utils/article-actions";

describe("podcast audio action in the card Save menu", () => {
  const podcast = (): FeedItem => ({
    title: "Episode",
    link: "https://example.com/episode",
    description: "",
    pubDate: "2026-03-01T00:00:00.000Z",
    guid: "podcast-episode",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Show",
    feedUrl: "https://example.com/show.xml",
    coverImage: "",
    mediaType: "podcast",
    audioUrl: "https://example.com/episode.mp3",
  });

  function args(
    overrides: Partial<CreateActionButtonArgs>,
  ): CreateActionButtonArgs {
    return {
      article: podcast(),
      actionToolbar: createDiv(),
      mode: "full",
      settings: {},
      callbacks: {
        onArticleCustomSave: vi.fn(),
        onArticleSave: vi.fn(),
        onOpenSavedArticle: vi.fn(),
      },
      deps: { showTagsDropdown: () => {} },
      ...overrides,
    };
  }

  it("puts the download action in the Save menu, not a second toolbar icon", () => {
    const service = new PodcastDownloadService(App.createMock());
    const toolbar = createDiv();
    createActionButtons(
      args({ actionToolbar: toolbar, podcastDownloadService: service }),
    );

    // Four controls, as on every other card: read, save, star, tags.
    expect(toolbar.querySelectorAll("button").length).toBe(4);
    expect(
      toolbar.querySelector(".rss-dashboard-podcast-audio-toggle"),
    ).toBeNull();

    toolbar
      .querySelector<HTMLButtonElement>(".rss-dashboard-save-toggle")!
      .click();
    expect(Menu.lastItems.map((item) => item.title)).toEqual([
      "Download podcast audio",
      "Save with default settings",
      "Save to custom folder...",
    ]);
  });

  it("says delete once the episode is downloaded", () => {
    const service = new PodcastDownloadService(App.createMock());
    vi.spyOn(service, "getAudioFileState").mockReturnValue("available");
    const toolbar = createDiv();
    createActionButtons(
      args({ actionToolbar: toolbar, podcastDownloadService: service }),
    );

    toolbar
      .querySelector<HTMLButtonElement>(".rss-dashboard-save-toggle")!
      .click();

    expect(Menu.lastItems[0]?.title).toBe("Delete podcast download");
  });

  it("opens the menu for a saved podcast instead of jumping to the note", () => {
    const service = new PodcastDownloadService(App.createMock());
    const article = { ...podcast(), saved: true };
    const callbacks = args({}).callbacks;
    const toolbar = createDiv();
    createActionButtons(
      args({
        actionToolbar: toolbar,
        podcastDownloadService: service,
        article,
        callbacks,
      }),
    );

    toolbar
      .querySelector<HTMLButtonElement>(".rss-dashboard-save-toggle")!
      .click();

    expect(callbacks.onOpenSavedArticle).not.toHaveBeenCalled();
    expect(Menu.lastItems.map((item) => item.title)).toEqual([
      "Download podcast audio",
      "Open saved note",
      "Save a copy with a custom template…",
    ]);
  });

  it("leaves a non-podcast card with the two note choices", () => {
    const service = new PodcastDownloadService(App.createMock());
    const toolbar = createDiv();
    createActionButtons(
      args({
        actionToolbar: toolbar,
        podcastDownloadService: service,
        article: { ...podcast(), mediaType: "article", audioUrl: undefined },
      }),
    );

    toolbar
      .querySelector<HTMLButtonElement>(".rss-dashboard-save-toggle")!
      .click();

    expect(Menu.lastItems.map((item) => item.title)).toEqual([
      "Save with default settings",
      "Save to custom folder...",
    ]);
  });
});

describe("article-actions utils", () => {
  let actionToolbar: HTMLElement;
  let article: FeedItem;

  beforeEach(() => {
    actionToolbar = createDiv();
    document.body.appendChild(actionToolbar);

    article = {
      title: "Test Article",
      link: "https://example.com/article",
      description: "Description",
      pubDate: "2024-01-01",
      guid: "test-article-guid",
      read: false,
      starred: false,
      tags: [],
      feedTitle: "Test Feed",
      feedUrl: "https://example.com/feed",
      coverImage: "",
    };
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.clearAllMocks();
  });

  const baseArgs = (
    overrides: Partial<CreateActionButtonArgs> = {},
  ): CreateActionButtonArgs => ({
    article,
    actionToolbar,
    mode: "full" as const,
    settings: {},
    callbacks: {},
    deps: { showTagsDropdown: () => {} },
    ...overrides,
  });

  describe("createReadToggle", () => {
    it("leaves the visible read control unchanged in read-only storage", () => {
      const onArticleUpdate = vi.fn();
      createReadToggle(
        baseArgs({
          callbacks: { onArticleUpdate },
          deps: { showTagsDropdown: vi.fn(), isReadOnlyStorage: true },
        }),
      );
      const toggle = actionToolbar.querySelector<HTMLButtonElement>(
        ".rss-dashboard-read-toggle",
      );

      toggle?.click();

      expect(toggle?.disabled).toBe(false);
      expect(article.read).toBe(false);
      expect(onArticleUpdate).not.toHaveBeenCalled();
    });

    it("leaves the visible read control unchanged in read-only storage", () => {
      const onArticleUpdate = vi.fn();
      createReadToggle(
        baseArgs({
          callbacks: { onArticleUpdate },
          deps: { showTagsDropdown: vi.fn(), isReadOnlyStorage: true },
        }),
      );
      const toggle = actionToolbar.querySelector<HTMLButtonElement>(
        ".rss-dashboard-read-toggle",
      );

      toggle?.click();

      expect(toggle?.disabled).toBe(false);
      expect(article.read).toBe(false);
      expect(onArticleUpdate).not.toHaveBeenCalled();
    });

    it("creates read toggle element with correct initial state", () => {
      createReadToggle(baseArgs());

      const toggle = actionToolbar.querySelector(".rss-dashboard-read-toggle");
      expect(toggle).toBeTruthy();
      expect(toggle?.classList.contains("unread")).toBe(true);
    });

    it("renders as read when article is already read", () => {
      article.read = true;
      createReadToggle(baseArgs());

      const toggle = actionToolbar.querySelector(".rss-dashboard-read-toggle");
      expect(toggle?.classList.contains("read")).toBe(true);
    });
  });

  describe("createStarToggle", () => {
    it("creates star toggle element with correct initial state", () => {
      createStarToggle(baseArgs());

      const toggle = actionToolbar.querySelector(".rss-dashboard-star-toggle");
      expect(toggle).toBeTruthy();
      expect(toggle?.classList.contains("unstarred")).toBe(true);
      expect(
        toggle?.querySelector(
          ".rss-dashboard-star-preview-icon svg.lucide-star",
        ),
      ).toBeTruthy();
    });

    it("renders as starred when article is starred", () => {
      article.starred = true;
      createStarToggle(baseArgs());

      const toggle = actionToolbar.querySelector(".rss-dashboard-star-toggle");
      expect(toggle?.classList.contains("starred")).toBe(true);
    });

    it("keeps the star control visible and leaves its state unchanged while read-only", () => {
      const onArticleUpdate = vi.fn();
      createStarToggle(
        baseArgs({
          callbacks: { onArticleUpdate },
          deps: { showTagsDropdown: vi.fn(), isReadOnlyStorage: true },
        }),
      );

      const toggle = actionToolbar.querySelector<HTMLButtonElement>(
        ".rss-dashboard-star-toggle",
      );
      expect(toggle?.disabled).toBe(false);
      toggle?.click();
      expect(article.starred).toBe(false);
      expect(onArticleUpdate).not.toHaveBeenCalled();
    });
  });

  describe("createTagsToggle", () => {
    it("creates tag dropdown toggle element", () => {
      createTagsToggle(baseArgs());

      const toggle = actionToolbar.querySelector(".rss-dashboard-tags-toggle");
      expect(toggle).toBeTruthy();
    });

    it("delegates to showTagsDropdown on click", () => {
      const showTagsDropdown = vi.fn();
      createTagsToggle(baseArgs({ deps: { showTagsDropdown } }));

      const toggle = actionToolbar.querySelector(
        ".rss-dashboard-tags-toggle",
      ) as HTMLElement;
      toggle.click();

      expect(showTagsDropdown).toHaveBeenCalledWith(toggle, article);
    });
  });

  describe("createSaveButton", () => {
    const clickSave = (): HTMLElement => {
      const button = actionToolbar.querySelector<HTMLElement>(
        ".rss-dashboard-save-toggle",
      );
      if (!button) throw new Error("Save button was not rendered");
      button.click();
      return button;
    };
    const menuItem = (title: string) => {
      const item = Menu.lastItems.find((entry) => entry.title === title);
      if (!item) throw new Error(`Menu item missing: ${title}`);
      return item;
    };

    it("offers Default save and Custom save instead of saving on click", () => {
      const onArticleSave = vi.fn();
      createSaveButton(
        baseArgs({
          callbacks: { onArticleSave, onArticleCustomSave: vi.fn() },
        }),
      );

      const button = clickSave();

      expect(Menu.lastItems.map((entry) => entry.title)).toEqual([
        "Save with default settings",
        "Save to custom folder...",
      ]);
      expect(onArticleSave).not.toHaveBeenCalled();
      expect(button.classList.contains("saving")).toBe(false);
      expect(button.classList.contains("saved")).toBe(false);
    });

    it("does not show the saved state when the save wrote nothing", async () => {
      const onArticleSave = vi.fn().mockResolvedValue(undefined);
      createSaveButton(
        baseArgs({
          callbacks: { onArticleSave, onArticleCustomSave: vi.fn() },
        }),
      );
      const button = clickSave();

      menuItem("Save with default settings").trigger();

      await vi.waitFor(() => expect(onArticleSave).toHaveBeenCalled());
      await vi.waitFor(() =>
        expect(button.classList.contains("saving")).toBe(false),
      );
      expect(button.classList.contains("saved")).toBe(false);
    });

    it("saves with default settings and shows the saved state", async () => {
      const onArticleSave = vi.fn().mockImplementation(() => {
        article.saved = true;
        return Promise.resolve();
      });
      createSaveButton(
        baseArgs({
          callbacks: { onArticleSave, onArticleCustomSave: vi.fn() },
        }),
      );
      const button = clickSave();

      menuItem("Save with default settings").trigger();

      expect(onArticleSave).toHaveBeenCalledWith(article);
      await vi.waitFor(() =>
        expect(button.classList.contains("saved")).toBe(true),
      );
      expect(button.classList.contains("saving")).toBe(false);
    });

    it("hands Custom save to the dialog without a saving or saved state", () => {
      const onArticleSave = vi.fn();
      const onArticleCustomSave = vi.fn();
      createSaveButton(
        baseArgs({ callbacks: { onArticleSave, onArticleCustomSave } }),
      );
      const button = clickSave();

      menuItem("Save to custom folder...").trigger();

      expect(onArticleCustomSave).toHaveBeenCalledWith(
        article,
        {
          onSavingChange: expect.any(Function),
        },
        "save",
      );
      expect(onArticleSave).not.toHaveBeenCalled();
      expect(button.classList.contains("saving")).toBe(false);
      expect(button.classList.contains("saved")).toBe(false);
      expect(article.saved).toBeUndefined();
    });

    it("lets the dialog drive the saving state", () => {
      let hooks: { onSavingChange: (saving: boolean) => void } | undefined;
      createSaveButton(
        baseArgs({
          callbacks: {
            onArticleSave: vi.fn(),
            onArticleCustomSave: (_article, received) => {
              hooks = received;
            },
          },
        }),
      );
      const button = clickSave();
      menuItem("Save to custom folder...").trigger();

      hooks?.onSavingChange(true);
      expect(button.classList.contains("saving")).toBe(true);
      hooks?.onSavingChange(false);
      expect(button.classList.contains("saving")).toBe(false);
    });

    it("opens the saved article instead of offering a menu", () => {
      const onOpenSavedArticle = vi.fn();
      article.saved = true;
      Menu.lastItems = [];
      createSaveButton(
        baseArgs({
          callbacks: {
            onArticleSave: vi.fn(),
            onArticleCustomSave: vi.fn(),
            onOpenSavedArticle,
          },
        }),
      );
      clickSave();

      expect(onOpenSavedArticle).toHaveBeenCalledWith(article);
      expect(Menu.lastItems).toHaveLength(0);
    });

    it("still saves directly when no Custom save handler is wired", async () => {
      const onArticleSave = vi.fn().mockResolvedValue(undefined);
      createSaveButton(baseArgs({ callbacks: { onArticleSave } }));
      clickSave();

      await vi.waitFor(() =>
        expect(onArticleSave).toHaveBeenCalledWith(article),
      );
    });
  });

  describe("native buttons (#1478)", () => {
    const controls = (): Record<string, HTMLElement> => {
      createActionButtons(baseArgs());
      const find = (cls: string) =>
        actionToolbar.querySelector<HTMLElement>(`.${cls}`) as HTMLElement;
      return {
        read: find("rss-dashboard-read-toggle"),
        save: find("rss-dashboard-save-toggle"),
        star: find("rss-dashboard-star-toggle"),
        tags: find("rss-dashboard-tags-toggle"),
      };
    };

    it("renders each control as a native button with no role or tabindex", () => {
      for (const control of Object.values(controls())) {
        expect(control.tagName).toBe("BUTTON");
        expect(control.getAttribute("type")).toBe("button");
        expect(control.hasAttribute("role")).toBe(false);
        expect(control.hasAttribute("tabindex")).toBe(false);
      }
    });

    it("keeps each control's accessible name", () => {
      const { read, save, star, tags } = controls();
      expect(read.getAttribute("aria-label")).toContain("Mark as read");
      expect(save.getAttribute("aria-label")).toBeTruthy();
      expect(star.getAttribute("aria-label")).toContain("Add to starred items");
      expect(tags.getAttribute("aria-label")).toContain("Manage tags");
    });

    it("keeps the tags control's popup state", () => {
      const { tags } = controls();
      expect(tags.getAttribute("aria-haspopup")).toBe("true");
      expect(tags.getAttribute("aria-expanded")).toBe("false");
    });

    it("toggles read from a click and keeps the state classes", () => {
      const onArticleUpdate = vi.fn();
      createReadToggle(baseArgs({ callbacks: { onArticleUpdate } }));
      const toggle = actionToolbar.querySelector<HTMLElement>(
        ".rss-dashboard-read-toggle",
      ) as HTMLElement;
      toggle.click();

      expect(onArticleUpdate).toHaveBeenCalledWith(
        article,
        { read: true },
        false,
      );
      expect(toggle.classList.contains("read")).toBe(true);
      expect(toggle.classList.contains("unread")).toBe(false);
    });

    it("toggles star from a click and keeps the state classes", () => {
      const onArticleUpdate = vi.fn();
      createStarToggle(baseArgs({ callbacks: { onArticleUpdate } }));
      const toggle = actionToolbar.querySelector<HTMLElement>(
        ".rss-dashboard-star-toggle",
      ) as HTMLElement;
      toggle.click();

      expect(onArticleUpdate).toHaveBeenCalledWith(
        article,
        { starred: true },
        false,
      );
      expect(toggle.classList.contains("starred")).toBe(true);
      expect(toggle.classList.contains("unstarred")).toBe(false);
    });

    it("stops a click from reaching the card", () => {
      const onCardClick = vi.fn();
      actionToolbar.addEventListener("click", onCardClick);
      for (const control of Object.values(controls())) {
        control.click();
      }
      // Read, star and tags stop propagation; save stops it before it opens a menu.
      expect(onCardClick).not.toHaveBeenCalled();
    });
  });

  describe("createActionButtons", () => {
    it("includes read, save, and star toggles in full mode", () => {
      createActionButtons(baseArgs());

      expect(
        actionToolbar.querySelector(".rss-dashboard-read-toggle"),
      ).toBeTruthy();
      expect(
        actionToolbar.querySelector(".rss-dashboard-save-toggle"),
      ).toBeTruthy();
      expect(
        actionToolbar.querySelector(".rss-dashboard-star-toggle"),
      ).toBeTruthy();
    });

    it("includes tags toggle in full mode", () => {
      createActionButtons(baseArgs());

      expect(
        actionToolbar.querySelector(".rss-dashboard-tags-toggle"),
      ).toBeTruthy();
    });

    it("includes only read toggle in minimal-read mode", () => {
      createActionButtons(baseArgs({ mode: "minimal-read" }));

      expect(
        actionToolbar.querySelector(".rss-dashboard-read-toggle"),
      ).toBeTruthy();
      expect(
        actionToolbar.querySelector(".rss-dashboard-save-toggle"),
      ).toBeFalsy();
      expect(
        actionToolbar.querySelector(".rss-dashboard-star-toggle"),
      ).toBeFalsy();
      expect(
        actionToolbar.querySelector(".rss-dashboard-tags-toggle"),
      ).toBeFalsy();
    });
  });
});
