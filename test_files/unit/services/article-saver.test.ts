import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { Buffer } from "node:buffer";
import { App, TFile } from "obsidian";
import type {
  ArticleSavingSettings,
  FeedItem,
  SavedTemplate,
  SaveVersion,
} from "../../../src/types/types";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import {
  ArticleSaver,
  buildArticleFilename,
  sanitizeFilename,
} from "../../../src/services/article-saver";
import * as fetchHelpers from "../../../src/utils/fetch-helpers";
import { extractGitHubIssueContent } from "../../../src/utils/github-issue-page";
import { RESTRICTED_ARTICLE_REASON } from "../../../src/utils/full-article-fetch";
import { fetchedSaveReport } from "../../../src/utils/save-version";

function createSettings(
  overrides: Partial<ArticleSavingSettings> = {},
): ArticleSavingSettings {
  return {
    addSavedTag: false,
    defaultFolder: "",
    defaultTemplate: "",
    includeFrontmatter: false,
    frontmatterTemplate: "",
    saveVersion: "rss",
    fetchTimeout: 30_000,
    savedTemplates: [],
    ...overrides,
  };
}

function createItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Test Article",
    link: "https://example.com/article",
    description: "<p>Desc</p>",
    pubDate: "2024-01-01T00:00:00.000Z",
    guid: "guid-1",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Test Feed",
    feedUrl: "https://example.com/rss.xml",
    coverImage: "",
    ...overrides,
  };
}

function formatLongDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

