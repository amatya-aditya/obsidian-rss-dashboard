import {
  type Mock,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { App, Menu, TFile } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { createActionButtons } from "../../../src/components/article-list/utils/article-actions";
import { RssDashboardView } from "../../../src/views/dashboard-view";

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
  setCssProps: (element: HTMLElement, props: Record<string, string>) => {
    for (const [property, value] of Object.entries(props)) {
      element.style.setProperty(property, value);
    }
  },
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    constructor(..._args: unknown[]) {}
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
  },
}));

vi.mock("../../../src/modals/feed-manager-modal", () => ({
  FeedManagerModal: class FeedManagerModalMock {
    constructor(..._args: unknown[]) {}
    open(): void {}
  },
}));

vi.mock("../../../src/modals/mobile-navigation-modal", () => ({
  MobileNavigationModal: class MobileNavigationModalMock {
    constructor(..._args: unknown[]) {}
    open(): void {}
    close(): void {}
  },
}));

vi.mock("../../../src/views/reader-view", () => ({
  ReaderView: class ReaderViewMock {},
  RSS_READER_VIEW_TYPE: "rss-reader-view",
}));

vi.mock("../../../src/components/folder-suggest", () => ({
  VaultFolderSuggest: class VaultFolderSuggestMock {
    constructor() {}
  },
}));

const ORIGINAL_PATH = "Original/Episode.md";
const COPY_PATH = "Copies/Episode.md";

/** The dashboard callbacks article cards are rendered with (ArticleList's). */
interface ArticleListCallbacks {
  onArticleCustomSave?: (
    article: FeedItem,
    hooks: { onSavingChange(saving: boolean): void },
    intent: "save" | "copy",
  ) => Promise<void> | void;
  onArticleSave?: (article: FeedItem) => Promise<void> | void;
  onOpenSavedArticle?: (article: FeedItem) => Promise<void> | void;
}

interface DashboardViewInternals {
  buildArticleListCallbacks(): ArticleListCallbacks;
}

function savedPodcast(): FeedItem {
  return {
    title: "Episode",
    link: "https://example.com/episode",
    description: "<p>Episode notes</p>",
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
    saved: true,
    savedFilePath: ORIGINAL_PATH,
  };
}

function makeSettings(article: FeedItem): RssDashboardSettings {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.articleSaving.saveVersion = "rss";
  // The copy dialog's folder comes from the settings' default folder.
  settings.articleSaving.defaultFolder = "Copies";
  settings.articleSaving.savedTemplates = [];
  settings.feeds = [
    {
      title: "Show",
      url: article.feedUrl,
      folder: "",
      items: [article],
      lastUpdated: 0,
    },
  ];
  return settings;
}

/**
 * Builds the toolbar a dashboard card renders, wired to the dashboard's own
 * callbacks, so the menu, the dialog and the saver are the real ones. Only the
 * card/list chrome around the toolbar is skipped.
 */
function renderCardToolbar(
  article: FeedItem,
  callbacks: ArticleListCallbacks,
  settings: RssDashboardSettings,
): HTMLButtonElement {
  const toolbar = document.body.createDiv();
  createActionButtons({
    article,
    actionToolbar: toolbar,
    mode: "full",
    settings: {
      articleSaving: settings.articleSaving,
      display: settings.display,
    },
    callbacks: {
      onArticleCustomSave: callbacks.onArticleCustomSave,
      onArticleSave: callbacks.onArticleSave,
      onOpenSavedArticle: callbacks.onOpenSavedArticle,
    },
    deps: { showTagsDropdown: () => {} },
  });
  const saveButton = toolbar.querySelector<HTMLButtonElement>(
    ".rss-dashboard-save-toggle",
  );
  if (!saveButton) throw new Error("The card has no save button");
  return saveButton;
}

function dialog(): HTMLElement {
  const element = activeDocument.querySelector<HTMLElement>(
    ".rss-dashboard-custom-save-modal",
  );
  if (!element) throw new Error("The custom save dialog did not open");
  return element;
}

describe("Save a copy from the dashboard card menu (#1948)", () => {
  const plugin: {
    settings: RssDashboardSettings;
    saveSettings: Mock<() => Promise<void>>;
    updateArticle: Mock<() => Promise<void>>;
  } = {
    settings: structuredClone(DEFAULT_SETTINGS),
    saveSettings: vi.fn(async () => {}),
    updateArticle: vi.fn(async () => {}),
  };

  let app: App;
  let article: FeedItem;
  let original: TFile;

  beforeEach(async () => {
    installObsidianDomPolyfills();
    document.body.replaceChildren();
    Menu.lastItems = [];
    plugin.settings = makeSettings(savedPodcast());
    plugin.saveSettings = vi.fn(async () => {});
    plugin.updateArticle = vi.fn(async () => {});
    app = new App();
    await app.vault.createFolder("Original");
    original = await app.vault.create(ORIGINAL_PATH, "my notes");
    const feed = plugin.settings.feeds[0];
    if (!feed) throw new Error("The fixture settings carry no feed");
    article = feed.items[0];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
    Menu.lastItems = [];
  });

  it("creates a second note and leaves the associated note untouched", async () => {
    const leaf = { app } as unknown as import("obsidian").WorkspaceLeaf;
    const view = new RssDashboardView(
      leaf,
      plugin as never,
    ) as unknown as DashboardViewInternals;
    const callbacks = view.buildArticleListCallbacks();
    const saveButton = renderCardToolbar(article, callbacks, plugin.settings);

    saveButton.click();
    const copyEntry = Menu.lastItems.find(
      (item) => item.title === "Save a copy with a custom template…",
    );
    if (!copyEntry) {
      throw new Error(
        `The saved episode's menu offers no copy entry: ${Menu.lastItems
          .map((item) => item.title)
          .join(", ")}`,
      );
    }

    await (copyEntry.trigger() as Promise<unknown> | undefined);

    const saveDialog = dialog();
    expect(
      saveDialog.querySelector(".rss-dashboard-custom-save-confirm-button")
        ?.textContent,
    ).toContain("Save copy");
    expect(
      saveDialog.querySelector(".rss-dashboard-custom-save-template-button"),
    ).toBeNull();
    expect(
      saveDialog.querySelector("#rss-dashboard-filename-preview")?.textContent,
    ).toContain(COPY_PATH);

    saveDialog
      .querySelector<HTMLButtonElement>(
        ".rss-dashboard-custom-save-confirm-button",
      )
      ?.click();

    await vi.waitFor(() => {
      expect(
        activeDocument.querySelector(".rss-dashboard-custom-save-modal"),
      ).toBeNull();
    });

    // The copy exists, and the note the article is associated with kept the
    // text the user wrote in it.
    const copy = app.vault.getAbstractFileByPath(COPY_PATH);
    if (!(copy instanceof TFile)) throw new Error("Expected the new copy");
    expect(await app.vault.read(copy)).toContain("Episode");
    expect(await app.vault.read(original)).toBe("my notes");

    // The association still names the original note, and nothing persisted it
    // again: a copy is not a save of this article.
    expect(article.saved).toBe(true);
    expect(article.savedFilePath).toBe(ORIGINAL_PATH);
    expect(plugin.updateArticle).not.toHaveBeenCalled();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });
});
