import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TFile, moment } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { sanitizeFilename } from "../../../src/services/article-saver";
import type { FeedItem } from "../../../src/types/types";
import {
  buildFeedItem,
  createWebViewerIntegrationHarness,
} from "./web-viewer-integration-harness";

// The real `obsidian` types `moment` as the moment namespace, which is not
// callable; production code casts it the same way.
type MomentFactory = (input?: Date) => { format: (fmt: string) => string };
const callMoment = moment as unknown as MomentFactory;

function formatLongDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

describe("Phase 8 - WebViewerIntegration", () => {
  beforeAll(() => {
    installObsidianDomPolyfills();
  });

  afterEach(() => {
    document.body.empty();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("openInWebViewer", () => {
    it("returns false when the Web Viewer plugin is missing", async () => {
      const h = createWebViewerIntegrationHarness({ webViewerPlugin: null });
      await expect(
        h.integration.openInWebViewer("https://example.com", "Title"),
      ).resolves.toBe(false);
      h.cleanup();
    });

    it("returns false when openWebpage is missing", async () => {
      const h = createWebViewerIntegrationHarness({
        webViewerPlugin: {
          currentTitle: "t",
          currentUrl: "u",
          cleanedHtml: "c",
        },
      });

      await expect(
        h.integration.openInWebViewer("https://example.com", "Title"),
      ).resolves.toBe(false);
      h.cleanup();
    });

    it("returns true and schedules addCustomSaveButton after ~1000ms", async () => {
      vi.useFakeTimers();

      const openWebpage = vi.fn(async () => {});
      const h = createWebViewerIntegrationHarness({
        webViewerPlugin: { openWebpage },
      });

      const integration = h.integration as unknown as {
        addCustomSaveButton: () => void;
      };
      const addSpy = vi
        .spyOn(integration, "addCustomSaveButton")
        .mockImplementation(() => {});

      await expect(
        h.integration.openInWebViewer("https://example.com", "My Title"),
      ).resolves.toBe(true);
      expect(openWebpage).toHaveBeenCalledWith(
        "https://example.com",
        "My Title",
      );
      expect(addSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(999);
      expect(addSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(addSpy).toHaveBeenCalledTimes(1);

      h.cleanup();
    });

    it("returns false when openWebpage throws and emits a Notice", async () => {
      vi.useFakeTimers();
      const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

      const h = createWebViewerIntegrationHarness({
        webViewerPlugin: {
          openWebpage: vi.fn(async () => {
            throw new Error("boom");
          }),
        },
      });

      await expect(
        h.integration.openInWebViewer("https://example.com", "Title"),
      ).resolves.toBe(false);

      expect(logSpy).toHaveBeenCalledWith(
        "[Stub Notice]",
        expect.stringContaining("Error opening URL in web viewer: boom"),
      );

      h.cleanup();
    });
  });

  describe("addCustomSaveButton", () => {
    it("creates a .webpage-control-bar inside .webpage-container when missing", () => {
      const h = createWebViewerIntegrationHarness();

      h.integration.addCustomSaveButton();

      const controlBar = h.webpageContainer?.querySelector(
        ".webpage-control-bar",
      );
      expect(controlBar).not.toBeNull();
      expect(h.webpageContainer?.firstElementChild).toBe(controlBar);

      h.cleanup();
    });

    it("adds a single .rss-custom-save-button and is idempotent on repeated calls", () => {
      const h = createWebViewerIntegrationHarness();

      h.integration.addCustomSaveButton();
      h.integration.addCustomSaveButton();

      expect(
        h.webpageContainer?.querySelectorAll(".rss-custom-save-button").length,
      ).toBe(1);

      h.cleanup();
    });

    it("clicking the button calls showSaveDialog()", () => {
      const h = createWebViewerIntegrationHarness();
      const integration = h.integration as unknown as {
        showSaveDialog: () => void;
      };
      const showSpy = vi
        .spyOn(integration, "showSaveDialog")
        .mockImplementation(() => {});

      h.integration.addCustomSaveButton();

      const btn = h.webpageContainer?.querySelector<HTMLButtonElement>(
        ".rss-custom-save-button",
      );
      expect(btn).not.toBeNull();

      btn?.click();
      expect(showSpy).toHaveBeenCalledTimes(1);

      h.cleanup();
    });
  });

  describe("showSaveDialog", () => {
    it("does nothing when the Web Viewer plugin is missing", () => {
      const h = createWebViewerIntegrationHarness({ webViewerPlugin: null });

      h.integration.showSaveDialog();
      expect(
        document.querySelector(".rss-dashboard-web-viewer-save-modal"),
      ).toBeNull();

      h.cleanup();
    });

    it("renders a modal with defaults and cancel removes it", () => {
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0);
          return 0;
        });

      const h = createWebViewerIntegrationHarness({
        settings: { defaultFolder: "My Folder/", includeFrontmatter: false },
      });

      h.integration.showSaveDialog();

      const modal = document.querySelector<HTMLElement>(
        ".rss-dashboard-web-viewer-save-modal",
      );
      expect(modal).not.toBeNull();

      const folderInput =
        modal?.querySelector<HTMLInputElement>('input[type="text"]');
      const templateInput =
        modal?.querySelector<HTMLTextAreaElement>("textarea");
      const frontmatterCheckbox = modal?.querySelector<HTMLInputElement>(
        "#include-frontmatter",
      );

      expect(folderInput?.value).toBe("My Folder/");
      expect(templateInput?.value.length).toBeGreaterThan(0);
      expect(frontmatterCheckbox?.checked).toBe(false);

      const cancelButton = Array.from(
        modal?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      ).find((b) => b.textContent === "Cancel");
      expect(cancelButton).not.toBeUndefined();
      cancelButton?.click();

      expect(
        document.querySelector(".rss-dashboard-web-viewer-save-modal"),
      ).toBeNull();

      rafSpy.mockRestore();
      h.cleanup();
    });

    it("keeps an intentionally empty global-template body empty in the dialog", () => {
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0);
          return 0;
        });
      const h = createWebViewerIntegrationHarness({
        settings: {
          savedTemplates: [{ id: "empty", name: "Empty", template: "" }],
          globalDefaultTemplateId: "empty",
        },
      });

      h.integration.showSaveDialog();

      expect(
        document
          .querySelector<HTMLElement>(".rss-dashboard-web-viewer-save-modal")
          ?.querySelector<HTMLTextAreaElement>("textarea")?.value,
      ).toBe("");

      rafSpy.mockRestore();
      h.cleanup();
    });

    it("ignores a template's Save version and shows no version control (#1185)", async () => {
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0);
          return 0;
        });
      const h = createWebViewerIntegrationHarness({
        settings: {
          includeFrontmatter: false,
          savedTemplates: [
            {
              id: "releases",
              name: "Releases",
              template: "PFX\n{{content}}",
              defaultFolder: "Web/",
              saveVersion: "rss",
            },
          ],
          globalDefaultTemplateId: "releases",
        },
      });

      h.integration.showSaveDialog();

      const modal = document.querySelector<HTMLElement>(
        ".rss-dashboard-web-viewer-save-modal",
      );
      expect(modal).not.toBeNull();
      // The web viewer saves a page, not a feed item, so it offers and applies
      // no version choice even when the global default template sets one.
      expect(modal?.textContent).not.toContain("Save version");
      expect(
        modal?.querySelector("#rss-saved-template-save-version"),
      ).toBeNull();
      expect(modal?.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
        "PFX\n{{content}}",
      );
      expect(
        modal?.querySelector<HTMLInputElement>('input[type="text"]')?.value,
      ).toBe("Web/");

      const saveButton = Array.from(
        modal?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      ).find((button) => button.textContent === "Save");
      saveButton?.click();

      await vi.waitFor(() =>
        expect(h.getFile("Web/Web Title.md")).not.toBeNull(),
      );
      const file = h.getFile("Web/Web Title.md");
      if (!file) throw new Error("expected the saved file");
      expect(await h.app.vault.read(file)).toContain("clean");

      rafSpy.mockRestore();
      h.cleanup();
    });

    it("save calls saveArticle() and removes the modal", async () => {
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((cb: FrameRequestCallback) => {
          cb(0);
          return 0;
        });

      const h = createWebViewerIntegrationHarness({
        settings: { defaultFolder: "SaveHere/", includeFrontmatter: true },
      });

      const integration = h.integration as unknown as {
        saveArticle: (
          item: { title: string },
          folder: string,
          template: string,
          includeFrontmatter: boolean,
          filenamePattern?: string,
        ) => Promise<{ path: string } | null>;
      };
      const saveSpy = vi
        .spyOn(integration, "saveArticle")
        .mockResolvedValue(null);

      h.integration.showSaveDialog();

      const modal = document.querySelector<HTMLElement>(
        ".rss-dashboard-web-viewer-save-modal",
      );
      const saveButton = Array.from(
        modal?.querySelectorAll<HTMLButtonElement>("button") ?? [],
      ).find((b) => b.textContent === "Save");
      expect(saveButton).not.toBeUndefined();

      saveButton?.click();

      await Promise.resolve();
      await Promise.resolve();

      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(
        document.querySelector(".rss-dashboard-web-viewer-save-modal"),
      ).toBeNull();

      rafSpy.mockRestore();
      h.cleanup();
    });
  });

  describe("saveArticle", () => {
    it("creates a markdown file and emits a success Notice", async () => {
      const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

      const h = createWebViewerIntegrationHarness({
        settings: { frontmatterTemplate: "", addSavedTag: true },
      });

      const item = buildFeedItem({
        title: "My File",
        guid: "g",
        link: "https://example.com/x",
        description: "<p>Body</p>",
      });

      const integration = h.integration as unknown as {
        saveArticle: (
          item: FeedItem,
          folder: string,
          template: string,
          includeFrontmatter: boolean,
          filenamePattern?: string,
        ) => Promise<{ path: string } | null>;
      };
      const saveArticle = integration.saveArticle.bind(h.integration);

      const file = await saveArticle(
        item,
        "Folder",
        "TITLE={{title}}\nCONTENT={{content}}\n",
        true,
      );

      expect(file).not.toBeNull();
      expect(
        h.app.vault.getAbstractFileByPath("Folder/My File.md"),
      ).not.toBeNull();
      expect(logSpy).toHaveBeenCalledWith(
        "[Stub Notice]",
        expect.stringContaining("Article saved: My File"),
      );

      h.cleanup();
    });

    it("uses the selected filename pattern in the Web Viewer save flow", async () => {
      const h = createWebViewerIntegrationHarness();
      const item = buildFeedItem({
        title: "A title",
        feedTitle: "Web viewer",
        guid: "web-viewer-pattern",
      });
      const integration = h.integration as unknown as {
        saveArticle: (
          item: FeedItem,
          folder: string,
          template: string,
          includeFrontmatter: boolean,
          filenamePattern?: string,
        ) => Promise<{ path: string } | null>;
      };

      const file = await integration.saveArticle(
        item,
        "",
        "{{title}}",
        false,
        "{{source}} - {{title}}",
      );

      expect(file?.path).toBe("Web viewer - A title.md");
      h.cleanup();
    });

    it("escapes quotes in frontmatter values when saving a web article", async () => {
      const h = createWebViewerIntegrationHarness({
        settings: {
          frontmatterTemplate: `---
title: "{{title}}"
author: "{{author}}"
---`,
        },
      });

      const item = buildFeedItem({
        title: 'Quoted "Title"',
        author: 'Ada "Lovelace"',
        link: "https://example.com/a",
      });

      const integration = h.integration as unknown as {
        saveArticle: (
          item: FeedItem,
          folder: string,
          template: string,
          includeFrontmatter: boolean,
          filenamePattern?: string,
        ) => Promise<unknown>;
      };
      const saveArticle = integration.saveArticle.bind(h.integration);

      const file = await saveArticle(item, "", "BODY\n", true);
      expect(file).not.toBeNull();
      if (!(file instanceof TFile)) throw new Error("expected TFile");
      const written = await h.app.vault.read(file);

      expect(written).toContain('title: "Quoted \\"Title\\""');
      expect(written).toContain('author: "Ada \\"Lovelace\\""');

      h.cleanup();
    });

    it("uses a numeric suffix and preserves an existing vault item", async () => {
      const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

      const h = createWebViewerIntegrationHarness();
      const item = buildFeedItem({ title: "Dupe" });

      await h.app.vault.createFolder("Folder");
      await h.app.vault.create("Folder/Dupe.md", "existing");

      const integration = h.integration as unknown as {
        saveArticle: (
          item: FeedItem,
          folder: string,
          template: string,
          includeFrontmatter: boolean,
          filenamePattern?: string,
        ) => Promise<{ path: string } | null>;
      };
      const saveArticle = integration.saveArticle.bind(h.integration);

      const file = await saveArticle(item, "Folder", "{{title}}", false);
      expect(file?.path).toBe("Folder/Dupe 2.md");
      const existingFile = h.app.vault.getAbstractFileByPath("Folder/Dupe.md");
      if (!(existingFile instanceof TFile)) {
        throw new Error("expected existing file");
      }
      expect(await h.app.vault.read(existingFile)).toBe("existing");
      expect(logSpy).toHaveBeenCalledWith(
        "[Stub Notice]",
        expect.stringContaining("Article saved: Dupe 2"),
      );

      h.cleanup();
    });
  });

  describe("helpers", () => {
    it("sanitizeFilename replaces illegal chars, collapses whitespace, and caps long titles", () => {
      expect(sanitizeFilename('Hello / World: "Test"')).toBe(
        "Hello World Test",
      );
      expect(sanitizeFilename(`  ${"a".repeat(243)} /  zzz`)).toBe(
        `${"a".repeat(243)} z`,
      );
    });

    it("sanitizeFilename falls back to a safe filename when sanitization removes everything", () => {
      expect(sanitizeFilename(' / \\\\ : * ? " < > | ')).toBe(
        "Untitled Article",
      );
    });

    it("applyTemplate replaces common placeholders", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

      const h = createWebViewerIntegrationHarness();
      const integration = h.integration as unknown as {
        applyTemplate: (
          item: {
            title: string;
            link: string;
            author?: string;
            feedTitle: string;
            summary?: string;
            description?: string;
            pubDate: string;
          },
          template: string,
        ) => string;
      };
      const applyTemplate = integration.applyTemplate.bind(h.integration);

      const item = buildFeedItem({
        title: "T",
        link: "https://example.com/a",
        author: "A",
        feedTitle: "F",
        summary: "S",
        description: "<p>C</p>",
        pubDate: new Date("2026-01-02T03:04:05Z").toISOString(),
      });

      const out = applyTemplate(
        item,
        "{{title}}|{{date}}|{{isoDateTime}}|{{saveDate}}|{{saveTime12}}|{{saveTime24}}|{{link}}|{{author}}|{{source}}|{{summary}}|{{content}}",
      );

      const expectedDate = new Date().toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      const expectedSaveDate = callMoment().format("YYYY-MM-DD");
      const expectedSaveTime12 = callMoment().format("hh:mm A");
      const expectedSaveTime24 = callMoment().format("HH:mm");
      expect(out).toContain(`T|${expectedDate}|`);
      expect(out).toContain(new Date(item.pubDate).toISOString());
      expect(out).toContain(
        `${expectedSaveDate}|${expectedSaveTime12}|${expectedSaveTime24}|`,
      );
      expect(out).toContain("https://example.com/a|A|F|S|C");

      h.cleanup();
    });

    it("expands the remaining saved-template metadata and date placeholders", () => {
      const h = createWebViewerIntegrationHarness();
      const integration = h.integration as unknown as {
        applyTemplate: (item: FeedItem, template: string) => string;
      };
      const pubDate = new Date("2024-02-03T12:00:00Z");
      const firstSeenDate = new Date("2024-02-04T12:00:00Z");
      const item = buildFeedItem({
        guid: "page-guid",
        feedTitle: "Web viewer",
        pubDate: pubDate.toISOString(),
        firstSeenMs: firstSeenDate.getTime(),
        tags: [{ name: "Science", color: "#fff" }],
      });

      const out = integration.applyTemplate.bind(h.integration)(
        item,
        "{{feedTitle}}|{{guid}}|{{tags}}|{{dateShort}}|{{firstSeen}}|{{firstSeenISO}}|{{date:YYYY}}",
      );

      expect(out).toBe(
        [
          "Web viewer",
          "page-guid",
          "Science, Saved",
          callMoment(pubDate).format("YYYY-MM-DD"),
          firstSeenDate.toLocaleDateString(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric",
          }),
          callMoment(firstSeenDate).format("YYYY-MM-DD"),
          callMoment(pubDate).format("YYYY"),
        ].join("|"),
      );

      h.cleanup();
    });

    it("preserves dollar replacement sequences in metadata placeholders", () => {
      const h = createWebViewerIntegrationHarness();
      const integration = h.integration as unknown as {
        applyTemplate: (item: FeedItem, template: string) => string;
      };
      const item = buildFeedItem({
        title: "Price $$100, and $& too",
        author: "Ann $' Lee",
        feedTitle: "Research $` Quarterly",
        description: "BODY",
      });

      const out = integration.applyTemplate.bind(h.integration)(
        item,
        "{{title}} | {{author}} | {{source}} | {{content}}",
      );

      expect(out).toBe(
        "Price $$100, and $& too | Ann $' Lee | Research $` Quarterly | BODY",
      );
      h.cleanup();
    });

    it("preserves dollar replacement sequences in frontmatter metadata", () => {
      const h = createWebViewerIntegrationHarness({
        settings: {
          frontmatterTemplate: [
            "---",
            'title: "{{title}}"',
            'author: "{{author}}"',
            'feedTitle: "{{feedTitle}}"',
            "---",
          ].join("\n"),
        },
      });
      const integration = h.integration as unknown as {
        generateFrontmatter: (item: FeedItem) => string;
      };
      const item = buildFeedItem({
        title: "Price $$100, and $& too",
        author: "Ann $' Lee",
        feedTitle: "Research $` Quarterly",
      });

      const out = integration.generateFrontmatter.bind(h.integration)(item);

      expect(out).toContain('title: "Price $$100, and $& too"');
      expect(out).toContain(`author: "Ann $' Lee"`);
      expect(out).toContain('feedTitle: "Research $` Quarterly"');
      h.cleanup();
    });

    it("generateFrontmatter adds saved tag and uses pubDate fallbacks", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

      const h = createWebViewerIntegrationHarness({
        settings: {
          addSavedTag: true,
          frontmatterTemplate: `---
title: "{{title}}"
date: "{{date}}"
saveDate: "{{saveDate}}"
saveTime12: "{{saveTime12}}"
saveTime24: "{{saveTime24}}"
iso: "{{isoDateTime}}"
tags: [{{tags}}]
guid: "{{guid}}"
---
`,
        },
      });
      const integration = h.integration as unknown as {
        generateFrontmatter: (item: FeedItem) => string;
      };
      const generateFrontmatter = integration.generateFrontmatter.bind(
        h.integration,
      );

      const item = buildFeedItem({
        title: "My Article",
        guid: "g1",
        link: "https://example.com/g1",
        author: "",
        feedTitle: "",
        tags: [],
        pubDate: "not-a-date",
      });

      const expectedSaveDate = callMoment().format("YYYY-MM-DD");
      const expectedSaveTime12 = callMoment().format("hh:mm A");
      const expectedSaveTime24 = callMoment().format("HH:mm");

      const out = generateFrontmatter(item);
      expect(out).toContain('title: "My Article"');
      expect(out).toContain(`saveDate: "${expectedSaveDate}"`);
      expect(out).toContain(`saveTime12: "${expectedSaveTime12}"`);
      expect(out).toContain(`saveTime24: "${expectedSaveTime24}"`);
      expect(out).toContain("tags: [Saved]");
      expect(out).toContain('guid: "g1"');
      expect(out).toContain(new Date().toISOString());

      h.cleanup();
    });

    it("resolves a pubDate that fails Date.parse cleanly instead of silently using the save time (#303)", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

      const h = createWebViewerIntegrationHarness({
        settings: {
          frontmatterTemplate: `---
date: "{{date}}"
isoDate: "{{isoDate}}"
---`,
        },
      });
      const integration = h.integration as unknown as {
        generateFrontmatter: (item: FeedItem) => string;
      };
      const generateFrontmatter = integration.generateFrontmatter.bind(
        h.integration,
      );

      // CST = UTC-6, so 09:00 CST is 15:00 UTC. Some engines fail to parse
      // the obsolete named zone via Date.parse() and produce NaN;
      // getPubDateMs normalizes it to an explicit offset first.
      const item = buildFeedItem({
        title: "Zoned Date",
        pubDate: "Fri, 06 May 1983 09:00:00 CST",
      });

      const out = generateFrontmatter(item);
      expect(out).toContain(
        `date: "${formatLongDate(new Date("1983-05-06T15:00:00Z"))}"`,
      );
      expect(out).toContain('isoDate: "1983-05-06T15:00:00.000Z"');

      h.cleanup();
    });

    it("falls back to firstSeenMs (not the save time) when pubDate is unparseable, a first-seen timestamp exists, and useFirstSeenDateFallback is enabled (#303)", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

      const h = createWebViewerIntegrationHarness({
        settings: {
          frontmatterTemplate: `---
date: "{{date}}"
isoDate: "{{isoDate}}"
---`,
        },
        useFirstSeenDateFallback: true,
      });
      const integration = h.integration as unknown as {
        generateFrontmatter: (item: FeedItem) => string;
      };
      const generateFrontmatter = integration.generateFrontmatter.bind(
        h.integration,
      );

      const item = buildFeedItem({
        title: "First Seen Fallback",
        pubDate: "not-a-date",
        firstSeenMs: Date.parse("2024-05-01T12:00:00Z"),
      });

      const out = generateFrontmatter(item);
      expect(out).toContain(
        `date: "${formatLongDate(new Date("2024-05-01T12:00:00Z"))}"`,
      );
      expect(out).toContain('isoDate: "2024-05-01T12:00:00.000Z"');

      h.cleanup();
    });

    it("does not substitute firstSeenMs for the frontmatter date when useFirstSeenDateFallback is disabled (default) (#303)", () => {
      const now = new Date("2026-03-31T12:00:00Z");
      vi.useFakeTimers();
      vi.setSystemTime(now);

      const h = createWebViewerIntegrationHarness({
        settings: {
          frontmatterTemplate: `---
isoDate: "{{isoDate}}"
---`,
        },
      });
      const integration = h.integration as unknown as {
        generateFrontmatter: (item: FeedItem) => string;
      };
      const generateFrontmatter = integration.generateFrontmatter.bind(
        h.integration,
      );

      const item = buildFeedItem({
        title: "No Fallback",
        pubDate: "not-a-date",
        firstSeenMs: Date.parse("2024-05-01T12:00:00Z"),
      });

      const out = generateFrontmatter(item);
      expect(out).toContain(`isoDate: "${now.toISOString()}"`);

      h.cleanup();
    });

    it("saves into an existing folder whose name differs only in case", async () => {
      vi.spyOn(console, "debug").mockImplementation(() => {});
      const h = createWebViewerIntegrationHarness();
      await h.app.vault.createFolder("RSS Articles");
      const item = buildFeedItem({ title: "Case Variant" });

      const integration = h.integration as unknown as {
        saveArticle: (
          item: FeedItem,
          folder: string,
          template: string,
          includeFrontmatter: boolean,
        ) => Promise<{ path: string } | null>;
      };
      const file = await integration.saveArticle.bind(h.integration)(
        item,
        "rss articles",
        "{{title}}",
        false,
      );

      expect(file?.path).toBe("RSS Articles/Case Variant.md");

      h.cleanup();
    });

    it("ensureFolderExists creates folder only when missing", async () => {
      const h = createWebViewerIntegrationHarness();
      const integration = h.integration as unknown as {
        ensureFolderExists: (path: string) => Promise<void>;
      };
      const ensureFolderExists = integration.ensureFolderExists.bind(
        h.integration,
      );

      const createFolderSpy = vi.spyOn(h.app.vault, "createFolder");
      await ensureFolderExists("");
      expect(createFolderSpy).not.toHaveBeenCalled();

      await h.app.vault.createFolder("exists");
      createFolderSpy.mockClear();
      await ensureFolderExists("exists");
      expect(createFolderSpy).not.toHaveBeenCalled();

      await ensureFolderExists("missing");
      expect(createFolderSpy).toHaveBeenCalledWith("missing");

      h.cleanup();
    });
  });
});