beforeEach(() => {
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("sanitizeFilename", () => {
  it("removes invalid characters and caps long titles at 245 characters", () => {
    const title = `  ${"a".repeat(243)} /  zzz`;

    expect(sanitizeFilename(title)).toBe(`${"a".repeat(243)} z`);
  });

  it.each([244, 245, 246, 300])(
    "keeps a %i-character title within the 245-character cap",
    (length) => {
      const stem = sanitizeFilename("a".repeat(length));

      expect(stem).toBe("a".repeat(Math.min(length, 245)));
    },
  );

  it("falls back to a safe filename when sanitization removes everything", () => {
    expect(sanitizeFilename(' / \\\\ : * ? " < > | ')).toBe("Untitled Article");
    expect(sanitizeFilename("   ")).toBe("Untitled Article");
  });

  it("falls back for Windows reserved device names", () => {
    expect(sanitizeFilename("NUL")).toBe("Untitled Article");
    expect(sanitizeFilename("com1")).toBe("Untitled Article");
    expect(sanitizeFilename("LPT³")).toBe("Untitled Article");
  });

  it.each([100, 300])(
    "limits a %i-character CJK title to 255 UTF-8 bytes including .md",
    (length) => {
      const title = "漢".repeat(length);
      const stem = sanitizeFilename(title);

      expect(stem).toBe("漢".repeat(84));
      expect(Buffer.byteLength(`${stem}.md`, "utf8")).toBeLessThanOrEqual(255);
      expect(
        buildArticleFilename(createItem({ title }), undefined, false),
      ).toBe(stem);
    },
  );

  it("does not split an emoji when shortening a title to the byte limit", () => {
    const stem = sanitizeFilename(`a${"😀".repeat(200)}`);

    expect(stem).toBe(`a${"😀".repeat(62)}`);
    expect(Buffer.byteLength(`${stem}.md`, "utf8")).toBeLessThanOrEqual(255);
  });

  it("removes clipper filename characters and trailing dots or spaces", () => {
    expect(sanitizeFilename("Title...")).toBe("Title");
    expect(sanitizeFilename("Title. .")).toBe("Title");
    expect(sanitizeFilename("A #1 [draft] ^x")).toBe("A 1 draft x");
    expect(sanitizeFilename("#^[] . ")).toBe("Untitled Article");
  });
});

describe("ArticleSaver.saveArticle", () => {
  it("writes nothing when the vault is read-only", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings(),
      undefined,
      undefined,
      undefined,
      () => true,
    );

    const file = await saver.saveArticle(createItem({ title: "Read-only" }));

    expect(file).toBeNull();
    expect(app.vault.getAbstractFileByPath("Read-only.md")).toBeNull();
  });

  it("saves a long CJK title with a filename under the UTF-8 byte limit", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const filename = `${"漢".repeat(84)}.md`;

    await saver.saveArticle(createItem({ title: "漢".repeat(100) }));

    expect(app.vault.getAbstractFileByPath(filename)).toBeInstanceOf(TFile);
    expect(Buffer.byteLength(filename, "utf8")).toBeLessThanOrEqual(255);
  });

  it("keeps a collision suffix inside the UTF-8 filename byte limit", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    await app.vault.create(`${"漢".repeat(84)}.md`, "existing");

    await saver.saveArticle(createItem({ title: "漢".repeat(100) }));

    const filename = `${"漢".repeat(83)} 2.md`;
    expect(app.vault.getAbstractFileByPath(filename)).toBeInstanceOf(TFile);
    expect(Buffer.byteLength(filename, "utf8")).toBeLessThanOrEqual(255);
  });

  it("keeps the 245-character cap when two saves use the same long title", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const title = "a".repeat(300);

    await saver.saveArticle(createItem({ title, guid: "long-title-one" }));
    await saver.saveArticle(createItem({ title, guid: "long-title-two" }));

    expect(
      app.vault.getAbstractFileByPath(`${"a".repeat(245)}.md`),
    ).toBeInstanceOf(TFile);
    expect(
      app.vault.getAbstractFileByPath(`${"a".repeat(243)} 2.md`),
    ).toBeInstanceOf(TFile);
  });

  it("caps a long title rendered by a filename pattern", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const title = "a".repeat(300);

    await saver.saveArticle(
      createItem({ title }),
      undefined,
      undefined,
      undefined,
      {
        id: "title-pattern",
        name: "Title pattern",
        template: "{{title}}",
        filenamePattern: "{{title}}",
      },
    );

    expect(
      app.vault.getAbstractFileByPath(`${"a".repeat(245)}.md`),
    ).toBeInstanceOf(TFile);
  });

  it("previews the first available filename that a save will use", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const item = createItem({ title: "Preview title", feedTitle: "Research" });
    await app.vault.create("Research - Preview title.md", "existing");

    expect(saver.getFilenamePreview(item, "", "{{source}} - {{title}}")).toBe(
      "Research - Preview title 2.md",
    );
  });

  it("preserves dollar replacement sequences in frontmatter and body metadata", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
title: "{{title}}"
author: "{{author}}"
feedTitle: "{{feedTitle}}"
---`,
      defaultTemplate: "{{title}} | {{author}} | {{source}} | {{content}}",
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      title: "Price $$100, and $& too",
      author: "Ann $' Lee",
      feedTitle: "Research $` Quarterly",
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain('title: "Price $$100, and $& too"');
    expect(written).toContain('author: "Ann $\' Lee"');
    expect(written).toContain('feedTitle: "Research $` Quarterly"');
    expect(written).toContain(
      "Price $$100, and $& too | Ann $' Lee | Research $` Quarterly | BODY",
    );
  });

  it("fills the summary in frontmatter when the note template has no frontmatter", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate: "# {{title}}\n\n{{content}}",
      frontmatterTemplate: `---
summary: "{{summary}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      summary: 'A "quoted" summary\nwith another line.',
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain(
      'summary: "A \\"quoted\\" summary\\nwith another line."',
    );
    expect(written).not.toContain("{{summary}}");
  });

  it("saves content only when the cleared minimal template is the whole note (#1246)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      // The value the Article Saving tab's Clear button writes into the box.
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(createItem(), undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toBe("BODY");
    expect(written).not.toContain("---");
  });

  it("still prepends frontmatter for a body template that is not the minimal one (#1246)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate: "{{title}}\n\n{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(createItem(), undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written.startsWith("---\n")).toBe(true);
    expect(written).toContain('title: "Test Article"');
  });

  it("fills {{description}}, {{excerpt}} and the cleaned {{author}} in the note and frontmatter (#247)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate:
        "D={{description}} | E={{excerpt}} | A={{author}} | S={{summary}} | {{content}}",
      frontmatterTemplate: `---
description: "{{description}}"
excerpt: "{{excerpt}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      summary: "Kept summary",
      author: "Jane Doe in Paris",
      authors: ["Jane Doe"],
      publisherDescription: 'The "publisher" description of the harbor story',
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain(
      'description: "The \\"publisher\\" description of the harbor story"',
    );
    expect(written).toContain('excerpt: ""');
    expect(written).toContain(
      'D=The "publisher" description of the harbor story | E= | A=Jane Doe | S=Kept summary | BODY',
    );
  });

  it("fills {{language}} in the note and frontmatter, and omits the lines when it is unknown (#246)", async () => {
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate: "# {{title}}\n\nLanguage: {{language}}\n\n{{content}}",
      frontmatterTemplate: `---
title: "{{title}}"
lang: "{{language}}"
---`,
    });

    const knownApp = App.createMock();
    const knownSpy = vi.spyOn(knownApp.vault, "create");
    await new ArticleSaver(knownApp, settings).saveArticle(
      createItem({ language: "de-DE", languageSource: "feed" }),
      undefined,
      undefined,
      "BODY",
    );
    const known = knownSpy.mock.calls[0][1];
    expect(known).toContain('lang: "de-DE"');
    expect(known).toContain("Language: de-DE");

    const unknownApp = App.createMock();
    const unknownSpy = vi.spyOn(unknownApp.vault, "create");
    await new ArticleSaver(unknownApp, settings).saveArticle(
      createItem(),
      undefined,
      undefined,
      "BODY",
    );
    const unknown = unknownSpy.mock.calls[0][1];
    expect(unknown).not.toContain("lang:");
    expect(unknown).not.toContain("Language:");
    expect(unknown).not.toContain("{{language}}");
    expect(unknown).toContain('title: "Test Article"');
    expect(unknown).toContain("BODY");
  });

  it("fills {{language}} from the feed's declared language for an item that was never fetched (#809)", async () => {
    const settings = createSettings({
      includeFrontmatter: false,
      defaultTemplate: 'language: "{{language}}"\n\n{{content}}',
    });
    const app = App.createMock();
    const spy = vi.spyOn(app.vault, "create");
    const feedUrl = "https://example.com/feed.xml";
    await new ArticleSaver(app, settings, undefined, undefined, () => [
      {
        title: "Feed",
        url: feedUrl,
        folder: "",
        items: [],
        lastUpdated: 0,
        language: "en_us",
      },
    ]).saveArticle(createItem({ feedUrl }), undefined, undefined, "BODY");

    expect(spy.mock.calls[0][1]).toContain('language: "en-US"');
  });

  it("prefers item.content over description when raw content is not provided", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Prefer Content",
      description:
        '<body xmlns="http://www.w3.org/1999/xhtml">Short summary.</body>',
      content:
        "<p>Organizations are accumulating a type of debt that no one has been hired to pay down.</p><p>Second paragraph with more context.</p>",
    });

    const file = await saver.saveArticle(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(
      "Organizations are accumulating a type of debt that no one has been hired to pay down.",
    );
    expect(written).toContain("Second paragraph with more context.");
    expect(written).not.toContain(
      '<body xmlns="http://www.w3.org/1999/xhtml">',
    );
  });

  it("writes to a normalized folder path and applies template/frontmatter substitutions", async () => {
    const app = App.createMock();
    const settings = createSettings({
      addSavedTag: true,
      includeFrontmatter: true,
      defaultFolder: "/My Articles/",
      defaultTemplate:
        "# {{title}}\niso={{isoDateTime}}\ntags={{tags}}\n\n{{content}}\n\n[Source]({{link}})",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Hello / World: An Article",
      tags: [{ name: "tech", color: "#000" }],
    });

    const createFolderSpy = vi.spyOn(app.vault, "createFolder");
    const createSpy = vi.spyOn(app.vault, "create");

    const file = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(file).toBeInstanceOf(TFile);
    expect(createFolderSpy).toHaveBeenCalledWith("My Articles");

    const expectedPath = "My Articles/Hello World An Article.md";
    expect(createSpy).toHaveBeenCalled();
    expect(createSpy.mock.calls[0][0]).toBe(expectedPath);

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain('title: "Hello / World: An Article"');
    expect(written).toContain('source: "Test Feed"');
    expect(written).toContain('link: "https://example.com/article"');
    expect(written).toContain('guid: "guid-1"');
    expect(written).toContain("tags: [tech, Saved]");
    expect(written).toContain("iso=2024-01-01T00:00:00.000Z");
    expect(written).toContain("tags=tech, Saved");
    expect(written).toContain("BODY");

    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBe(expectedPath);
    // item.tags is not mutated by saveArticle — tag injection happens via
    // applyAutomaticArticleTags in updateArticleStatus (dashboard-view.ts).
    // The "Saved" tag in the written content (lines 291-293) is injected by
    // buildTemplateValues inside the saver and is correct.
  });

  it("substitutes {{firstSeen}} and {{firstSeenISO}} in body and frontmatter templates", async () => {
    const firstSeenDate = new Date(Date.parse("2024-05-01T01:00:00Z"));
    const expectedLongDate = formatLongDate(firstSeenDate);
    const expectedIsoDate = [
      firstSeenDate.getFullYear(),
      String(firstSeenDate.getMonth() + 1).padStart(2, "0"),
      String(firstSeenDate.getDate()).padStart(2, "0"),
    ].join("-");

    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate:
        "First seen: {{firstSeen}} ({{firstSeenISO}})\n\n{{content}}",
      frontmatterTemplate: `---
title: "{{title}}"
firstSeen: "{{firstSeen}}"
firstSeenISO: "{{firstSeenISO}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      firstSeenMs: firstSeenDate.getTime(),
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain(
      `First seen: ${expectedLongDate} (${expectedIsoDate})`,
    );
    expect(written).toContain(`firstSeen: "${expectedLongDate}"`);
    expect(written).toContain(`firstSeenISO: "${expectedIsoDate}"`);
  });

  it("uses the publish date for both first-seen variables when firstSeenMs is unavailable", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{firstSeen}} | {{firstSeenISO}}",
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      pubDate: "2024-04-21T12:00:00Z",
      firstSeenMs: undefined,
    });
    const createSpy = vi.spyOn(app.vault, "create");

    await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(createSpy.mock.calls[0][1]).toContain(
      `${formatLongDate(new Date("2024-04-21T12:00:00Z"))} | 2024-04-21`,
    );
  });

  it("resolves a pubDate that fails Date.parse cleanly instead of silently using the save time (#303)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate: "iso={{isoDateTime}}\n\n{{content}}",
      frontmatterTemplate: `---
date: "{{date}}"
dateShort: "{{dateShort}}"
isoDate: "{{isoDate}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    // CST = UTC-6, so 09:00 CST is 15:00 UTC. Some engines fail to parse the
    // obsolete named zone via Date.parse() and produce NaN; getPubDateMs
    // normalizes it to an explicit offset first.
    const item = createItem({
      pubDate: "Fri, 06 May 1983 09:00:00 CST",
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain(
      `date: "${formatLongDate(new Date("1983-05-06T15:00:00Z"))}"`,
    );
    expect(written).toContain('dateShort: "1983-05-06"');
    expect(written).toContain('isoDate: "1983-05-06T15:00:00.000Z"');
    expect(written).toContain("iso=1983-05-06T15:00:00.000Z");
  });

  it("falls back to firstSeenMs (not the save time) when pubDate is unparseable, a first-seen timestamp exists, and useFirstSeenDateFallback is enabled (#303)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
date: "{{date}}"
isoDate: "{{isoDate}}"
---`,
    });
    const saver = new ArticleSaver(app, settings, undefined, () => true);

    const item = createItem({
      pubDate: "not a real date",
      firstSeenMs: Date.parse("2024-05-01T12:00:00Z"),
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain(
      `date: "${formatLongDate(new Date("2024-05-01T12:00:00Z"))}"`,
    );
    expect(written).toContain('isoDate: "2024-05-01T12:00:00.000Z"');
  });

  it("does not substitute firstSeenMs for the frontmatter date when useFirstSeenDateFallback is disabled (default) (#303)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
isoDate: "{{isoDate}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      pubDate: "not a real date",
      firstSeenMs: Date.parse("2024-05-01T12:00:00Z"),
    });

    const now = Date.parse("2026-09-18T00:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    try {
      const createSpy = vi.spyOn(app.vault, "create");
      await saver.saveArticle(item, undefined, undefined, "BODY");

      const written = createSpy.mock.calls[0][1];
      expect(written).toContain(`isoDate: "${new Date(now).toISOString()}"`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the current time only when there is genuinely no pubDate and no firstSeenMs (#303)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
isoDate: "{{isoDate}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ pubDate: undefined, firstSeenMs: undefined });

    const now = Date.parse("2026-09-18T00:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    try {
      const createSpy = vi.spyOn(app.vault, "create");
      await saver.saveArticle(item, undefined, undefined, "BODY");

      const written = createSpy.mock.calls[0][1];
      expect(written).toContain(`isoDate: "${new Date(now).toISOString()}"`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("escapes quotes, backslashes, and line breaks in frontmatter values", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
title: "{{title}}"
author: "{{author}}"
source: "{{source}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: 'He said "hi"',
      author: "A\\B",
      feedTitle: "Line\nBreak Feed",
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain('title: "He said \\"hi\\""');
    expect(written).toContain('author: "A\\\\B"');
    expect(written).toContain('source: "Line\\nBreak Feed"');
  });

  it("keeps a title containing a line break and a fake key inside the quoted scalar", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      frontmatterTemplate: `---
title: "{{title}}"
---`,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: 'Safe"\ninjected: true\n' });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    // The body template interpolates the raw title, so scope the injection
    // assertion to the frontmatter block, before the closing `---`.
    const frontmatter = written.split("\n---")[0];
    expect(frontmatter).toContain('title: "Safe\\"\\ninjected: true\\n"');
    // Before escaping, the embedded quote and line breaks ended the scalar and
    // left `injected: true` as a real frontmatter key.
    expect(frontmatter).not.toMatch(/^injected: true$/m);
  });

  it("escapes quotes in the default note template's quoted frontmatter but leaves its body raw (#2117)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      includeFrontmatter: true,
      defaultTemplate: DEFAULT_SETTINGS.articleSaving.defaultTemplate,
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      title: 'He said "hi"',
      summary: 'Sum "s"\nline',
      author: 'Ann "A"',
    });

    const createSpy = vi.spyOn(app.vault, "create");
    await saver.saveArticle(item, undefined, undefined, "BODY");

    const written = createSpy.mock.calls[0][1];
    expect(written).toContain('title: "He said \\"hi\\""');
    expect(written).toContain('summary: "Sum \\"s\\"\\nline"');
    expect(written).toContain('author: "Ann \\"A\\""');
    expect(written).toContain('# He said "hi"');
    expect(written).toContain("[Source](https://example.com/article)");
  });

  it("updates an identified saved file at its recorded path", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: "Repeat Title" });
    await saver.saveArticle(item, undefined, undefined, "FIRST");

    const processSpy = vi.spyOn(app.vault, "process");
    const result = await saver.saveArticle(
      item,
      undefined,
      undefined,
      "SECOND",
    );

    expect(result?.path).toBe("Articles/Repeat Title.md");
    expect(processSpy).toHaveBeenCalledTimes(1);
    const [processFile, writeContent] = processSpy.mock.calls[0] ?? [];
    expect(processFile).toBe(result);
    // contentToWrite is computed before the write, so the callback returns it
    // unchanged for the atomic read-modify-write.
    expect(writeContent?.("FIRST")).toBe("SECOND");
    if (!result) throw new Error("expected saved file");
    await expect(app.vault.read(result)).resolves.toBe("SECOND");
  });

  it("creates a new note and never rewrites when there is no saved file", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const processSpy = vi.spyOn(app.vault, "process");
    const createSpy = vi.spyOn(app.vault, "create");

    const result = await saver.saveArticle(
      createItem({ title: "Brand New" }),
      undefined,
      undefined,
      "BODY",
    );

    expect(result?.path).toBe("Brand New.md");
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(processSpy).not.toHaveBeenCalled();
  });

  it("returns null and does not mark the item saved when writing fails", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    vi.spyOn(app.vault, "create").mockRejectedValueOnce(new Error("disk full"));

    const item = createItem({ title: "Will Fail" });
    const result = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(result).toBeNull();
    expect(item.saved).not.toBe(true);
    expect(item.savedFilePath).toBeUndefined();
  });

  it("recreates a saved note at its legacy title path after its recorded path disappears", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: "Race Condition" });
    await saver.saveArticle(item, undefined, undefined, "FIRST");

    const savedFile = app.vault.getAbstractFileByPath(
      "Articles/Race Condition.md",
    );
    if (!(savedFile instanceof TFile)) throw new Error("expected saved file");
    await app.vault.delete(savedFile);

    const result = await saver.saveArticle(
      item,
      undefined,
      undefined,
      "SECOND",
    );

    expect(result).toBeInstanceOf(TFile);
    expect(result?.path).toBe("Articles/Race Condition.md");
  });

  it("saves into an existing folder whose name differs only in case", async () => {
    const app = App.createMock();
    await app.vault.createFolder("RSS Articles");
    const settings = createSettings({
      defaultFolder: "rss articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: "Case Variant" });
    const result = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(result).toBeInstanceOf(TFile);
    expect(result?.path).toBe("RSS Articles/Case Variant.md");
    expect(item.savedFilePath).toBe("RSS Articles/Case Variant.md");
  });

  it("creates a separate folder for a case variant on a case-sensitive file system", async () => {
    const app = App.createMock();
    // Linux file systems treat "rss articles" and "RSS Articles" as different.
    app.vault.caseSensitiveFileSystem = true;
    await app.vault.createFolder("RSS Articles");
    const settings = createSettings({
      defaultFolder: "rss articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: "Case Variant" });
    const result = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(result?.path).toBe("rss articles/Case Variant.md");
  });

  it("creates nested folders one segment at a time", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Parent/Child/Grandchild",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);
    const createFolderSpy = vi.spyOn(app.vault, "createFolder");

    const item = createItem({ title: "Nested Folder Save" });
    const result = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(result).toBeInstanceOf(TFile);
    expect(createFolderSpy).toHaveBeenCalledWith("Parent");
    expect(createFolderSpy).toHaveBeenCalledWith("Parent/Child");
    expect(createFolderSpy).toHaveBeenCalledWith("Parent/Child/Grandchild");
  });

  it("retries create after restoring missing folder path", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const originalCreate = app.vault.create.bind(app.vault);
    const createSpy = vi.spyOn(app.vault, "create");
    createSpy
      .mockRejectedValueOnce(new Error("ENOENT: no such file or directory"))
      .mockImplementationOnce(async (path: string, content: string) => {
        return await originalCreate(path, content);
      });

    const item = createItem({ title: "Retry Missing Folder" });
    const result = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(result).toBeInstanceOf(TFile);
    expect(createSpy).toHaveBeenCalledTimes(2);
  });

  it("uses the full sanitized title in the saved file path", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title:
        'This is a deliberately long article title with / illegal : characters " removed" and extra words',
    });

    const createSpy = vi.spyOn(app.vault, "create");

    await saver.saveArticle(item, undefined, undefined, "BODY");

    const expectedPath =
      "Articles/This is a deliberately long article title with illegal characters removed and extra words.md";
    expect(createSpy).toHaveBeenCalled();
    expect(createSpy.mock.calls[0][0]).toBe(expectedPath);
    expect(item.savedFilePath).toBe(expectedPath);
  });

  it("uses a fallback filename when the title sanitizes to empty", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({ title: ' / \\\\ : * ? " < > | ' });

    const createSpy = vi.spyOn(app.vault, "create");

    await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(createSpy).toHaveBeenCalled();
    expect(createSpy.mock.calls[0][0]).toBe("Articles/Untitled Article.md");
    expect(item.savedFilePath).toBe("Articles/Untitled Article.md");
  });

  it("renders saved-template filename patterns and avoids replacing other notes", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const savedTemplate = {
      id: "pattern",
      name: "Pattern",
      template: "# {{title}}",
      filenamePattern: "{{source}} - {{title}}",
    };
    const first = createItem({ title: "Shared", feedTitle: "Research" });
    const second = createItem({
      title: "Shared",
      feedTitle: "Research",
      guid: "guid-2",
    });

    const firstFile = await saver.saveArticle(
      first,
      undefined,
      undefined,
      undefined,
      savedTemplate,
    );
    const secondFile = await saver.saveArticle(
      second,
      undefined,
      undefined,
      undefined,
      savedTemplate,
    );

    expect(firstFile?.path).toBe("Research - Shared.md");
    expect(secondFile?.path).toBe("Research - Shared 2.md");
    expect(first.savedFilePath).toBe("Research - Shared.md");
  });

  it("preserves an empty body from an explicitly selected saved template", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({ defaultTemplate: "# Standalone fallback" }),
    );

    const file = await saver.saveArticle(
      createItem(),
      undefined,
      undefined,
      undefined,
      { id: "empty", name: "Empty", template: "" },
    );

    if (!(file instanceof TFile)) throw new Error("expected saved file");
    await expect(app.vault.read(file)).resolves.toBe("");
  });

  it("writes a saved template without the plugin frontmatter, even when frontmatter is on", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        frontmatterTemplate: "---\ntitle: {{title}}\n---",
      }),
    );

    const file = await saver.saveArticle(
      createItem(),
      undefined,
      undefined,
      "Body text",
      { id: "beta", name: "Beta", template: "BETA: {{title}}\n\n{{content}}" },
    );

    if (!(file instanceof TFile)) throw new Error("expected saved file");
    await expect(app.vault.read(file)).resolves.toBe(
      "BETA: Test Article\n\nBody text",
    );
  });

  it("still adds the plugin frontmatter when no saved template is used", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        frontmatterTemplate: "---\ntitle: {{title}}\n---",
        defaultTemplate: "# {{title}}",
      }),
    );

    const file = await saver.saveArticle(createItem());

    if (!(file instanceof TFile)) throw new Error("expected saved file");
    const written = await app.vault.read(file);
    expect(written.startsWith("---\ntitle: Test Article\n---\n")).toBe(true);
  });

  it("uses unindented frontmatter when no frontmatter template is configured", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        defaultTemplate: "# {{title}}",
      }),
    );

    const file = await saver.saveArticle(createItem());

    if (!(file instanceof TFile)) throw new Error("expected saved file");
    const written = await app.vault.read(file);
    expect(written).toMatch(/^---\ntitle: "Test Article"\ndate: /);
    expect(written).toContain("\n---\n# Test Article");
    expect(written).not.toMatch(
      /^ +(?:title|date|tags|source|link|author|feedTitle|guid):/m,
    );
  });

  it("uses the normalized article image value in filename patterns", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const normalizedImage =
      "https://substack-post-media.s3.amazonaws.com/public/images/photo.png";
    const item = createItem({
      coverImage:
        "https://substackcdn.com/image/fetch/$s_!test/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fphoto.png",
    });

    const file = await saver.saveArticle(
      item,
      undefined,
      undefined,
      undefined,
      {
        id: "image",
        name: "Image",
        template: "{{image}}",
        filenamePattern: "{{image}}",
      },
    );

    expect(file?.path).toBe(`${sanitizeFilename(normalizedImage)}.md`);
  });

  // #1182: the filename pattern resolves through the same stored-url hero
  // resolution, so a tracking pixel leaves it empty and the title is used.
  it("does not use a stored tracking pixel in filename patterns", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const item = createItem({
      title: "Pixel Filename",
      coverImage: "https://img.example.com/pixel.gif",
    });

    const file = await saver.saveArticle(
      item,
      undefined,
      undefined,
      undefined,
      {
        id: "image",
        name: "Image",
        template: "# {{title}}",
        filenamePattern: "{{image}}",
      },
    );

    expect(file?.path).toBe(`${sanitizeFilename("Pixel Filename")}.md`);
  });

  it("updates an identified saved note at its recorded path after pattern changes", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    await app.vault.createFolder("Archive");
    const item = createItem({
      saved: true,
      savedFilePath: "Archive/Original name.md",
    });
    const savedTemplate = {
      id: "pattern",
      name: "Pattern",
      template: "# {{title}}",
      filenamePattern: "New name",
    };
    const existing = await app.vault.create(
      "Archive/Original name.md",
      "old content",
    );
    const process = vi.spyOn(app.vault, "process");

    const file = await saver.saveArticle(
      item,
      undefined,
      undefined,
      "updated content",
      savedTemplate,
    );

    expect(file).toBe(existing);
    expect(file?.path).toBe("Archive/Original name.md");
    expect(process).toHaveBeenCalledTimes(1);
    const [processFile, writeContent] = process.mock.calls[0] ?? [];
    expect(processFile).toBe(existing);
    expect(writeContent?.("old content")).toBe("# Test Article");
  });

  it("falls back to the article title for unusable patterns and keeps collision suffixes inside the stem limit", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const unusable = await saver.saveArticle(
      createItem({ title: "Title fallback" }),
      undefined,
      undefined,
      undefined,
      {
        id: "empty",
        name: "Empty",
        template: "{{title}}",
        filenamePattern: "{{content}}",
      },
    );
    const longTemplate = {
      id: "long",
      name: "Long",
      template: "{{title}}",
      filenamePattern: "x".repeat(245),
    };
    const longFirst = await saver.saveArticle(
      createItem({ guid: "long-one" }),
      undefined,
      undefined,
      undefined,
      longTemplate,
    );
    const longSecond = await saver.saveArticle(
      createItem({ guid: "long-two" }),
      undefined,
      undefined,
      undefined,
      longTemplate,
    );

    expect(unusable?.path).toBe("Title fallback.md");
    expect(longFirst?.basename.length).toBe(245);
    expect(longSecond?.basename.length).toBe(245);
    expect(longSecond?.basename.endsWith(" 2")).toBe(true);
  });

  it("keeps a saved item's state when the title-derived path is already taken by another note", async () => {
    // #843: a saved note is updated in place at its recorded path. A collision
    // on the title-derived path must not reset the item's saved state.
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem({
      title: "Collision",
      saved: true,
      savedFilePath: "Articles/Known note.md",
    });

    await app.vault.createFolder("Articles");
    const savedNote = await app.vault.create("Articles/Known note.md", "old");
    await app.vault.create("Articles/Collision.md", "another note");

    const process = vi.spyOn(app.vault, "process");
    const create = vi.spyOn(app.vault, "create");

    const file = await saver.saveArticle(item, undefined, undefined, "NEW");

    expect(file?.path).toBe("Articles/Known note.md");
    expect(process).toHaveBeenCalledTimes(1);
    expect(process.mock.calls[0][0]).toBe(savedNote);
    expect(process.mock.calls[0][1]?.("old")).toBe("NEW");
    expect(create).not.toHaveBeenCalled();
    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBe("Articles/Known note.md");
  });

  it("records the collision-suffixed path and keeps the item saved when the target name is taken", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultFolder: "Articles",
      defaultTemplate: "{{content}}",
    });
    const saver = new ArticleSaver(app, settings);
    const item = createItem();

    await app.vault.createFolder("Articles");
    await app.vault.create("Articles/Test Article.md", "existing");

    const file = await saver.saveArticle(item, undefined, undefined, "BODY");

    expect(file?.path).toBe("Articles/Test Article 2.md");
    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBe("Articles/Test Article 2.md");
  });
});

describe("ArticleSaver date variables", () => {
  it("uses the save time for the dates when neither pubDate nor firstSeenMs gives a real date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
    try {
      const app = App.createMock();
      // The first-seen fallback reaches firstSeenMs, which is not a real date.
      const saver = new ArticleSaver(
        app,
        createSettings(),
        undefined,
        () => true,
      );
      const item = createItem({ pubDate: "", firstSeenMs: Number.NaN });

      const file = await saver.saveArticle(
        item,
        undefined,
        "{{date}}|{{firstSeen}}|{{isoDate}}",
        "x",
      );

      if (!(file instanceof TFile)) throw new Error("expected TFile");
      expect(await app.vault.read(file)).toBe(
        `${formatLongDate(new Date("2026-06-15T12:00:00Z"))}|${formatLongDate(new Date("2026-06-15T12:00:00Z"))}|2026-06-15T12:00:00.000Z`,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ArticleSaver.fetchFullArticleContent", () => {
  it("retries sagepub full-text URLs via /doi/abs/ with only the time remaining after an empty full-text fetch", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const app = App.createMock();
      const settings = createSettings();
      const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

      const fetchSpy = vi
        .spyOn(fetchHelpers, "fetchWithProxyFallbackDetailed")
        .mockImplementationOnce(async () => {
          vi.setSystemTime(1000);
          return { content: "", failureType: "network" };
        })
        .mockResolvedValueOnce({
          content: "<p>abstract</p>",
          failureType: "none",
        });

      const url = "https://journals.sagepub.com/doi/full/10.1177/00000000";
      const result = await saver.fetchFullArticleContent(url);

      expect(result).toBe("<p>abstract</p>");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[0]).toEqual([
        url,
        "https://proxy/?url=",
        30_000,
      ]);
      expect(fetchSpy.mock.calls[1]).toEqual([
        "https://journals.sagepub.com/doi/abs/10.1177/00000000",
        "https://proxy/?url=",
        29_999,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ArticleSaver - Math Rendering", () => {
  it("saves WordPress formula images as native LaTeX", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<p>Let <img class="latex" src="https://s0.wp.com/latex.php?latex=%7Ba_1%7D&amp;bg=ffffff" alt="{a_1}" /> be fixed.</p>',
      failureType: "none",
    });

    const item = createItem({ title: "WordPress Math Article" });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Let ${a_1}$ be fixed.");
    expect(written).not.toContain("s0.wp.com/latex.php");
  });

  it("saves a WordPress display formula with Obsidian math delimiters", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<p>The displayed result is:</p><p align="center"><img class="latex" src="https://s0.wp.com/latex.php?latex=%5Cdisplaystyle+b_2&amp;bg=ffffff" alt="\\displaystyle b_2" /></p>',
      failureType: "none",
    });

    const item = createItem({ title: "WordPress Display Math Article" });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(String.raw`$$\displaystyle b_2$$`);
    expect(written).not.toContain("s0.wp.com/latex.php");
  });

  it("does not prepend a stale formula-valued hero to saved Markdown", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const formulaUrl = "https://s0.wp.com/latex.php?latex=%7Bx%7D&bg=ffffff";

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Article body without an image.</p>",
      failureType: "none",
    });

    const item = createItem({
      title: "Stale Formula Hero",
      coverImage: formulaUrl,
      image: formulaUrl,
    });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Article body without an image.");
    expect(written).not.toContain(formulaUrl);
  });

  // #1182: a stored tracking pixel is a bare url, so the pattern check is what
  // rejects it; before the fix it became the saved note's hero.
  it("does not prepend a tracking-pixel hero to saved Markdown", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const pixelUrl = "https://img.example.com/pixel.gif";

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Article body without an image.</p>",
      failureType: "none",
    });

    const item = createItem({
      title: "Stale Pixel Hero",
      coverImage: pixelUrl,
      image: pixelUrl,
    });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Article body without an image.");
    expect(written).not.toContain(pixelUrl);
  });

  it("preserves unescaped mathjax when saving html to markdown if data-math is present", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<p>Inline <span class="math" data-math="$a_1$"><span>[RENDERED]</span></span> and display <span class="math" data-math="$$b_2$$"><span>[RENDERED]</span></span></p>',
      failureType: "none",
    });

    const item = createItem({ title: "Math Article" });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    // Turndown normally escapes _ to \_ but our data-math rule should prevent it
    expect(written).toContain("Inline $a_1$ and display $$b_2$$");
  });

  it("preserves unescaped raw mathjax when saving html to markdown", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Inline $a_1$ and display $$b_2$$</p>",
      failureType: "none",
    });

    const item = createItem({ title: "Raw Math Article" });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Inline $a_1$ and display $$b_2$$");
    expect(written).not.toContain("$a\\_1$");
    expect(written).not.toContain("$b\\_2$");
  });
});

describe("ArticleSaver.saveArticleWithFullContent", () => {
  it("uses the fetched body instead of longer feed content when the setting is enabled", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Fetched article body.</p>",
      failureType: "none",
    });
    const item = createItem({
      content: `<p>${"Long RSS item content. ".repeat(20)}</p>`,
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Fetched article body.");
    expect(written).not.toContain("Long RSS item content.");
  });

  it("marks fallback content at each content placement without changing summary", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{summary}}\n{{content}}\n{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "", failureType: "network" });
    const item = createItem({
      content: "<p>RSS item content.</p>",
      summary: "Unchanged summary value",
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    const marker =
      "> RSS feed content shown because the full article could not be fetched.";
    expect(
      written.match(
        /RSS feed content shown because the full article could not be fetched\./g,
      ),
    ).toHaveLength(2);
    expect(written).toContain(`${marker}\n\nRSS item content.`);
    expect(written).toContain("Unchanged summary value");
  });

  it("marks RSS content when fetched HTML contains no usable Markdown", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "<p></p>", failureType: "none" });
    const item = createItem({ content: "<p>RSS fallback body.</p>" });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(
      "> RSS feed content shown because the full article could not be fetched.\n\nRSS fallback body.",
    );
  });

  it("does not add a fallback marker when fetched and RSS content are both empty", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "  \n <p></p> ", failureType: "none" });
    const item = createItem({ content: "", description: "" });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).not.toContain("RSS feed content shown");
  });

  it("keeps image-only fetched Markdown as usable content", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const imageUrl = "https://example.com/article-image.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<p><img src="${imageUrl}" alt="Article image" /></p>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(`![Article image](${imageUrl})`);
    expect(written).not.toContain("RSS feed content shown");
  });

  it("keeps the link when a fetched anchor wraps only an image", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const target = "https://example.com/story";
    const imageUrl = "https://example.com/photo.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<p><a href="${target}"><img src="${imageUrl}" alt="Photo" /></a></p>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(`[![Photo](${imageUrl})](${target})`);
  });

  it("keeps the link when an RSS fallback anchor wraps only an image", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const target = "https://example.com/story";
    const imageUrl = "https://example.com/photo.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "", failureType: "network" });
    const item = createItem({
      content: `<p><a href="${target}"><img src="${imageUrl}" alt="Photo" /></a></p>`,
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(`[![Photo](${imageUrl})](${target})`);
  });

  it("decodes a Substack image-fetch href on an image-only anchor", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const rawSubstackLink =
      "https://substackcdn.com/image/fetch/$s_!GtED!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    const decodedImageUrl =
      "https://substack-post-media.s3.amazonaws.com/public/images/108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<figure><a href="${rawSubstackLink}"><img src="${decodedImageUrl}" alt="Photo" /></a></figure>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(
      `[![Photo](${decodedImageUrl})](${decodedImageUrl})`,
    );
  });

  it("keeps every image when a label-less anchor wraps more than one", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const target = "https://example.com/story";
    const firstImage = "https://example.com/one.png";
    const secondImage = "https://example.com/two.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<p><a href="${target}"><img src="${firstImage}" alt="One" /><img src="${secondImage}" alt="Two" /></a></p>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(
      `[![One](${firstImage})![Two](${secondImage})](${target})`,
    );
  });

  it("leaves a labelled anchor and a plain anchor unchanged", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<p><a href="https://example.com/read">Read more</a> and <a href="https://example.com/plain"><span>plain</span></a></p>',
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("[Read more](https://example.com/read)");
    expect(written).toContain("[plain](https://example.com/plain)");
  });

  it("keeps the image without a link for a label-less block link", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "fetched",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const target = "https://example.com/story";
    const imageUrl = "https://example.com/photo.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<a href="${target}"><div><img src="${imageUrl}" alt="Photo" /></div></a>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(`![Photo](${imageUrl})`);
    expect(written).not.toContain(`](${target})`);
  });

  it("prepends enclosure image when chosen feed HTML has no inline image", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<body xmlns="http://www.w3.org/1999/xhtml">Organizations are accumulating a type of debt that no one has been hired to pay down.</body>',
      failureType: "none",
    });

    const enclosureUrl =
      "https://substack-post-media.s3.amazonaws.com/public/images/b83cfdcd-1a21-49a0-943f-977022ed4b0a_2160x1131.png";
    const item = createItem({
      title: "Part-time owners, full-time debt",
      link: "https://behzodsirjani.substack.com/p/part-time-owners-full-time-debt",
      content: "",
      description:
        "<p>Organizations are accumulating a type of debt that no one has been hired to pay down.</p>",
      enclosure: {
        url: enclosureUrl,
        length: "0",
        type: "image/jpeg",
      },
      coverImage: "",
      image: "",
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(`![Hero image](${enclosureUrl})`);
    expect(written).toContain(
      "Organizations are accumulating a type of debt that no one has been hired to pay down.",
    );
  });

  it("writes the fetched page's own image as the note's hero (#812)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    const pageImage = "https://page.example.com/hero.jpg";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Body text from the article page.</p>",
      failureType: "none",
      pageImage,
    });

    // The item carries only the feed's cover; the page image arrives with the
    // fetch, the way the card-save path really sees it.
    const item = createItem({
      coverImage: "https://img.example.com/feed-cover.jpg",
      link: "https://example.com/photographer",
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    // The page's own image is the fetched save's hero, not the feed's cover.
    expect(written).toContain(`![Hero image](${pageImage})`);
    expect(written).not.toContain("https://img.example.com/feed-cover.jpg");
    expect(item.pageImage).toBe(pageImage);
  });

  it("keeps the feed's cover as the RSS save's hero, ignoring the page image (#812)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
      saveVersion: "rss",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    const coverImage = "https://img.example.com/feed-cover.jpg";
    const item = createItem({
      coverImage,
      pageImage: "https://page.example.com/hero.jpg",
      content: "<p>Feed body text.</p>",
    });

    const file = await saver.saveArticle(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(`![Hero image](${coverImage})`);
    expect(written).not.toContain("https://page.example.com/hero.jpg");
  });

  it("keeps the feed's own image as the RSS save's hero after a page cover fetch (#1354)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      // {{image}} sits in the frontmatter only, so the body keeps its hero.
      defaultTemplate: "---\nimage: {{image}}\n---\n\n{{content}}",
      includeFrontmatter: false,
      saveVersion: "rss",
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    const pageCover = "https://img.example.com/page-cover.jpg";
    const feedImage = "https://img.example.com/feed-own.jpg";
    const item = createItem({
      coverImage: pageCover,
      coverImageFromPage: true,
      image: feedImage,
      content: "<p>Feed body text.</p>",
    });

    const file = await saver.saveArticle(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    // The note body's hero is the feed's own image...
    expect(written).toContain(`![Hero image](${feedImage})`);
    expect(written).not.toContain(`![Hero image](${pageCover})`);
    // ...while {{image}} still means the displayed cover.
    expect(written).toContain(`image: ${pageCover}`);
  });

  it("stores the fetched page's metadata on the item once, leaving description alone (#247)", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");
    const pageMetadata = {
      metaDescription:
        "The publisher's own summary of the harbor budget story, written for search results",
      ogDescription: "",
      twitterDescription: "",
      htmlLang: "en-GB",
      metaAuthor: "",
      jsonLdAuthors: [],
      microdataAuthors: [],
      relAuthors: [],
      canonicalUrl: "https://example.com/canonical",
      ogImage: "",
      twitterImage: "",
      readabilityExcerpt: "",
    };
    const fetchMock = vi
      .spyOn(fetchHelpers, "fetchWithProxyFallbackDetailed")
      .mockResolvedValue({
        content:
          "<p>A completely different opening paragraph of the fetched article body.</p>",
        failureType: "none",
        pageMetadata,
      });

    const item = createItem({ description: "<p>Feed blurb</p>" });
    await saver.saveArticleWithFullContent(item);

    expect(item.publisherDescription).toBe(pageMetadata.metaDescription);
    expect(item.language).toBe("en-GB");
    expect(item.languageSource).toBe("page");
    expect(item.canonicalUrl).toBe("https://example.com/canonical");
    expect(item.description).toBe("<p>Feed blurb</p>");
    const stamped = item.metadataFetchedAt;
    expect(stamped).toEqual(expect.any(Number));

    fetchMock.mockResolvedValue({
      content:
        "<p>Another unrelated opening paragraph of the article text.</p>",
      failureType: "none",
      pageMetadata: {
        ...pageMetadata,
        metaDescription: "",
        canonicalUrl: "https://example.com/other",
      },
    });
    await saver.saveArticleWithFullContent(item);
    expect(item.canonicalUrl).toBe("https://example.com/canonical");
    expect(item.metadataFetchedAt).toBe(stamped);
  });

  describe("language from the page and the feed (#246)", () => {
    const emptyPage = {
      metaDescription: "",
      ogDescription: "",
      twitterDescription: "",
      htmlLang: "",
      metaAuthor: "",
      jsonLdAuthors: [],
      microdataAuthors: [],
      relAuthors: [],
      canonicalUrl: "",
      ogImage: "",
      twitterImage: "",
      readabilityExcerpt: "",
    };

    function saverFor(feedLanguage: string | undefined) {
      const app = App.createMock();
      const settings = createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
      });
      const feeds = [
        {
          title: "Test Feed",
          url: "https://example.com/rss.xml",
          folder: "",
          items: [],
          lastUpdated: 0,
          language: feedLanguage,
        },
      ];
      return new ArticleSaver(
        app,
        settings,
        "https://proxy/?url=",
        () => false,
        () => feeds,
      );
    }

    function mockFetch(htmlLang: string) {
      vi.spyOn(
        fetchHelpers,
        "fetchWithProxyFallbackDetailed",
      ).mockResolvedValue({
        content:
          "<p>A completely different opening paragraph of the fetched article body.</p>",
        failureType: "none",
        pageMetadata: { ...emptyPage, htmlLang },
      });
    }

    it("stores the page language over the feed's, as a page source", async () => {
      mockFetch("en_gb");
      const item = createItem();
      await saverFor("de-DE").saveArticleWithFullContent(item);
      expect(item.language).toBe("en-GB");
      expect(item.languageSource).toBe("page");
    });

    it("stores the feed language when the page declares none", async () => {
      mockFetch("");
      const item = createItem();
      await saverFor("de-DE").saveArticleWithFullContent(item);
      expect(item.language).toBe("de-DE");
      expect(item.languageSource).toBe("feed");
    });

    it("stores no language when neither the page nor the feed has one", async () => {
      mockFetch("");
      const item = createItem();
      await saverFor(undefined).saveArticleWithFullContent(item);
      expect(item.language).toBeUndefined();
      expect(item.languageSource).toBeUndefined();
    });
  });

  it("uses fetched content instead of Substack feed images after a successful fetch", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<body xmlns="http://www.w3.org/1999/xhtml">Organizations are accumulating a type of debt that no one has been hired to pay down.</body>',
      failureType: "none",
    });

    const rawSubstackLink =
      "https://substackcdn.com/image/fetch/$s_!GtED!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    const decodedImageUrl =
      "https://substack-post-media.s3.amazonaws.com/public/images/108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    const item = createItem({
      title: "Substack Linked Image",
      link: "https://behzodsirjani.substack.com/p/another-post",
      content: `<figure><a href="${rawSubstackLink}"><img src="${decodedImageUrl}" alt="" /></a></figure><p>Body text.</p>`,
      description: "<p>Summary</p>",
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(
      "Organizations are accumulating a type of debt that no one has been hired to pay down.",
    );
    expect(written).not.toContain(decodedImageUrl);
    expect(written).not.toContain("Body text.");
  });

  it("uses fetched content instead of a longer feed description after a successful fetch", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<body xmlns="http://www.w3.org/1999/xhtml">Organizations are accumulating a type of debt that no one has been hired to pay down.</body>',
      failureType: "none",
    });

    const item = createItem({
      title: "Substack Description Fallback",
      link: "https://behzodsirjani.substack.com/p/part-time-owners-full-time-debt",
      content: "",
      description:
        "<p>Organizations are accumulating a type of debt that no one has been hired to pay down.</p><p>At Vercel, I was brought in to handle some of this debt, but not all of it.</p>",
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain(
      "Organizations are accumulating a type of debt that no one has been hired to pay down.",
    );
    expect(written).not.toContain(
      "At Vercel, I was brought in to handle some of this debt, but not all of it.",
    );
    expect(written).not.toContain(
      '<body xmlns="http://www.w3.org/1999/xhtml">',
    );
  });

  it("converts fetched HTML to markdown and saves it", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<article><p>Hello <strong>world</strong>.</p></article>",
      failureType: "none",
    });

    const item = createItem({ title: "Full Content" });
    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Hello");
    expect(written).toContain("world");
  });

  it("falls back to feed content when full content is unavailable", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "",
      failureType: "network",
    });
    const saveSpy = vi.spyOn(saver, "saveArticle");

    const item = createItem({
      title: "Fallback Content",
      content:
        "<div><style>.bh__table { border: 1px solid #C0C0C0; }</style><p>Feed body wins.</p></div>",
    });
    await saver.saveArticleWithFullContent(item);

    expect(saveSpy).toHaveBeenCalledWith(
      item,
      undefined,
      undefined,
      "> RSS feed content shown because the full article could not be fetched.\n\nFeed body wins.",
      undefined,
      {
        writtenVersion: "rss",
        notice: "Fetch failed; saved RSS content instead.",
      },
    );
  });

  it("uses fetched content when it is shorter than RSS item content", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "# {{title}}\n\n{{content}}\n\n[Source]({{link}})",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<body xmlns="http://www.w3.org/1999/xhtml">Q+A with one of the Broadview Six.</body>',
      failureType: "none",
    });

    const item = createItem({
      title: "Beehiiv Full Body",
      content:
        '<div class="beehiiv"><style> .bh__table, .bh__table_header, .bh__table_cell { border: 1px solid #C0C0C0; }</style><div class="beehiiv__body"><p>For the last seven months, Kat Abughazaleh was not allowed to go to Alaska.</p><p>The full interview continues from here with much more context.</p></div></div>',
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Q+A with one of the Broadview Six.");
    expect(written).not.toContain(
      "For the last seven months, Kat Abughazaleh was not allowed to go to Alaska.",
    );
    expect(written).not.toContain(
      "The full interview continues from here with much more context.",
    );
    expect(written).not.toContain(".bh__table");
    expect(written).not.toContain("border: 1px");
    expect(written).not.toContain("<body");
    expect(written).not.toContain('xmlns="http://www.w3.org/1999/xhtml"');
  });

  it("uses fetched content instead of longer embedded feed content", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Short excerpt.</p>",
      failureType: "none",
    });

    const instagramUrl = "https://www.instagram.com/p/DY3yTRYjtma/?img_index=1";
    const blueskyUrl =
      "https://bsky.app/profile/marisakabas.bsky.social/post/3mmuh2ltnq22b";
    const item = createItem({
      title: "Beehiiv Embeds",
      content: `<div>
        <p>Enough feed text to be selected over the fetched excerpt.</p>
        <blockquote align="center" class="instagram-media">
          <a href="${instagramUrl}"><p dir="ltr" lang="en">Instagram post</p></a>
        </blockquote>
        <blockquote align="center" class="bluesky-embed">
          <p dir="ltr" lang="en"><p>I just spoke with Sister Sharon.</p></p>
          <a href="${blueskyUrl}"><p> &mdash; Marisa Kabas (@marisakabas.bsky.social) <br/> 9:25 PM - May 27, 2026 </p></a>
        </blockquote>
      </div>`,
    });

    const file = await saver.saveArticleWithFullContent(item);

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Short excerpt.");
    expect(written).not.toContain(instagramUrl);
    expect(written).not.toContain(blueskyUrl);
  });

  it("skips full-content fetch for Bloomberg video routes and saves available content", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    const fetchSpy = vi.spyOn(fetchHelpers, "fetchWithProxyFallbackDetailed");
    const saveSpy = vi.spyOn(saver, "saveArticle");
    fetchSpy.mockClear();
    saveSpy.mockClear();

    const item = createItem({
      title: "Bloomberg Video",
      link: "https://www.bloomberg.com/news/videos/2026-05-12/sample-video",
      mediaType: "article",
      mediaContentType: "image/jpeg",
    });

    await saver.saveArticleWithFullContent(item);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(saveSpy).toHaveBeenCalledWith(
      item,
      undefined,
      undefined,
      undefined,
      undefined,
    );
    expect(item.restrictedReason).toBeUndefined();
  });

  it("shows restricted-content notice once and falls back when content is paywalled", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{content}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings, "https://proxy/?url=");

    const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "",
      failureType: "restricted",
    });

    const item = createItem({ title: "Restricted Content" });
    await saver.saveArticleWithFullContent(item);

    expect(logSpy).toHaveBeenCalledWith(
      "[Stub Notice]",
      "Fetched content is restricted. Showing available RSS content.",
    );
    expect(logSpy).not.toHaveBeenCalledWith(
      "[Stub Notice]",
      expect.stringContaining("Network error:"),
    );
    expect(item.restrictedReason).toBe(RESTRICTED_ARTICLE_REASON);
  });
});

describe("ArticleSaver saved file lookups", () => {
  it("prefers savedFilePath when the title-based filename no longer matches", async () => {
    const app = App.createMock();
    const settings = createSettings({ defaultFolder: "Articles" });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Title With / Slash",
      saved: true,
      savedFilePath: "Archive/Already Saved.md",
    });

    await app.vault.createFolder("Archive");
    await app.vault.create("Archive/Already Saved.md", "content");

    const file = await saver.findSavedArticleFile(item);

    expect(file?.path).toBe("Archive/Already Saved.md");
    expect(item.savedFilePath).toBe("Archive/Already Saved.md");
  });

  it("does not recover a missing recorded path from the article title", async () => {
    const app = App.createMock();
    const settings = createSettings({ defaultFolder: "/Articles/" });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Legacy / Saved Article",
      saved: true,
    });

    await app.vault.createFolder("Articles");
    await app.vault.create("Articles/Legacy Saved Article.md", "content");

    expect(await saver.findSavedArticleFile(item)).toBeNull();
    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBeUndefined();
  });

  it("does not recover a missing recorded path when a same-title note exists", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({ defaultFolder: "Articles" }),
    );
    const item = createItem({
      title: "Legacy Article",
      saved: true,
      savedFilePath: "Missing/Current.md",
    });

    await app.vault.createFolder("Articles");
    await app.vault.create("Articles/Legacy Article.md", "content");

    expect(await saver.findSavedArticleFile(item)).toBeNull();
    expect(item.savedFilePath).toBe("Missing/Current.md");
    expect(item.saved).toBe(true);
  });

  it("treats a recorded folder path as a confirmed missing note", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const item = createItem({ saved: true, savedFilePath: "Saved" });
    await app.vault.createFolder("Saved");

    expect(await saver.findSavedArticleFile(item)).toBeNull();
    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBe("Saved");
  });

  it("finds a saved file by savedFilePath even when the default folder differs", async () => {
    const app = App.createMock();
    const settings = createSettings({ defaultFolder: "RSS articles" });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "My Article",
      saved: true,
      savedFilePath: "Custom Folder/My Article.md",
    });

    await app.vault.createFolder("Custom Folder");
    await app.vault.create("Custom Folder/My Article.md", "content");

    const file = await saver.findSavedArticleFile(item);

    expect(file).toBeInstanceOf(TFile);
    expect(file?.path).toBe("Custom Folder/My Article.md");
  });

  it("preserves the association when the recorded-path lookup throws", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());
    const item = createItem({
      saved: true,
      savedFilePath: "Saved/article.md",
    });
    vi.spyOn(app.vault, "getAbstractFileByPath").mockImplementation(() => {
      throw new Error("vault unavailable");
    });

    await expect(saver.findSavedArticleFile(item)).rejects.toThrow(
      "vault unavailable",
    );
    expect(item.saved).toBe(true);
    expect(item.savedFilePath).toBe("Saved/article.md");
  });
});

describe("ArticleSaver.{{image}} template variable", () => {
  it("replaces {{image}} in default template with coverImage when present", async () => {
    const app = App.createMock();
    const imageUrl = "https://example.com/cover.jpg";
    const settings = createSettings({
      defaultTemplate: "{{image}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Image Test",
      coverImage: imageUrl,
    });

    const file = await saver.saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!file) return;
    const written = await app.vault.read(file);
    expect(written).toBe(imageUrl);
  });

  it("resolves {{image}} from itunes.image href when other images missing", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{image}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const itunesImageUrl = "https://example.com/itunes.jpg";
    const item = createItem({
      title: "Itunes Image Test",
      itunes: { image: { href: itunesImageUrl } },
    });

    const file = await saver.saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!file) return;
    const written = await app.vault.read(file);
    expect(written).toBe(itunesImageUrl);
  });

  it("falls back to empty string when no image is present", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "cover: {{image}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "No Image Test",
    });

    const file = await saver.saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!file) return;
    const written = await app.vault.read(file);
    expect(written).toBe("cover: ");
  });

  // #1182: the variable resolves through the same stored-url hero resolution,
  // so a tracking pixel must leave it empty.
  it("falls back to empty string when the stored image is a tracking pixel", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "cover: {{image}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const item = createItem({
      title: "Pixel Image Test",
      coverImage: "https://img.example.com/pixel.gif",
    });

    const file = await saver.saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!file) return;
    const written = await app.vault.read(file);
    expect(written).toBe("cover: ");
  });

  it("prioritizes coverImage over image for {{image}} replacement", async () => {
    const app = App.createMock();
    const settings = createSettings({
      defaultTemplate: "{{image}}",
      includeFrontmatter: false,
    });
    const saver = new ArticleSaver(app, settings);

    const coverImageUrl = "https://example.com/cover.jpg";
    const item = createItem({
      title: "Priority Test",
      coverImage: coverImageUrl,
      image: "https://example.com/other.jpg",
    });

    const file = await saver.saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!file) return;
    const written = await app.vault.read(file);
    expect(written).toBe(coverImageUrl);
  });
});

describe("ArticleSaver - YouTube embeds in saved notes (#1168)", () => {
  const videoId = "z9TFdTqkbPk";
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const embedLine = `![](${watchUrl})`;
  const watchLink = `[Watch on YouTube](${watchUrl})`;
  const feedHtml = (src: string) =>
    `<p>Before the video.</p><div class="video-wrap"><iframe src="${src}" allowfullscreen></iframe></div><p>After the video.</p>`;
  const youtubeSrc = `https://www.youtube.com/embed/${videoId}`;

  async function readSaved(
    app: App,
    file: TFile | null | undefined,
  ): Promise<string> {
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    return app.vault.read(file);
  }

  function createSaver(app: App, saveVersion: SaveVersion): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion,
      }),
      "https://proxy/?url=",
    );
  }

  it("saves the RSS version with the native embed and the plain watch link", async () => {
    const app = App.createMock();
    const saver = createSaver(app, "fetched");
    const item = createItem({ content: feedHtml(youtubeSrc) });

    const file = await saver.saveArticleWithContentPolicy(
      item,
      undefined,
      undefined,
      undefined,
      { fetchAttempted: true },
    );

    const written = await readSaved(app, file);
    expect(written).toContain(`\n\n${embedLine}\n\n${watchLink}\n\n`);
    expect(written).toContain("Before the video.");
    expect(written).toContain("After the video.");
    expect(written).not.toContain("<iframe");
  });

  it("saves the embed when the Default save version is RSS content", async () => {
    const app = App.createMock();
    const saver = createSaver(app, "rss");
    const item = createItem({ content: feedHtml(youtubeSrc) });

    const written = await readSaved(app, await saver.saveArticle(item));

    expect(written).toContain(`\n\n${embedLine}\n\n${watchLink}\n\n`);
    expect(written).not.toContain("<iframe");
    // The feed HTML becomes Markdown (#1190), so there is no wrapper left.
    expect(written).not.toContain("<div");
  });

  it("saves the embed with Fetched content selected when the page cannot be fetched", async () => {
    const app = App.createMock();
    const saver = createSaver(app, "fetched");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "", failureType: "network" });
    const item = createItem({ content: feedHtml(youtubeSrc) });

    const written = await readSaved(
      app,
      await saver.saveArticleWithFullContent(item),
    );

    expect(written).toContain(`${embedLine}\n\n${watchLink}`);
  });

  it("does not carry a feed-only embed into a note saved from the fetched page", async () => {
    const app = App.createMock();
    const saver = createSaver(app, "fetched");
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: "<p>Fetched article body with no player markup.</p>",
      failureType: "none",
    });
    const item = createItem({ content: feedHtml(youtubeSrc) });

    const written = await readSaved(
      app,
      await saver.saveArticleWithFullContent(item),
    );

    expect(written).toContain("Fetched article body with no player markup.");
    expect(written).not.toContain("youtube.com");
    expect(written).not.toContain("Watch on YouTube");
  });

  it.each([
    ["another host", "https://evil.example/embed/AAAAAAAAAAA"],
    ["a malformed ID", "https://www.youtube.com/embed/short"],
    ["a non-https source", `http://www.youtube.com/embed/${videoId}`],
  ])(
    "still drops an iframe with %s in the RSS and HTML-note saves",
    async (_name, src) => {
      const app = App.createMock();
      const item = createItem({ content: feedHtml(src) });

      const rssWritten = await readSaved(
        app,
        await createSaver(app, "fetched").saveArticleWithContentPolicy(
          item,
          undefined,
          undefined,
          undefined,
          { fetchAttempted: true },
        ),
      );
      const noteWritten = await readSaved(
        app,
        await createSaver(app, "rss").saveArticle(
          createItem({ content: feedHtml(src), guid: "guid-2" }),
        ),
      );

      for (const written of [rssWritten, noteWritten]) {
        expect(written).toContain("Before the video.");
        expect(written).not.toContain("<iframe");
        expect(written).not.toContain("Watch on YouTube");
        expect(written).not.toContain("![](");
      }
    },
  );
});

