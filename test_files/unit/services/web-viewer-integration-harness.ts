import { App, TFile } from "obsidian";
import { vi } from "vitest";
import { WebViewerIntegration } from "../../../src/services/web-viewer-integration";
import { openWebViewerSaveModal } from "../../../src/modals/web-viewer-save-modal";
import type { ArticleSavingSettings, FeedItem } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

export interface WebViewerPluginStub {
  openWebpage?: (url: string, title: string) => Promise<void>;
  currentTitle?: string;
  currentUrl?: string;
  cleanedHtml?: string;
}

export interface WebViewerIntegrationHarnessOverrides {
  settings?: Partial<ArticleSavingSettings>;
  webViewerPlugin?: WebViewerPluginStub | null;
  webpageContainer?: HTMLElement | null;
  useFirstSeenDateFallback?: boolean;
}

export type TestWebViewerIntegration = WebViewerIntegration & {
  openInWebViewer(url: string, title: string): Promise<boolean>;
  addCustomSaveButton(): void;
  showSaveDialog(): void;
  saveArticle(
    item: FeedItem,
    folder: string,
    template: string,
    includeFrontmatter: boolean,
    filenamePattern?: string,
  ): Promise<TFile | null>;
  applyTemplate(item: FeedItem, template: string): string;
  generateFrontmatter(item: FeedItem): string;
  ensureFolderExists(path: string): Promise<void>;
};

function cloneDefaultSettings(): ArticleSavingSettings {
  return {
    addSavedTag: true,
    defaultFolder: "RSS articles/",
    defaultTemplate: "---\ntitle: {{title}}\n---\n\n{{content}}",
    includeFrontmatter: true,
    frontmatterTemplate: "",
    saveVersion: "fetched",
    fetchTimeout: 30_000,
    savedTemplates: [],
    globalDefaultTemplateId: undefined,
  };
}

export function buildFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  const pubDate =
    overrides.pubDate ?? new Date("2026-01-01T00:00:00Z").toISOString();
  return {
    guid: overrides.guid ?? "guid",
    title: overrides.title ?? "Title",
    link: overrides.link ?? "https://example.com",
    pubDate,
    description: overrides.description ?? "<p>desc</p>",
    summary: overrides.summary ?? "Summary",
    author: overrides.author ?? "Author",
    read: overrides.read ?? false,
    starred: overrides.starred ?? false,
    saved: overrides.saved ?? false,
    tags: overrides.tags ?? [],
    feedTitle: overrides.feedTitle ?? "Feed",
    feedUrl: overrides.feedUrl ?? "https://example.com/feed",
    coverImage: overrides.coverImage ?? "",
    image: overrides.image ?? "",
    firstSeenMs: overrides.firstSeenMs,
  };
}

export function createWebpageContainer(): HTMLElement {
  installObsidianDomPolyfills();
  return createDiv({ cls: "webpage-container" });
}

export function createWebViewerIntegrationHarness(
  overrides: WebViewerIntegrationHarnessOverrides = {},
): {
  app: App & { plugins: { plugins: Record<string, unknown> } };
  settings: ArticleSavingSettings;
  webViewerPlugin: WebViewerPluginStub | null;
  webpageContainer: HTMLElement | null;
  integration: TestWebViewerIntegration;
  getFile: (path: string) => TFile | null;
  cleanup: () => void;
} {
  installObsidianDomPolyfills();

  const webViewerPlugin: WebViewerPluginStub | null =
    overrides.webViewerPlugin === undefined
      ? {
          openWebpage: vi.fn(async () => {}),
          currentTitle: "Web Title",
          currentUrl: "https://example.com",
          cleanedHtml: "<p>clean</p>",
        }
      : overrides.webViewerPlugin;

  const plugins: Record<string, unknown> = webViewerPlugin
    ? { "webpage-html-export": webViewerPlugin }
    : {};
  const app = Object.assign(new App(), { plugins: { plugins } });

  const settings = cloneDefaultSettings();
  if (overrides.settings) {
    Object.assign(settings, overrides.settings);
  }

  const integration = new WebViewerIntegration(
    app,
    settings,
    () => overrides.useFirstSeenDateFallback ?? false,
    // The view layer supplies the dialog opener in production.
    openWebViewerSaveModal(app),
  );

  const createdContainer = overrides.webpageContainer === undefined;
  const webpageContainer =
    overrides.webpageContainer === undefined
      ? createWebpageContainer()
      : overrides.webpageContainer;

  if (createdContainer && webpageContainer) {
    activeDocument.body.appendChild(webpageContainer);
  }

  const cleanup = () => {
    if (createdContainer && webpageContainer) {
      webpageContainer.remove();
    }
  };

  return {
    app,
    settings,
    webViewerPlugin,
    webpageContainer,
    integration: integration as unknown as TestWebViewerIntegration,
    getFile: (path: string): TFile | null => {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile ? file : null;
    },
    cleanup,
  };
}
