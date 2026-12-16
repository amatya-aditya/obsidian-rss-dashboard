import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { StorageMigrationModal } from "../../../src/modals/storage-migration-modal";
import type RssDashboardPlugin from "../../../main";
import { MigrationBlockedError } from "../../../src/services/feed-storage-importer";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

interface TestPlugin {
  settings: {
    storageMode: string;
    storageMigrationDismissedUntil?: string;
    storageMigrationDeferralCount?: number;
  };
  saveSettings: () => Promise<void>;
  backupAndMigrateStorageToV2: () => Promise<void>;
  exportPortableDataBundle: () => Promise<void>;
}

function createPlugin(
  overrides: Partial<TestPlugin["settings"]> = {},
): TestPlugin {
  return {
    settings: { storageMode: "legacy-json", ...overrides },
    saveSettings: vi.fn(async () => {}),
    backupAndMigrateStorageToV2: vi.fn(async () => {}),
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

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

describe("StorageMigrationModal", () => {
  it("offers migration, export, and a session-only postponement", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    expect(findButton(modal, "Migrate")).toBeDefined();
    expect(findButton(modal, "Export")).toBeDefined();
    expect(findButton(modal, "Later this session")).toBeDefined();
    expect(findButton(modal, "Skip this version")).toBeUndefined();
    expect(findButton(modal, "Remind me later")).toBeUndefined();

    findButton(modal, "Later this session")?.click();
    await flushPromises();

    expect(plugin.settings.storageMigrationDismissedUntil).toBeUndefined();
    expect(plugin.settings.storageMigrationDeferralCount).toBeUndefined();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.backupAndMigrateStorageToV2).not.toHaveBeenCalled();
    expect(plugin.exportPortableDataBundle).not.toHaveBeenCalled();
  });

  it("explains what stays temporary and what migration or export carries", () => {
    const modal = openModal(createPlugin());
    const copy = modal.contentEl.textContent ?? "";
    expect(copy).toContain(
      "Legacy JSON storage is no longer writable in RSS Dashboard 3.0.",
    );
    expect(copy).toContain("articles remain readable");
    expect(copy).toContain(
      "read marks and playback progress are temporary until you migrate or export",
    );
    expect(copy).toContain("current read marks, playback progress");
    expect(copy).toContain("last-saved preferences");
    expect(copy).toContain(
      "Preference changes made during this session are discarded",
    );
  });

  it("names Shard storage v1 once in its read-only explanation", () => {
    const modal = openModal(createPlugin({ storageMode: "vault-shards" }));
    const copy = modal.contentEl.textContent ?? "";

    expect(copy).toContain(
      "Shard storage v1 is no longer writable in RSS Dashboard 3.0.",
    );
    expect(copy).not.toContain("Shard storage v1 storage");
  });

  it("scopes the modal so its button labels can wrap", () => {
    const modal = openModal(createPlugin());
    expect(
      modal.modalEl.classList.contains("rss-dashboard-storage-migration-modal"),
    ).toBe(true);
  });

  it("initially focuses the session-only postponement", () => {
    const modal = openModal(createPlugin());
    expect(activeDocument.activeElement).toBe(
      findButton(modal, "Later this session"),
    );
  });

  it("migrates on 'Migrate'", async () => {
    const plugin = createPlugin();
    const modal = openModal(plugin);

    findButton(modal, "Migrate")?.click();
    await flushPromises();

    expect(plugin.backupAndMigrateStorageToV2).toHaveBeenCalledTimes(1);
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