describe("ArticleSaver - video items save a playable embed (#1237)", () => {
  const videoId = "z9TFdTqkbPk";
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const embedLine = `![](${watchUrl})`;
  const watchLink = `[Watch on YouTube](${watchUrl})`;
  const HERO = "https://img.example/hero.png";

  async function readSaved(
    app: App,
    file: TFile | null | undefined,
  ): Promise<string> {
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    return app.vault.read(file);
  }

  function createSaver(
    app: App,
    overrides: Partial<ArticleSavingSettings> = {},
  ): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "rss",
        ...overrides,
      }),
    );
  }

  it("leads the saved body with the embed instead of the hero thumbnail", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      coverImage: HERO,
      content: "<p>The video description.</p>",
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written).toBe(
      `${embedLine}\n\n${watchLink}\n\nThe video description.`,
    );
    expect(written).not.toContain(`![Hero image](${HERO})`);
  });

  it("saves the same body when the Fetched content version is selected", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      coverImage: HERO,
      content: "<p>The video description.</p>",
    });

    const written = await readSaved(
      app,
      await createSaver(app, {
        saveVersion: "fetched",
      }).saveArticleWithContentPolicy(item),
    );

    expect(written).toBe(
      `${embedLine}\n\n${watchLink}\n\nThe video description.`,
    );
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["too short", "z9TFdTqkbP"],
    ["too long", `${videoId}X`],
    ["unsafe", "../../evil"],
  ])(
    "writes no embed when the videoId is %s, keeping the hero body",
    async (_name, videoIdValue) => {
      const app = App.createMock();
      const item = createItem({
        mediaType: "video",
        videoId: videoIdValue,
        coverImage: HERO,
        content: "<p>Description only.</p>",
      });

      const written = await readSaved(
        app,
        await createSaver(app).saveArticle(item),
      );

      expect(written).toBe(`![Hero image](${HERO})\n\nDescription only.`);
      expect(written).not.toContain("youtube.com");
    },
  );

  it("leads the HTML-note fallback with the embed", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      coverImage: HERO,
      content: '<video src="https://example.com/clip.mp4"></video>',
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written).toBe(
      `${embedLine}\n\n${watchLink}\n\n<video src="https://example.com/clip.mp4"></video>`,
    );
    expect(written).not.toContain(`![Hero image](${HERO})`);
  });

  it("holds exactly one embed when the content repeats the same video", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      content: `<p>Before.</p><iframe src="https://www.youtube.com/embed/${videoId}"></iframe><p>After.</p>`,
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written.split(embedLine)).toHaveLength(2);
    expect(written.split(watchLink)).toHaveLength(2);
    expect(written.startsWith(`${embedLine}\n\n${watchLink}\n\n`)).toBe(true);
    expect(written).toContain("Before.");
    expect(written).toContain("After.");
  });

  it("keeps a content embed for a different video", async () => {
    const app = App.createMock();
    const otherId = "AAAAAAAAAAA";
    const otherUrl = `https://www.youtube.com/watch?v=${otherId}`;
    const item = createItem({
      mediaType: "video",
      videoId,
      content: `<p>Before.</p><iframe src="https://www.youtube.com/embed/${otherId}"></iframe>`,
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written).toContain(embedLine);
    expect(written).toContain(`![](${otherUrl})`);
    expect(written).toContain(`[Watch on YouTube](${otherUrl})`);
  });

  it("writes the embed even when the item has no description", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      content: "",
      description: "",
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written).toBe(`${embedLine}\n\n${watchLink}`);
  });

  it("writes no embed for a non-video item that carries a videoId", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "article",
      videoId,
      coverImage: HERO,
      content: "<p>Article body.</p>",
    });

    const written = await readSaved(
      app,
      await createSaver(app).saveArticle(item),
    );

    expect(written).toBe(`![Hero image](${HERO})\n\nArticle body.`);
    expect(written).not.toContain("youtube.com");
  });

  it("leaves the mediaType and videoId frontmatter unchanged", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      content: "<p>Description.</p>",
    });

    const written = await readSaved(
      app,
      await createSaver(app, {
        includeFrontmatter: true,
        defaultTemplate: "# {{title}}\n\n{{content}}",
      }).saveArticle(item),
    );

    expect(written).toContain(`mediaType: video\nvideoId: "${videoId}"`);
    expect(written).toContain(`${embedLine}\n\n${watchLink}`);
  });

  it("omits the embed when the template drops {{content}}", async () => {
    const app = App.createMock();
    const item = createItem({
      mediaType: "video",
      videoId,
      content: "<p>Description.</p>",
    });

    const written = await readSaved(
      app,
      await createSaver(app, { defaultTemplate: "# {{title}}" }).saveArticle(
        item,
      ),
    );

    expect(written).toBe("# Test Article");
    expect(written).not.toContain("youtube.com");
  });
});

