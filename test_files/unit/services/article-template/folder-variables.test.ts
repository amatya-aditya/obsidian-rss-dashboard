import { describe, expect, it } from "vitest";
import { App } from "obsidian";
import type {
  ArticleSavingSettings,
  Feed,
  FeedItem,
} from "../../../../src/types/types";
import { ArticleSaver } from "../../../../src/services/article-saver";
import { createWebViewerIntegrationHarness } from "../web-viewer-integration-harness";

const FEED_URL = "https://example.com/rss.xml";
const ALL_THREE = "{{folder}}|{{folderPath}}|{{feedUrl}}";

const ITEM: FeedItem = {
  title: "Article",
  link: "https://example.com/a",
  description: "<p>Text</p>",
  pubDate: "2024-01-01T00:00:00.000Z",
  guid: "g-1",
  read: false,
  starred: false,
  tags: [],
  feedTitle: "Feed",
  feedUrl: FEED_URL,
  coverImage: "",
};

const SETTINGS: ArticleSavingSettings = {
  addSavedTag: false,
  defaultFolder: "",
  defaultTemplate: "",
  includeFrontmatter: false,
  frontmatterTemplate: "",
  saveVersion: "rss",
  fetchTimeout: 30_000,
  savedTemplates: [],
};

function feedIn(folder: string, url = FEED_URL): Feed {
  return { title: "Feed", url, folder, items: [], lastUpdated: 0 };
}

async function save(
  feeds: Feed[],
  template: string,
  overrides: Partial<ArticleSavingSettings> = {},
  filenamePattern?: string,
): Promise<{ path: string; note: string }> {
  const app = App.createMock();
  const settings = { ...SETTINGS, ...overrides };
  const saver = new ArticleSaver(
    app,
    settings,
    undefined,
    undefined,
    () => feeds,
  );
  const file = await saver.saveArticle(
    { ...ITEM },
    undefined,
    template,
    undefined,
    filenamePattern
      ? { id: "t", name: "T", template, filenamePattern }
      : undefined,
  );
  if (!file) throw new Error("expected the note to be saved");
  return { path: file.path, note: await app.vault.read(file) };
}

describe("folder and feed URL template variables (#2425)", () => {
  it("fills the folder name, the folder path and the feed URL from the article's own feed", async () => {
    const { note } = await save(
      [
        feedIn("News", "https://other.example/rss.xml"),
        feedIn("Technology/Programming"),
      ],
      ALL_THREE,
    );

    expect(note).toBe(`Programming|Technology/Programming|${FEED_URL}`);
  });

  it("gives the same name and path for a top-level folder", async () => {
    const { note } = await save([feedIn("News")], ALL_THREE);

    expect(note).toBe(`News|News|${FEED_URL}`);
  });

  it.each([
    ["the feed is in no folder", [feedIn("")]],
    ["the feed is no longer in the sidebar", []],
  ])("leaves the folder variables empty when %s", async (_case, feeds) => {
    const { note } = await save(feeds, ALL_THREE);

    expect(note).toBe(`||${FEED_URL}`);
  });

  it("fills the Uncategorized folder like any other, as the sidebar shows it", async () => {
    const { note } = await save([feedIn("Uncategorized")], ALL_THREE);

    expect(note).toBe(`Uncategorized|Uncategorized|${FEED_URL}`);
  });

  it("shows the folder in the filename preview of the save window", () => {
    const saver = new ArticleSaver(
      App.createMock(),
      SETTINGS,
      undefined,
      undefined,
      () => [feedIn("Technology/Programming")],
    );

    expect(
      saver.getFilenamePreview({ ...ITEM }, "", "{{folder}} - {{title}}"),
    ).toContain("Programming - Article");
  });

  it("escapes a quote in a folder name inside quoted note properties", async () => {
    const template =
      '---\nfolder: "{{folder}}"\npath: "{{folderPath}}"\n---\nText';
    const { note } = await save([feedIn('Tech/The "best"')], template);

    expect(note).toBe(
      '---\nfolder: "The \\"best\\""\npath: "Tech/The \\"best\\""\n---\nText',
    );
  });

  it("fills them in the properties the plugin adds", async () => {
    const { note } = await save([feedIn('Tech/The "best"')], "Text", {
      includeFrontmatter: true,
      frontmatterTemplate:
        '---\nfolder: "{{folder}}"\npath: "{{folderPath}}"\nfeed: "{{feedUrl}}"\n---',
    });

    expect(note).toContain(
      `folder: "The \\"best\\""\npath: "Tech/The \\"best\\""\nfeed: "${FEED_URL}"\n`,
    );
  });

  it("fills them in a filename pattern, where a path loses its slashes", async () => {
    const { path } = await save(
      [feedIn("Technology/Programming")],
      "Text",
      {},
      "{{folder}} - {{folderPath}} - {{title}}",
    );

    expect(path).toBe("Programming - TechnologyProgramming - Article.md");
  });

  it("leaves all three empty for a page saved from the web viewer", async () => {
    const h = createWebViewerIntegrationHarness({
      settings: {
        frontmatterTemplate:
          '---\nfolder: "{{folder}}"\npath: "{{folderPath}}"\nfeed: "{{feedUrl}}"\n---',
      },
    });
    try {
      const file = await h.integration.saveArticle(
        { ...ITEM, feedUrl: "" },
        "",
        `[${ALL_THREE}]`,
        true,
      );
      if (!file) throw new Error("expected the note to be saved");
      expect(await h.app.vault.read(file)).toBe(
        '---\nfolder: ""\npath: ""\nfeed: ""\n---\n[||]',
      );
    } finally {
      h.cleanup();
    }
  });
});
