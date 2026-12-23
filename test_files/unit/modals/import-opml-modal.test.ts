import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { ImportOpmlModal } from "../../../src/modals/import-opml-modal";
import { IMPORT_ANNOUNCEMENT_EVENT } from "../../../src/services/import-announcements";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type MockApp = obsidian.App;

interface TestPlugin {
  settings: typeof DEFAULT_SETTINGS;
  saveSettings: () => Promise<void>;
  getActiveDashboardView: () => Promise<null>;
  startBackgroundImport: () => void;
  ingestFeedsForBackgroundImport: (
    feeds: unknown[],
    options: { mode: string; folders?: unknown[] },
  ) => Promise<{
    addedCount: number;
    skippedCount: number;
    queuedFeeds: unknown[];
  }>;
}

interface TestModal {
  contentEl: HTMLElement;
  open: () => void;
  selectedFile: File | null;
  opmlContent: string | null;
  importMode: "update" | "overwrite";
  handleFileSelection: (file: File) => Promise<void>;
  executeImport: () => Promise<void>;
}

interface ModalElements {
  containerEl: HTMLElement;
}

function readFixture(name: string): string {
  const fixturePath = path.resolve(__dirname, "../../fixtures/opml", name);
  return readFileSync(fixturePath, "utf-8");
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function cloneSettings(): typeof DEFAULT_SETTINGS {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

function createMockApp(): MockApp {
  return new obsidian.App();
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  obsidian.Platform.isAndroidApp = false;
  obsidian.Platform.isIosApp = false;
  Object.defineProperty(window, "innerWidth", {
    value: 1400,
    configurable: true,
  });
  vi.restoreAllMocks();
});

describe("ImportOpmlModal", () => {
  it.each([
    ["Android", true, false, null],
    ["desktop", false, false, ".opml,.xml,.backup"],
    ["iOS", false, true, ".opml,.xml,.backup"],
  ])(
    "uses the right file picker filter on %s",
    (_platform, android, ios, expectedAccept) => {
      obsidian.Platform.isAndroidApp = android;
      obsidian.Platform.isIosApp = ios;
      const app = createMockApp();
      const plugin: TestPlugin = {
        settings: cloneSettings(),
        saveSettings: vi.fn(async () => {}),
        getActiveDashboardView: vi.fn(async () => null),
        startBackgroundImport: vi.fn(),
      } as unknown as TestPlugin;
      const modal = new ImportOpmlModal(
        app,
        plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
      );
      modal.open();
      modal.contentEl
        .querySelector<HTMLButtonElement>(".import-file-button")!
        .click();

      expect(
        document.body
          .querySelector<HTMLInputElement>('input[type="file"]')
          ?.getAttribute("accept"),
      ).toBe(expectedAccept);
    },
  );

  it("rejects unsupported file extensions after selection", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    modal.open();

    await (modal as unknown as TestModal).handleFileSelection(
      new File(["not an OPML file"], "notes.txt"),
    );

    expect(
      document.querySelector(".import-error-message")?.textContent,
    ).toContain("valid OPML or XML file");
    expect(
      modal.contentEl.querySelector<HTMLButtonElement>(
        "button.rss-dashboard-primary-button",
      )?.disabled,
    ).toBe(true);
  });

  it("keeps the original file, preview, mode, and action reading order", () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const content = (modal as unknown as TestModal).contentEl;
    const children = Array.from(content.children);
    const file = content.querySelector(".import-file-selector")!;
    const error = content.querySelector(".import-error-container")!;
    const preview = content.querySelector(".import-preview-container")!;
    const mode = content.querySelector(".import-mode-selector")!;
    const actions = content.querySelector(".rss-dashboard-modal-buttons")!;

    expect(children.indexOf(file)).toBeLessThan(children.indexOf(error));
    expect(children.indexOf(error)).toBeLessThan(children.indexOf(preview));
    expect(children.indexOf(preview)).toBeLessThan(children.indexOf(mode));
    expect(children.indexOf(mode)).toBeLessThan(children.indexOf(actions));
  });

  it("displays <None> instead of the literal Uncategorized bucket name for feeds with no category", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const uncategorizedOpml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Uncategorized fixture</title></head>
  <body>
    <outline
      text="No Folder Feed"
      title="No Folder Feed"
      type="rss"
      xmlUrl="https://example.com/no-folder.xml"
    />
  </body>
</opml>`;
    const file = new File([uncategorizedOpml], "uncategorized.opml", {
      type: "text/xml",
    });
    await (modal as unknown as TestModal).handleFileSelection(file);

    const content = (modal as unknown as TestModal).contentEl;
    const folderNameText = content.querySelector<HTMLElement>(
      ".import-preview-name-text",
    );
    expect(folderNameText?.textContent).toBe("<None>");
    expect(folderNameText?.textContent).not.toContain("Uncategorized");
  });

  it("shows a validation error for invalid XML and keeps import disabled", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const file = new File([readFixture("invalid.opml")], "invalid.opml", {
      type: "text/xml",
    });

    await (modal as unknown as TestModal).handleFileSelection(file);

    const errorMessage = document.querySelector(
      ".import-error-message",
    ) as HTMLDivElement;
    expect(errorMessage?.textContent).toContain("invalid XML");

    const importBtn = (modal as unknown as TestModal).contentEl.querySelector(
      "button.rss-dashboard-primary-button",
    ) as HTMLButtonElement;
    expect(importBtn.disabled).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(0);
  });

  it("shows a validation error for missing OPML structure and keeps import disabled", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const file = new File([""], "empty.opml", { type: "text/xml" });
    await (modal as unknown as TestModal).handleFileSelection(file);

    const errorMessage = document.querySelector(
      ".import-error-message",
    ) as HTMLDivElement;
    expect(errorMessage?.textContent?.length).toBeGreaterThan(0);

    const importBtn = (modal as unknown as TestModal).contentEl.querySelector(
      "button.rss-dashboard-primary-button",
    ) as HTMLButtonElement;
    expect(importBtn.disabled).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(0);
  });

  it("presents an existing feed as unavailable in update mode", async () => {
    const app = createMockApp();
    const settings = cloneSettings();
    settings.feeds = [
      {
        title: "Existing",
        url: "https://example.com/feed.xml",
        folder: "Tech",
        items: [],
        lastUpdated: 0,
      },
    ];
    const plugin: TestPlugin = {
      settings,
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([readFixture("single-feed.opml")], "single-feed.opml", {
        type: "text/xml",
      }),
    );

    const row = modal.contentEl.querySelector<HTMLElement>(
      ".import-preview-row--feed.is-duplicate",
    )!;
    const checkbox = row.querySelector<HTMLInputElement>(
      ".import-preview-checkbox",
    )!;
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(false);
    expect(row.getAttribute("aria-label")).toBe(
      "Already exists — unavailable in Update mode.",
    );
    expect(row.hasAttribute("title")).toBe(false);
  });

  it("imports a valid OPML file in update mode and persists once", async () => {
    const app = createMockApp();
    const settings = cloneSettings();
    settings.feeds = [
      {
        title: "Existing",
        url: "https://example.com/existing.xml",
        folder: "Tech",
        items: [],
        lastUpdated: 0,
      },
    ];

    const plugin: TestPlugin = {
      settings,
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;

    const logSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const file = new File(
      [readFixture("single-feed.opml")],
      "single-feed.opml",
      {
        type: "text/xml",
      },
    );

    await (modal as unknown as TestModal).handleFileSelection(file);

    const importBtn = (modal as unknown as TestModal).contentEl.querySelector(
      "button.rss-dashboard-primary-button",
    ) as HTMLButtonElement;
    expect(importBtn.disabled).toBe(false);

    importBtn.click();
    await vi.waitFor(() => {
      expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledTimes(1);
    });

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          url: "https://example.com/feed.xml",
        }),
      ],
      expect.objectContaining({ mode: "update", globalOperation: true }),
    );
    expect(logSpy.mock.calls.some((c) => c[0] === "[Stub Notice]")).toBe(true);
    expect((modal as unknown as ModalElements).containerEl.isConnected).toBe(
      false,
    );
  });

  it("dismisses the overwrite warning and importer after confirming", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([readFixture("single-feed.opml")], "single-feed.opml", {
        type: "text/xml",
      }),
    );

    const modeOptions = modal.contentEl.querySelectorAll<HTMLElement>(
      ".import-mode-option",
    );
    modeOptions[1].click();
    modal.contentEl
      .querySelector<HTMLButtonElement>("button.rss-dashboard-primary-button")!
      .click();
    document
      .querySelector<HTMLButtonElement>(".rss-dashboard-danger-button")!
      .click();

    await vi.waitFor(() => {
      expect((modal as unknown as ModalElements).containerEl.isConnected).toBe(
        false,
      );
      expect(document.querySelector(".rss-dashboard-confirm-modal")).toBeNull();
    });
  });

  it("calls the optional callback after a successful import starts", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;
    const onImportStarted = vi.fn();

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
      onImportStarted,
    );
    (modal as unknown as TestModal).open();

    const file = new File(
      [readFixture("single-feed.opml")],
      "single-feed.opml",
      {
        type: "text/xml",
      },
    );

    await (modal as unknown as TestModal).handleFileSelection(file);
    await (modal as unknown as TestModal).executeImport();
    await flushPromises();

    expect(onImportStarted).toHaveBeenCalledTimes(1);
  });

  it("calls the optional callback when update mode finds no new feeds", async () => {
    const app = createMockApp();
    const trigger = vi.spyOn(app.workspace, "trigger");
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 0,
        skippedCount: 1,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;
    const onImportStarted = vi.fn();

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
      onImportStarted,
    );
    (modal as unknown as TestModal).open();

    const file = new File(
      [readFixture("single-feed.opml")],
      "single-feed.opml",
      {
        type: "text/xml",
      },
    );

    await (modal as unknown as TestModal).handleFileSelection(file);
    await (modal as unknown as TestModal).executeImport();
    await flushPromises();

    expect(onImportStarted).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith(
      IMPORT_ANNOUNCEMENT_EVENT,
      "No new feeds found in the OPML file.",
    );
  });

  it("parses nested folders and imports derived folders", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const file = new File(
      [readFixture("nested-folders.opml")],
      "nested-folders.opml",
      {
        type: "text/xml",
      },
    );

    await (modal as unknown as TestModal).handleFileSelection(file);
    await (modal as unknown as TestModal).executeImport();
    await flushPromises();

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledWith(
      expect.any(Array),
      {
        mode: "update",
        globalOperation: true,
        folders: expect.arrayContaining([
          expect.objectContaining({ name: "Tech" }),
        ]) as unknown as { name: string }[],
      } as unknown as object,
    );
  });

  it("refuses a prepared OPML import when storage becomes blocked", async () => {
    const app = createMockApp();
    const plugin = {
      settings: cloneSettings(),
      isStorageWriteBlocked: false,
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      ingestFeedsForBackgroundImport: vi.fn(),
    };
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    ) as unknown as TestModal;
    modal.open();
    await modal.handleFileSelection(
      new File([readFixture("nested-folders.opml")], "nested-folders.opml"),
    );
    plugin.isStorageWriteBlocked = true;
    await modal.executeImport();
    expect(plugin.ingestFeedsForBackgroundImport).not.toHaveBeenCalled();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("uses overwrite mode when replacing feeds", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;

    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();

    const file = new File(
      [readFixture("single-feed.opml")],
      "single-feed.opml",
      {
        type: "text/xml",
      },
    );

    await (modal as unknown as TestModal).handleFileSelection(file);
    (modal as unknown as { importMode: "update" | "overwrite" }).importMode =
      "overwrite";
    await (modal as unknown as TestModal).executeImport();
    await flushPromises();

    expect(plugin.ingestFeedsForBackgroundImport).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ mode: "overwrite" }),
    );
  });

  it("preserves preview scroll position when changing a feed selection", async () => {
    const app = createMockApp();
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 1,
        skippedCount: 0,
        queuedFeeds: [],
      })),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([readFixture("nested-folders.opml")], "nested-folders.opml", {
        type: "text/xml",
      }),
    );

    const before = document.querySelector<HTMLDivElement>(
      ".import-preview-list",
    )!;
    before.scrollTop = 72;
    const checkbox = document.querySelector<HTMLInputElement>(
      ".import-preview-row--feed .import-preview-checkbox",
    )!;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));

    const after = document.querySelector<HTMLDivElement>(
      ".import-preview-list",
    )!;
    expect(after).toBe(before);
    expect(after.scrollTop).toBe(72);

    const folderCheckbox = document.querySelector<HTMLInputElement>(
      ".import-preview-row--folder .import-preview-checkbox",
    )!;
    folderCheckbox.checked = false;
    folderCheckbox.dispatchEvent(new Event("change"));

    expect(document.querySelector(".import-preview-list")).toBe(before);
    expect(before.scrollTop).toBe(72);
  });

  it("closes modal without showing success notice when import is refused", async () => {
    const app = createMockApp();
    const noticeSpy = vi.spyOn(obsidian, "Notice");
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
      ingestFeedsForBackgroundImport: vi.fn(async () => ({
        addedCount: 0,
        skippedCount: 0,
        queuedFeeds: [],
        refused: true,
      })),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(
      app,
      plugin as unknown as ConstructorParameters<typeof ImportOpmlModal>[1],
    );
    const closeSpy = vi.spyOn(modal, "close");
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([readFixture("nested-folders.opml")], "nested-folders.opml", {
        type: "text/xml",
      }),
    );
    await (modal as unknown as TestModal).executeImport();
    await flushPromises();

    expect(closeSpy).toHaveBeenCalled();
    expect(noticeSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("Articles will be fetched in the background"),
    );
  });

  it.each([
    ["folder", "Rename folder News", "Clear folder name"],
    ["feed", "Rename feed Feed One", "Clear feed title"],
  ])(
    "keeps the %s rename editor alive when focus moves to its clear button",
    async (_kind, renameLabel, clearLabel) => {
      const plugin = {
        settings: cloneSettings(),
        saveSettings: vi.fn(async () => {}),
        getActiveDashboardView: vi.fn(async () => null),
        startBackgroundImport: vi.fn(),
      } as unknown as ConstructorParameters<typeof ImportOpmlModal>[1];
      const modal = new ImportOpmlModal(createMockApp(), plugin);
      (modal as unknown as TestModal).open();
      const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>t</title></head><body>
  <outline text="News" title="News">
    <outline text="Feed One" title="Feed One" type="rss" xmlUrl="https://example.com/one.xml" />
  </outline>
</body></opml>`;
      await (modal as unknown as TestModal).handleFileSelection(
        new File([opml], "t.opml", { type: "text/xml" }),
      );
      const content = (modal as unknown as TestModal).contentEl;
      document.body.appendChild(content);

      content
        .querySelector<HTMLElement>(`[aria-label="${renameLabel}"]`)!
        .click();
      const input = content.querySelector<HTMLInputElement>(
        ".import-preview-edit-input",
      )!;
      const clearBtn = content.querySelector<HTMLButtonElement>(
        `[aria-label="${clearLabel}"]`,
      )!;
      input.focus();
      clearBtn.focus();

      expect(input.isConnected).toBe(true);
      expect(clearBtn.isConnected).toBe(true);

      clearBtn.click();
      expect(input.value).toBe("");
      expect(document.activeElement).toBe(input);
    },
  );

  it.each([
    ["folder", "Rename folder News", "Clear folder name"],
    ["feed", "Rename feed Feed One", "Clear feed title"],
  ])(
    "commits the %s rename when focus leaves the editor for elsewhere",
    async (_kind, renameLabel, clearLabel) => {
      const plugin = {
        settings: cloneSettings(),
        saveSettings: vi.fn(async () => {}),
        getActiveDashboardView: vi.fn(async () => null),
        startBackgroundImport: vi.fn(),
      } as unknown as ConstructorParameters<typeof ImportOpmlModal>[1];
      const modal = new ImportOpmlModal(createMockApp(), plugin);
      (modal as unknown as TestModal).open();
      const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>t</title></head><body>
  <outline text="News" title="News">
    <outline text="Feed One" title="Feed One" type="rss" xmlUrl="https://example.com/one.xml" />
  </outline>
</body></opml>`;
      await (modal as unknown as TestModal).handleFileSelection(
        new File([opml], "t.opml", { type: "text/xml" }),
      );
      const content = (modal as unknown as TestModal).contentEl;
      document.body.appendChild(content);

      content
        .querySelector<HTMLElement>(`[aria-label="${renameLabel}"]`)!
        .click();
      const input = content.querySelector<HTMLInputElement>(
        ".import-preview-edit-input",
      )!;
      input.focus();
      input.blur();
      expect(input.isConnected).toBe(false);

      content
        .querySelector<HTMLElement>(`[aria-label="${renameLabel}"]`)!
        .click();
      const second = content.querySelector<HTMLInputElement>(
        ".import-preview-edit-input",
      )!;
      second.focus();
      content
        .querySelector<HTMLButtonElement>(`[aria-label="${clearLabel}"]`)!
        .focus();
      content
        .querySelector<HTMLButtonElement>(`[aria-label="${clearLabel}"]`)!
        .blur();
      expect(second.isConnected).toBe(false);
    },
  );
});

describe("ImportOpmlModal icon controls", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  async function openWithOpml(opml: string): Promise<HTMLElement> {
    const plugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as ConstructorParameters<typeof ImportOpmlModal>[1];
    const modal = new ImportOpmlModal(createMockApp(), plugin);
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([opml], "t.opml", { type: "text/xml" }),
    );
    const content = (modal as unknown as TestModal).contentEl;
    document.body.appendChild(content);
    return content;
  }

  const TREE_OPML = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>t</title></head><body>
  <outline text="News" title="News">
    <outline text="Feed One" title="Feed One" type="rss" xmlUrl="https://example.com/one.xml" />
  </outline>
  <outline text="Empty" title="Empty" />
</body></opml>`;

  function expectNativeButton(el: HTMLElement | null, name: string): void {
    expect(el).not.toBeNull();
    expect(el!.tagName).toBe("BUTTON");
    expect(el!.getAttribute("type")).toBe("button");
    expect(el!.getAttribute("aria-label")).toBe(name);
    expect(el!.hasAttribute("role")).toBe(false);
    expect(el!.hasAttribute("tabindex")).toBe(false);
  }

  it("renders the rename and collapse controls as native buttons", async () => {
    const content = await openWithOpml(TREE_OPML);

    expectNativeButton(
      content.querySelector<HTMLElement>('[aria-label="Rename folder News"]'),
      "Rename folder News",
    );
    expectNativeButton(
      content.querySelector<HTMLElement>('[aria-label="Rename feed Feed One"]'),
      "Rename feed Feed One",
    );
    expectNativeButton(
      content.querySelector<HTMLElement>('[aria-label="Collapse folder News"]'),
      "Collapse folder News",
    );
  });

  it("exposes import mode as a labeled native radio group with Update selected", async () => {
    const content = await openWithOpml(TREE_OPML);
    const group = content.querySelector("fieldset.import-mode-label");
    const radios = Array.from(
      content.querySelectorAll<HTMLInputElement>(
        '.import-mode-options input[type="radio"]',
      ),
    );

    expect(group?.querySelector("legend")?.textContent).toBe("Import mode:");
    expect(radios).toHaveLength(2);
    expect(radios.map((radio) => radio.value)).toEqual(["update", "overwrite"]);
    expect(radios.every((radio) => radio.name === radios[0]?.name)).toBe(true);
    expect(radios[0]?.checked).toBe(true);
    expect(radios[1]?.checked).toBe(false);
    expect(radios.every((radio) => Boolean(radio.labels?.length))).toBe(true);
  });

  it("associates folder and feed checkboxes with visible names and contextual row actions", async () => {
    const content = await openWithOpml(TREE_OPML);
    const folderRow = content.querySelector<HTMLElement>(
      '.import-preview-row--folder[data-folder-path="News"]',
    )!;
    const feedRow = content.querySelector<HTMLElement>(
      '.import-preview-row--feed[data-feed-url="https://example.com/one.xml"]',
    )!;
    const folderCheckbox = folderRow.querySelector<HTMLInputElement>(
      ".import-preview-checkbox",
    )!;
    const feedCheckbox = feedRow.querySelector<HTMLInputElement>(
      ".import-preview-checkbox",
    )!;

    expect(
      folderRow.querySelector(
        `#${folderCheckbox.getAttribute("aria-labelledby")}`,
      )?.textContent,
    ).toBe("News");
    expect(
      feedRow.querySelector(`#${feedCheckbox.getAttribute("aria-labelledby")}`)
        ?.textContent,
    ).toBe("Feed One");
    expect(
      folderRow.querySelector('[aria-label="Rename folder News"]'),
    ).not.toBeNull();
    expect(
      folderRow.querySelector('[aria-label="Collapse folder News"]'),
    ).not.toBeNull();
    expect(
      feedRow.querySelector('[aria-label="Rename feed Feed One"]'),
    ).not.toBeNull();
  });

  it("announces concise selection summaries after bulk selection actions", async () => {
    const app = createMockApp();
    const announced: string[] = [];
    (
      app.workspace as unknown as {
        on: (name: string, callback: (message: string) => void) => unknown;
      }
    ).on("rss-dashboard:import-announcement", (message: string) => {
      announced.push(message);
    });
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(app, plugin as never);
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([TREE_OPML], "tree.opml", { type: "text/xml" }),
    );
    const content = (modal as unknown as TestModal).contentEl;
    const selectionSummary = content.querySelector<HTMLElement>(
      ".import-selection-summary",
    );

    expect(selectionSummary?.getAttribute("aria-live")).toBeNull();
    expect(selectionSummary?.getAttribute("role")).toBeNull();

    content
      .querySelector<HTMLButtonElement>(".import-preview-toolbar button")!
      .click();

    expect(
      content.querySelector(".import-selection-summary")?.textContent,
    ).toBe("1 feed selected to import.");
    expect(announced).toEqual(["1 feed selected to import."]);
  });

  it("updates the inspectable selection summary without announcing each checkbox change", async () => {
    const app = createMockApp();
    const onAnnouncement = vi.fn();
    (
      app.workspace as unknown as {
        on: (name: string, callback: (...args: unknown[]) => void) => unknown;
      }
    ).on("rss-dashboard:import-announcement", onAnnouncement);
    const plugin: TestPlugin = {
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      startBackgroundImport: vi.fn(),
    } as unknown as TestPlugin;
    const modal = new ImportOpmlModal(app, plugin as never);
    (modal as unknown as TestModal).open();
    await (modal as unknown as TestModal).handleFileSelection(
      new File([TREE_OPML], "tree.opml", { type: "text/xml" }),
    );
    const content = (modal as unknown as TestModal).contentEl;
    const feedCheckbox = content.querySelector<HTMLInputElement>(
      ".import-preview-row--feed .import-preview-checkbox",
    )!;
    const selectionSummary = content.querySelector<HTMLElement>(
      ".import-selection-summary",
    );

    feedCheckbox.click();

    expect(selectionSummary?.textContent).toBe("0 feeds selected to import.");
    expect(onAnnouncement).not.toHaveBeenCalled();
  });

  it("collapses and expands a folder when its toggle is clicked", async () => {
    const content = await openWithOpml(TREE_OPML);

    content
      .querySelector<HTMLElement>('[aria-label="Collapse folder News"]')!
      .click();
    expect(content.querySelector(".import-preview-row--feed")).toBeNull();

    content
      .querySelector<HTMLElement>('[aria-label="Expand folder News"]')!
      .click();
    expect(content.querySelector(".import-preview-row--feed")).not.toBeNull();
  });

  it("renders the OPML cleaner link control as a native button that opens the cleaner", async () => {
    const open = vi.fn(() => ({}) as Window);
    vi.stubGlobal("activeWindow", Object.assign(window, { open }));
    const content = await openWithOpml("<not opml");
    const external = content.querySelector<HTMLElement>(
      '[aria-label="Open OPML cleaner in browser"]',
    );

    expectNativeButton(external, "Open OPML cleaner in browser");
    external!.click();
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining("http"),
      "_blank",
      "noopener,noreferrer",
    );
    vi.unstubAllGlobals();
  });
});