describe("ArticleSaver - static YouTube iframe in the fetched page (#1168)", () => {
  const videoId = "z9TFdTqkbPk";
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fetchedHtml = `<p>Fetched body.</p><iframe src="https://www.youtube-nocookie.com/embed/${videoId}"></iframe><p>More fetched body.</p>`;

  function createSaver(app: App): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
  }

  // The Reader already shows a "Watch on YouTube" link for this iframe, so a save of
  // the fetched version keeps the video the same way the page serves it.
  it("keeps a recognized iframe that the fetched page itself serves", async () => {
    const app = App.createMock();
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: fetchedHtml, failureType: "none" });

    const file =
      await createSaver(app).saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(
      `![](${watchUrl})\n\n[Watch on YouTube](${watchUrl})`,
    );
    expect(written).toContain("Fetched body.");
    expect(written).toContain("More fetched body.");
  });

  it("keeps it when the Reader hands over the fetched HTML to save", async () => {
    const app = App.createMock();

    const file = await createSaver(app).saveArticleWithContentPolicy(
      createItem(),
      undefined,
      undefined,
      undefined,
      { fetchAttempted: true, fetchedHtml },
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(`![](${watchUrl})`);
    expect(written).toContain("[Watch on YouTube]");
  });

  it("drops a fetched-page iframe from another host", async () => {
    const app = App.createMock();
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<p>Fetched body.</p><iframe src="https://evil.example/embed/AAAAAAAAAAA"></iframe>',
      failureType: "none",
    });

    const file =
      await createSaver(app).saveArticleWithFullContent(createItem());

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Fetched body.");
    expect(written).not.toContain("![](");
    expect(written).not.toContain("Watch on YouTube");
  });
});