describe("WebViewerIntegration.{{image}} template variable parity", () => {
  it("replaces {{image}} in template with empty string when no image present", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

    const h = createWebViewerIntegrationHarness();
    const integration = h.integration as unknown as {
      applyTemplate: (
        item: {
          title: string;
          link: string;
          author?: string;
          feedTitle: string;
          summary?: string;
          description?: string;
          pubDate: string;
        },
        template: string,
      ) => string;
    };
    const applyTemplate = integration.applyTemplate.bind(h.integration);

    const item = buildFeedItem({
      title: "No Image",
      link: "https://example.com",
      description: "<p>content</p>",
      pubDate: new Date("2026-01-02T03:04:05Z").toISOString(),
    });

    const out = applyTemplate(item, "cover: {{image}}");
    expect(out).toBe("cover: ");

    h.cleanup();
  });

  it("replaces {{image}} in frontmatter with item.image when present", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-31T12:00:00Z"));

    const imageUrl = "https://example.com/image.jpg";
    const h = createWebViewerIntegrationHarness({
      settings: {
        frontmatterTemplate: `---
title: "{{title}}"
cover: "{{image}}"
---`,
      },
    });
    const integration = h.integration as unknown as {
      generateFrontmatter: (item: FeedItem) => string;
    };
    const generateFrontmatter = integration.generateFrontmatter.bind(
      h.integration,
    );

    const item = buildFeedItem({
      title: "With Image",
      link: "https://example.com",
      pubDate: new Date("2026-01-02T03:04:05Z").toISOString(),
      image: imageUrl,
    });

    const out = generateFrontmatter(item);
    expect(out).toContain(`cover: "${imageUrl}"`);

    h.cleanup();
  });
});
