import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { StorageMigrationModal } from "../../../src/modals/storage-migration-modal";
import type RssDashboardPlugin from "../../../main";
import { MigrationBlockedError } from "../../../src/services/feed-storage-importer";
import type { MigrationSource } from "../../../src/services/migration-destination";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

interface TestPlugin {
  settings: {
    storageMode: string;
  };
  getMigrationSource: () => MigrationSource | null;
  saveSettings: () => Promise<void>;
  backupAndMigrateStorageToV2: (folder?: string) => Promise<string | null>;
  exportPortableDataBundle: () => Promise<void>;
}

function createPlugin(
  overrides: Partial<TestPlugin["settings"]> = {},
  storageFolder = ".rss-dashboard-data/feeds",
): TestPlugin {
  const settings = { storageMode: "legacy-json", ...overrides };
  return {
    settings,
    getMigrationSource: () => ({
      mode: settings.storageMode as MigrationSource["mode"],
      storageFolder,
      metadataFolder: ".rss-dashboard-data",
      configDir: ".vault-config",
    }),
    saveSettings: vi.fn(async () => {}),
    backupAndMigrateStorageToV2: vi.fn(async () => "New folder"),
    exportPortableDataBundle: vi.fn(async () => {}),
  };
}

function openModal(plugin: TestPlugin): StorageMigrationModal {
  const modal = new StorageMigrationModal(
    new obsidian.App(),
    plugin as unknown as RssDashboardPlugin,
  );
  modal.open();
  return modal;
}

function findButton(
  modal: StorageMigrationModal,
  label: string,
): HTMLButtonElement | undefined {
  return Array.from(modal.contentEl.querySelectorAll("button")).find((button) =>
    button.textContent?.includes(label),
  );
}

function folderInput(modal: StorageMigrationModal): HTMLInputElement {
  const input = modal.contentEl.querySelector("input");
  if (!input) throw new Error("No destination folder input");
  return input;
}

function typeFolder(modal: StorageMigrationModal, folder: string): void {
  const input = folderInput(modal);
  input.value = folder;
  input.dispatchEvent(new Event("input"));
}