describe("ArticleSaver - the note body follows the reader's fetched cleanup (#1323)", () => {
  const HERO = "https://img.example.com/images/hero.jpg";
  const CREDIT = "Photo credit: Jane Doe";
  const OTHER_CREDIT = "Photo credit: John Roe";
  const BODY =
    "The first substantial paragraph of the fetched fixture article runs well " +
    "past one hundred and twenty characters so it marks the body start.";

  // The seeded credit-caption page as Readability returns it: one root element
  // around a caption-only figure, the repeated credit, a different credit, the
  // body, and a trailing repeated credit (#1304).
  const FETCHED_HTML = `<div id="readability-page-1" class="page">
    <figure><figcaption>${CREDIT}</figcaption></figure>
    <p>${CREDIT}</p>
    <p>${OTHER_CREDIT}</p>
    <p>${BODY}</p>
    <p>${CREDIT}</p>
  </div>`;

  function createSaver(app: App): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{contentSource}}\n\n{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
  }

  function creditItem(): FeedItem {
    return createItem({
      link: "https://example.com/fixture/credit-caption",
      description: "",
      content: "<p>RSS teaser for the fixture credit-caption article.</p>",
      coverImage: HERO,
    });
  }

  async function readNote(app: App, file: TFile | null): Promise<string> {
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    return app.vault.read(file);
  }

  it("drops the lead credit caption and its repeated paragraph when the saver fetches on demand", async () => {
    const app = App.createMock();
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: FETCHED_HTML, failureType: "none" });

    const written = await readNote(
      app,
      await createSaver(app).saveArticleWithFullContent(creditItem()),
    );

    expect(written).toContain("Fetched content");
    expect(written).toContain(`![Hero image](${HERO})`);
    expect(written).toContain(OTHER_CREDIT);
    expect(written).toContain(BODY);
    expect(written.match(/Photo credit: Jane Doe/g)).toHaveLength(1);
  });

  it("drops them when the Reader hands over the fetched HTML to save", async () => {
    const app = App.createMock();

    const written = await readNote(
      app,
      await createSaver(app).saveArticleWithContentPolicy(
        creditItem(),
        undefined,
        undefined,
        undefined,
        { fetchAttempted: true, fetchedHtml: FETCHED_HTML },
      ),
    );

    expect(written).toContain("Fetched content");
    expect(written).toContain(OTHER_CREDIT);
    expect(written).toContain(BODY);
    expect(written.match(/Photo credit: Jane Doe/g)).toHaveLength(1);
  });
});

describe("ArticleSaver - a GitHub issue saved as Fetched content (#1500)", () => {
  const ISSUE_URL = "https://github.com/golang/go/issues/82345";

  function issuePage(): string {
    const comment = (login: string, text: string) => ({
      node: {
        __typename: "IssueComment",
        createdAt: "2026-10-20T10:00:00Z",
        isHidden: false,
        isMinimized: false,
        author: { login },
        bodyHTML: `<p>${text}</p>`,
      },
    });
    const issue = {
      state: "OPEN",
      createdAt: "2026-10-19T21:38:02Z",
      author: { login: "thatnealpatel" },
      labels: { edges: [{ node: { name: "Security" } }] },
      bodyHTML: "<p>The issue body.</p>",
      totalCommentsCount: 2,
      timelineItems: {
        edges: [
          comment("rsc", "First comment."),
          comment("ianlancetaylor", "Second comment."),
        ],
      },
    };
    const data = {
      payload: { issueViewerRoute: { data: { repository: { issue } } } },
    };
    return `<html><body><script type="application/json" data-target="react-app.embeddedData">${JSON.stringify(data)}</script></body></html>`;
  }

  it("writes the meta line, the body, then the comments in order", async () => {
    const app = App.createMock();
    const content = extractGitHubIssueContent(issuePage(), ISSUE_URL) ?? "";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content, failureType: "none" });
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );

    const file = await saver.saveArticleWithFullContent(
      createItem({ link: ISSUE_URL, description: "", content: "" }),
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const note = await app.vault.read(file);
    const positions = [
      "opened by @thatnealpatel",
      "The issue body.",
      "Comments",
      "@rsc - ",
      "First comment.",
      "@ianlancetaylor - ",
      "Second comment.",
    ].map((text) => note.indexOf(text));
    expect(positions.every((index) => index >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(note).not.toContain("data-rss-keep-lead");
  });
});