function noteText(modal: StorageMigrationModal): string {
  return modal.contentEl.querySelector("[role=status]")?.textContent ?? "";
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

describe("StorageMigrationModal", () => {
  it("brings the folder field into view once the keyboard has opened (#2210)", () => {
    vi.useFakeTimers();
    const input = folderInput(openModal(createPlugin()));
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;

    input.dispatchEvent(new FocusEvent("focus"));
    vi.advanceTimersByTime(300);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    vi.useRealTimers();
  });

  it("offers migration, export, and cancel", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    expect(findButton(modal, "Migrate")).toBeDefined();
    expect(findButton(modal, "Export")).toBeDefined();
    expect(findButton(modal, "Cancel")).toBeDefined();

    findButton(modal, "Cancel")?.click();
    await flushPromises();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.backupAndMigrateStorageToV2).not.toHaveBeenCalled();
    expect(plugin.exportPortableDataBundle).not.toHaveBeenCalled();
  });

  it("explains what stays temporary and what migration or export carries", () => {
    const modal = openModal(createPlugin());
    const copy = modal.contentEl.textContent ?? "";
    expect(copy).toContain(
      "Legacy JSON storage is read-only in RSS Dashboard 3.0.",
    );
    expect(copy).toContain("browse articles and play saved audio");
    expect(copy).toContain("Changes made during this session are not saved");
    expect(copy).toContain(
      "last saved read marks, playback position, and preferences",
    );
    expect(copy).toContain("from this session are discarded");
    expect(copy).toContain(
      "Preference changes made during this session are discarded",
    );
  });

  it("names Shard storage v1 once in its read-only explanation", () => {
    const modal = openModal(createPlugin({ storageMode: "vault-shards" }));
    const copy = modal.contentEl.textContent ?? "";

    expect(copy).toContain(
      "Shard storage v1 is read-only in RSS Dashboard 3.0.",
    );
    expect(copy).not.toContain("Shard storage v1 storage");
  });

  it("scopes the modal so its button labels can wrap", () => {
    const modal = openModal(createPlugin());
    expect(
      modal.modalEl.classList.contains("rss-dashboard-storage-migration-modal"),
    ).toBe(true);
  });

  it("initially focuses Cancel", () => {
    const modal = openModal(createPlugin());
    expect(activeDocument.activeElement).toBe(findButton(modal, "Cancel"));
  });

  it("migrates on 'Migrate'", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(plugin.backupAndMigrateStorageToV2).toHaveBeenCalledTimes(1);
  });

  it("shows the destination before it writes and migrates there", async () => {
    const plugin = createPlugin({}, "Feeds");
    const modal = openModal(plugin);

    expect(folderInput(modal).value).toBe("RSS Dashboard/Feed storage");
    expect(noteText(modal)).toBe("");

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(plugin.backupAndMigrateStorageToV2).toHaveBeenCalledWith(
      "RSS Dashboard/Feed storage",
    );
  });

  it("lets a vault in hidden storage choose the visible folder", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    expect(folderInput(modal).value).toBe(".rss-dashboard-data-v2");
    expect(noteText(modal)).toContain("sync tools skip");

    const useVisible = findButton(modal, "RSS Dashboard/Feed storage");
    useVisible?.click();
    expect(noteText(modal)).toBe("");
    expect(useVisible?.parentElement?.hidden).toBe(true);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(plugin.backupAndMigrateStorageToV2).toHaveBeenCalledWith(
      "RSS Dashboard/Feed storage",
    );
  });

  it("names the new folder in the success notice", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const plugin = createPlugin();
    plugin.backupAndMigrateStorageToV2 = vi.fn(async () => "My feeds");
    const modal = openModal(plugin);
    typeFolder(modal, "my feeds/");

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(
      debug.mock.calls.some(
        ([prefix, message]) =>
          prefix === "[Stub Notice]" && String(message).includes('"My feeds"'),
      ),
    ).toBe(true);
  });

  it("does not report success when nothing was migrated", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    const plugin = createPlugin();
    plugin.backupAndMigrateStorageToV2 = vi.fn(async () => null);
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(modal.contentEl.textContent).toContain("Nothing was migrated");
    expect(
      debug.mock.calls.some(([, message]) =>
        String(message).includes("Successfully"),
      ),
    ).toBe(false);
  });

  it("rejects an unusable folder without starting the migration", async () => {
    const plugin = createPlugin({ storageMode: "vault-shards" }, "Feeds");
    const modal = openModal(plugin);

    for (const folder of ["  ", "../outside", "feeds/new"]) {
      typeFolder(modal, folder);
      findButton(modal, "Migrate")?.click();
      await flushPromises();
      const alert = modal.contentEl.querySelector<HTMLElement>("[role=alert]");
      expect(alert?.hidden).toBe(false);
      expect(folderInput(modal).getAttribute("aria-invalid")).toBe("true");
    }
    typeFolder(modal, "Elsewhere");
    expect(folderInput(modal).hasAttribute("aria-invalid")).toBe(false);

    expect(plugin.backupAndMigrateStorageToV2).not.toHaveBeenCalled();
  });

  it("retries into another folder after a destination conflict", async () => {
    const plugin = createPlugin();
    const migrate = vi
      .fn<(folder?: string) => Promise<string | null>>()
      .mockRejectedValueOnce(new Error("already contains data"))
      .mockResolvedValueOnce("Empty folder");
    plugin.backupAndMigrateStorageToV2 = migrate;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();
    expect(folderInput(modal).disabled).toBe(false);

    typeFolder(modal, "Empty folder");
    findButton(modal, "Retry")?.click();
    await flushPromises();

    expect(migrate).toHaveBeenLastCalledWith("Empty folder");
  });

  it("exports readable data on 'Export'", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    findButton(modal, "Export")?.click();
    await flushPromises();

    expect(plugin.exportPortableDataBundle).toHaveBeenCalledTimes(1);
  });

  it("identifies unreadable feeds and keeps migration available to retry", async () => {
    const plugin = createPlugin();
    plugin.backupAndMigrateStorageToV2 = vi
      .fn()
      .mockRejectedValue(new MigrationBlockedError(["Feed one", "Feed two"]));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(modal.contentEl.textContent).toContain("Feed one, Feed two");
    expect(modal.contentEl.textContent).toContain("retry");
    expect(findButton(modal, "Export readable data")).toBeDefined();
    expect(findButton(modal, "Retry")).toBeDefined();
  });

  it("offers Retry and readable export after other migration errors", async () => {
    const plugin = createPlugin();
    plugin.backupAndMigrateStorageToV2 = vi
      .fn()
      .mockRejectedValue(new Error("destination is unavailable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(modal.contentEl.textContent).toContain("destination is unavailable");
    expect(findButton(modal, "Retry")).toBeDefined();
    expect(findButton(modal, "Export readable data")).toBeDefined();
  });
});