describe("ArticleSaver save notices (#1184)", () => {
  const SAVED_TAIL =
    "Click/tap the icon again to open the article in your vault.";

  let noticeLog: MockInstance;

  beforeEach(() => {
    noticeLog = vi.spyOn(console, "debug");
    noticeLog.mockClear();
  });

  /** The messages the Notice stub logged in this test, oldest first. */
  function notices(): unknown[] {
    return noticeLog.mock.calls
      .filter((call) => call[0] === "[Stub Notice]")
      .map((call) => call[1]);
  }

  function fetchedSaver(
    fetchResult: Awaited<
      ReturnType<typeof fetchHelpers.fetchWithProxyFallbackDetailed>
    >,
  ): { app: App; saver: ArticleSaver; item: FeedItem } {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce(fetchResult);
    return { app, saver, item: createItem({ content: "<p>RSS body.</p>" }) };
  }

  it("names RSS content when the Default save version is RSS content", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({ defaultTemplate: "{{content}}", saveVersion: "rss" }),
    );
    const item = createItem({ content: "<p>RSS body.</p>" });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain(
      `Article saved with RSS content. ${SAVED_TAIL}`,
    );
  });

  it("names fetched content when the save writes the fetched page", async () => {
    const { saver, item } = fetchedSaver({
      content: "<p>Fetched body.</p>",
      failureType: "none",
    });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain(
      `Article saved with fetched content. ${SAVED_TAIL}`,
    );
  });

  it("names the fallback when the page fetch fails", async () => {
    const { saver, item } = fetchedSaver({
      content: "",
      failureType: "network",
    });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain(
      "Fetched content is unavailable; saving RSS content.",
    );
    expect(notices()).toContain("Fetch failed; saved RSS content instead.");
    expect(notices()).not.toContain(
      `Article saved with RSS content. ${SAVED_TAIL}`,
    );
  });

  it("names the fallback when the fetched page has no usable Markdown", async () => {
    const { saver, item } = fetchedSaver({
      content: "<p></p>",
      failureType: "none",
    });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain("Fetch failed; saved RSS content instead.");
    expect(notices()).not.toContain(
      `Article saved with fetched content. ${SAVED_TAIL}`,
    );
  });

  it("names the fallback when the fetched save itself fails", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockRejectedValueOnce(new Error("boom"));
    const item = createItem({ content: "<p>RSS body.</p>" });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain("Could not save fetched content: boom");
    expect(notices()).toContain("Save failed; saved RSS content instead.");
    expect(notices()).not.toContain(
      `Article saved with RSS content. ${SAVED_TAIL}`,
    );
  });

  it("names RSS content, and no fallback, when the fetch was restricted", async () => {
    const { saver, item } = fetchedSaver({
      content: "",
      failureType: "restricted",
    });

    await saver.saveArticleWithContentPolicy(item);

    expect(notices()).toContain(
      "Fetched content is restricted. Showing available RSS content.",
    );
    expect(notices()).toContain(
      `Article saved with RSS content. ${SAVED_TAIL}`,
    );
    expect(notices()).not.toContain("Fetch failed; saved RSS content instead.");
  });

  it("names fetched content for a save the Reader already fetched", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        saveVersion: "fetched",
      }),
    );
    const item = createItem({ content: "<p>RSS body.</p>" });

    await saver.saveArticleWithContentPolicy(
      item,
      undefined,
      undefined,
      undefined,
      { fetchAttempted: true, markdown: "Fetched body." },
    );

    expect(notices()).toContain(
      `Article saved with fetched content. ${SAVED_TAIL}`,
    );
  });

  it("appends article references and credits for an opted-in Reader save", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        saveVersion: "fetched",
      }),
    );
    const item = createItem();
    const template: SavedTemplate = {
      id: "references",
      name: "With references",
      template: "{{content}}\n\n[Source]({{link}})",
      saveVersion: "fetched",
      includeArticleReferencesAndCredits: true,
    };

    const file = await saver.saveArticleWithContentPolicy(
      item,
      undefined,
      undefined,
      template,
      {
        fetchAttempted: true,
        markdown: "Fetched body.",
        articleReferencesAndCredits:
          '<section><h2>Journal References:</h2><p><a href="https://doi.org/10.1038/example">DOI</a></p></section>',
      },
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Fetched body.");
    expect(written).toContain("Journal References:");
    expect(written).toContain("[DOI](https://doi.org/10.1038/example)");
    expect(
      written.indexOf("[Source](https://example.com/article)"),
    ).toBeLessThan(written.indexOf("Journal References:"));
  });

  it("does not append available references when the template option is off", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        saveVersion: "fetched",
      }),
    );
    const file = await saver.saveArticleWithContentPolicy(
      createItem(),
      undefined,
      undefined,
      {
        id: "body-only",
        name: "Body only",
        template: "{{content}}",
        saveVersion: "fetched",
      },
      {
        fetchAttempted: true,
        markdown: "Fetched body.",
        articleReferencesAndCredits:
          "<h2>Journal References:</h2><p>Private test reference.</p>",
      },
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Fetched body.");
    expect(written).not.toContain("Journal References:");
    expect(written).not.toContain("Private test reference.");
  });

  it("does not add article references to an RSS-content template", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        saveVersion: "fetched",
      }),
    );
    const file = await saver.saveArticleWithContentPolicy(
      createItem({ content: "<p>RSS body.</p>" }),
      undefined,
      undefined,
      {
        id: "rss-references",
        name: "RSS only",
        template: "{{content}}",
        saveVersion: "rss",
        includeArticleReferencesAndCredits: true,
      },
      {
        fetchAttempted: true,
        markdown: "Fetched body.",
        articleReferencesAndCredits:
          "<h2>Journal References:</h2><p>Reference detail.</p>",
      },
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("RSS body.");
    expect(written).not.toContain("Fetched body.");
    expect(written).not.toContain("Journal References:");
  });

  it("names the fallback when the Reader's fetch produced nothing", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        saveVersion: "fetched",
      }),
    );
    const item = createItem({ content: "<p>RSS body.</p>" });

    await saver.saveArticleWithContentPolicy(
      item,
      undefined,
      undefined,
      undefined,
      { fetchAttempted: true },
    );

    expect(notices()).toContain("Fetch failed; saved RSS content instead.");
    expect(notices()).not.toContain(
      `Article saved with fetched content. ${SAVED_TAIL}`,
    );
  });
});

describe("ArticleSaver RSS-content saves write Markdown (#1190)", () => {
  const HERO = "https://img.example/hero.png";

  function rssSaver(app: App): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "rss",
      }),
    );
  }

  async function saveRss(item: FeedItem): Promise<string> {
    const app = App.createMock();
    const file = await rssSaver(app).saveArticle(item);
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    return app.vault.read(file);
  }

  it("writes feed paragraphs as Markdown instead of the feed's HTML", async () => {
    const written = await saveRss(
      createItem({
        content: "<p>Channel pilot ember anchor.</p><p>Second paragraph.</p>",
      }),
    );

    expect(written).toBe("Channel pilot ember anchor.\n\nSecond paragraph.");
    expect(written).not.toContain("<p>");
  });

  it("prepends the fallback hero as Markdown when the feed HTML has no image", async () => {
    const written = await saveRss(
      createItem({
        content: "<p>Body without an image.</p>",
        coverImage: HERO,
      }),
    );

    expect(written).toBe(`![Hero image](${HERO})\n\nBody without an image.`);
  });

  it("keeps the feed HTML when a non-empty body would convert to nothing", async () => {
    const written = await saveRss(
      createItem({
        content: '<video src="https://example.com/clip.mp4"></video>',
      }),
    );

    expect(written).toContain('<video src="https://example.com/clip.mp4">');
  });

  it("removes click and load reporting attributes from feed HTML kept in the note (#2124)", async () => {
    const written = await saveRss(
      createItem({
        content:
          '<video src="https://example.com/clip.mp4" attributionsrc="https://tracker.example/a"></video><map><area href="https://example.com/" ping="https://tracker.example/b"></map>',
      }),
    );

    expect(written).toContain('<video src="https://example.com/clip.mp4">');
    expect(written).toContain('<area href="https://example.com/">');
    expect(written).not.toContain("tracker.example");
  });

  it("keeps the legacy HTML hero with the feed HTML when conversion would be empty", async () => {
    const written = await saveRss(
      createItem({
        content: '<video src="https://example.com/clip.mp4"></video>',
        coverImage: HERO,
      }),
    );

    expect(written).toContain(
      `<p><img src="${HERO}" alt="Hero image" /></p><video src="https://example.com/clip.mp4">`,
    );
  });

  it("resolves a relative image against the item's own link, whatever host the feed came from (#1337)", async () => {
    const written = await saveRss(
      createItem({
        link: "https://hbr.example.com/2026/10/story",
        feedUrl: "https://feeds.hbr.example.com/harvardbusiness/",
        content: '<p>Body.</p><img src="/img/body.png" alt="Body">',
      }),
    );

    expect(written).toContain("![Body](https://hbr.example.com/img/body.png)");
  });

  it("matches the fetch-failure fallback's Markdown for the same feed HTML", async () => {
    // Ad containers and relative images are handled on every save path, so the
    // RSS save and the fallback stay byte-identical (#1195).
    const content =
      '<div class="ad-300"><p>Sponsored placement</p></div>' +
      "<p>Channel pilot ember anchor.</p>" +
      '<img src="/img/x.png" alt="Pilot" />';
    const rssWritten = await saveRss(createItem({ content, guid: "guid-rss" }));

    expect(rssWritten).not.toContain("Sponsored placement");
    expect(rssWritten).toContain("![Pilot](https://example.com/img/x.png)");

    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "", failureType: "network" });

    const file = await saver.saveArticleWithFullContent(
      createItem({ content, guid: "guid-fallback" }),
    );
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const fallbackWritten = await app.vault.read(file);

    expect(fallbackWritten).toBe(
      "> RSS feed content shown because the full article could not be fetched.\n\n" +
        rssWritten,
    );
  });
});

describe("ArticleSaver mixed image and caption anchors (#1200)", () => {
  const target = "https://example.com/story";
  const imageUrl = "https://example.com/photo.png";
  const anchor = `<p><a href="${target}"><img src="${imageUrl}" alt="Photo" />Caption</a></p>`;
  const expected = `[![Photo](${imageUrl})](${target}) Caption`;

  async function readWritten(file: TFile | null, app: App): Promise<string> {
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    return app.vault.read(file);
  }

  it("keeps the image and the caption on the fetched-content save path", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: anchor, failureType: "none" });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(await readWritten(file, app)).toContain(expected);
  });

  it("keeps the image and the caption on the fetch-failure RSS fallback path", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({ content: "", failureType: "network" });

    const file = await saver.saveArticleWithFullContent(
      createItem({ content: anchor }),
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const written = await app.vault.read(file);
    expect(written).toContain(expected);
  });

  it("keeps the image and the caption on the RSS-content save path", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "rss",
      }),
    );

    const file = await saver.saveArticle(createItem({ content: anchor }));

    expect(await readWritten(file, app)).toContain(expected);
  });

  it("decodes a Substack image-fetch href on an anchor that wraps an image and a caption", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
    const rawSubstackLink =
      "https://substackcdn.com/image/fetch/$s_!GtED!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    const decodedImageUrl =
      "https://substack-post-media.s3.amazonaws.com/public/images/108fc67d-1f88-4d55-bb47-e44613e67b2a_1632x656.png";
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content: `<figure><a href="${rawSubstackLink}"><img src="${decodedImageUrl}" alt="Photo" />Caption</a></figure>`,
      failureType: "none",
    });

    const file = await saver.saveArticleWithFullContent(createItem());

    expect(await readWritten(file, app)).toContain(
      `[![Photo](${decodedImageUrl})](${decodedImageUrl}) Caption`,
    );
  });
});

describe("ArticleSaver sanitises fetched-content saves (#1195)", () => {
  function fetchedSaver(app: App): ArticleSaver {
    return new ArticleSaver(
      app,
      createSettings({
        defaultTemplate: "{{content}}",
        includeFrontmatter: false,
        saveVersion: "fetched",
      }),
      "https://proxy/?url=",
    );
  }

  it("strips ad containers and resolves relative images from a fetched page", async () => {
    const app = App.createMock();
    vi.spyOn(
      fetchHelpers,
      "fetchWithProxyFallbackDetailed",
    ).mockResolvedValueOnce({
      content:
        '<div class="ad-300"><p>Sponsored placement</p></div>' +
        "<p>Fetched body.</p>" +
        '<img src="/img/y.png" alt="Fetched pic" />',
      failureType: "none",
    });

    const file = await fetchedSaver(app).saveArticleWithFullContent(
      createItem({ title: "Fetched Article" }),
    );
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected TFile");
    const written = await app.vault.read(file);

    expect(written).toContain("Fetched body.");
    expect(written).not.toContain("Sponsored placement");
    expect(written).toContain("![Fetched pic](https://example.com/img/y.png)");
  });

  it("requests and saves references only for a template that opts in (#1839)", async () => {
    const app = App.createMock();
    const fetchSpy = vi
      .spyOn(fetchHelpers, "fetchWithProxyFallbackDetailed")
      .mockResolvedValueOnce({
        content: "<p>Fetched body.</p>",
        articleReferencesAndCredits:
          '<section><h2>Story Source:</h2><p>Provided by <a href="https://uw.edu/">UW</a>.</p></section>',
        failureType: "none",
      });
    const template: SavedTemplate = {
      id: "references",
      name: "With references",
      template: "{{content}}\n\n[Source]({{link}})",
      saveVersion: "fetched",
      includeArticleReferencesAndCredits: true,
    };

    const file = await fetchedSaver(app).saveArticleWithFullContent(
      createItem({ title: "Mars ice" }),
      undefined,
      undefined,
      template,
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://example.com/article",
      "https://proxy/?url=",
      30_000,
      { includeArticleReferencesAndCredits: true },
    );
    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const written = await app.vault.read(file);
    expect(written).toContain("Fetched body.");
    expect(written).toContain("Story Source:");
    expect(written).toContain("[UW](https://uw.edu/)");
    expect(
      written.indexOf("[Source](https://example.com/article)"),
    ).toBeLessThan(written.indexOf("Story Source:"));
  });
});

describe("ArticleSaver audio URL template variable (#1757)", () => {
  const audioUrl = "https://cdn.example/episode.mp3";

  it("writes the publisher audio URL into the saved note template", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());

    const file = await saver.saveArticle(
      createItem({ audioUrl }),
      undefined,
      "Audio: {{audioUrl}}",
      "",
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    expect(await app.vault.read(file)).toBe(`Audio: ${audioUrl}`);
  });

  it("leaves an empty value in the note template when the article has no audio URL", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(app, createSettings());

    const file = await saver.saveArticle(
      createItem(),
      undefined,
      "Audio: [{{audioUrl}}]",
      "",
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    expect(await app.vault.read(file)).toBe("Audio: []");
  });

  it("writes the publisher audio URL into saved-note frontmatter", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        frontmatterTemplate: '---\naudioUrl: "{{audioUrl}}"\n---',
        defaultTemplate: "{{title}}",
      }),
    );

    const file = await saver.saveArticle(
      createItem({ audioUrl }),
      undefined,
      undefined,
      "",
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    expect(await app.vault.read(file)).toContain(`audioUrl: "${audioUrl}"`);
  });

  it("does not duplicate the podcast audio URL when frontmatter uses the variable", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        frontmatterTemplate: '---\naudioUrl: "{{audioUrl}}"\n---',
        defaultTemplate: "{{title}}",
      }),
    );

    const file = await saver.saveArticle(
      createItem({ audioUrl, mediaType: "podcast" }),
      undefined,
      undefined,
      "",
    );

    expect(file).toBeInstanceOf(TFile);
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    const note = await app.vault.read(file);
    expect(note.match(/^audioUrl:/gm)).toHaveLength(1);
    expect(note).toContain("mediaType: podcast");
  });

  it("fills the publisher audio URL in a filename pattern", () => {
    const saver = new ArticleSaver(App.createMock(), createSettings());

    expect(
      saver.getFilenamePreview(
        createItem({ audioUrl }),
        "",
        "audio-{{audioUrl}}",
      ),
    ).toBe("audio-httpscdn.exampleepisode.mp3.md");
  });
});

describe("ArticleSaver contentSource (#1248)", () => {
  async function readNote(app: App, file: TFile | null): Promise<string> {
    if (!(file instanceof TFile)) throw new Error("expected a saved TFile");
    return app.vault.read(file);
  }

  it("names the version the note holds in the note template", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({ defaultTemplate: "v={{contentSource}}" }),
    );

    const rss = await saver.saveArticle(
      createItem({ title: "RSS save" }),
      undefined,
      undefined,
      "BODY",
    );
    const fetched = await saver.saveArticle(
      createItem({ title: "Fetched save" }),
      undefined,
      undefined,
      "BODY",
      undefined,
      fetchedSaveReport(),
    );

    expect(await readNote(app, rss)).toBe("v=RSS content");
    expect(await readNote(app, fetched)).toBe("v=Fetched content");
  });

  it("names it in the frontmatter template too", async () => {
    const app = App.createMock();
    const saver = new ArticleSaver(
      app,
      createSettings({
        includeFrontmatter: true,
        frontmatterTemplate: '---\ncontentSource: "{{contentSource}}"\n---',
        // Not `{{content}}`: a body cleared to the minimal template gets no
        // plugin frontmatter at all (#1246).
        defaultTemplate: "# {{title}}\n\n{{content}}",
      }),
    );

    const file = await saver.saveArticle(
      createItem(),
      undefined,
      undefined,
      "BODY",
      undefined,
      fetchedSaveReport(),
    );

    expect(await readNote(app, file)).toBe(
      '---\ncontentSource: "Fetched content"\n---\n# Test Article\n\nBODY',
    );
  });

  it("leaves the placeholder in a filename pattern, as for any variable that chain does not fill", () => {
    const saver = new ArticleSaver(App.createMock(), createSettings());

    expect(
      saver.getFilenamePreview(createItem(), "", "{{contentSource}}"),
    ).toBe("{{contentSource}}.md");
  });
});
