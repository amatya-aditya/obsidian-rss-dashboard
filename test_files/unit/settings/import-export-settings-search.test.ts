import { App, Setting } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import {
  createImportExportSettingsPage,
  writeImportExportSettingValue,
} from "../../../src/settings/import-export-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";

describe("Import/Export settings search", () => {
  it("exposes the saved automatic backup settings and excludes action rows", () => {
    const plugin = {
      settings: structuredClone(DEFAULT_SETTINGS),
      isStorageWriteBlocked: false,
      isReadOnlyStorage: false,
      isStagedArrivalReadOnly: false,
      stagedArrivalRecoveryIssues: [],
      retryStagedStorageRecovery: vi.fn(),
      saveSettings: vi.fn(),
    } as never;
    const page = createImportExportSettingsPage(plugin);
    const groups = page.items as {
      heading: string;
      items: {
        name: string;
        searchable?: boolean;
        control?: { key?: string };
      }[];
    }[];
    const backups = groups[0];
    expect(backups.heading).toBe("Automatic backups");
    const toggles = backups.items.filter((row) => row.searchable !== false);
    expect(toggles.map((row) => row.name)).toEqual([
      "Back up feed list",
      "Back up everything",
      "Backup folder",
    ]);
    // The folder row draws its own input, so it has no bound key.
    const excludedStoredKeys = ["folder"];
    expect(
      toggles.flatMap((row) => (row.control ? [row.control.key] : [])).sort(),
    ).toEqual(
      Object.keys(DEFAULT_SETTINGS.autoBackup)
        .filter((key) => !excludedStoredKeys.includes(key))
        .map((key) => "import-export." + key)
        .sort(),
    );
    expect(groups[1].items.every((row) => row.searchable === false)).toBe(true);
  });

  it.each(["feedList", "fullBackup"] as const)(
    "saves a changed %s toggle and leaves the others alone",
    async (key) => {
      const state = {
        settings: structuredClone(DEFAULT_SETTINGS),
        isStorageWriteBlocked: false,
        isReadOnlyStorage: false,
        saveSettings: vi.fn(async () => {}),
      };
      const before = { ...state.settings.autoBackup };

      await writeImportExportSettingValue(
        state as unknown as Parameters<typeof writeImportExportSettingValue>[0],
        `import-export.${key}`,
        !before[key],
      );

      expect(state.settings.autoBackup).toEqual({
        ...before,
        [key]: !before[key],
      });
      expect(state.saveSettings).toHaveBeenCalledOnce();
    },
  );

  it("saves the backup folder when the field is left, not on every key", () => {
    const state = {
      app: App.createMock(),
      settings: structuredClone(DEFAULT_SETTINGS),
      isStorageWriteBlocked: false,
      isReadOnlyStorage: false,
      saveSettings: vi.fn(async () => {}),
    };
    const page = createImportExportSettingsPage(state as never);
    const row = (
      page.items as { items: { name: string; render?: unknown }[] }[]
    )[0].items.find((item) => item.name === "Backup folder");
    const setting = new Setting(createDiv());
    (row?.render as (setting: Setting) => void)(setting);
    const input = setting.settingEl.querySelector("input");
    if (!input) throw new Error("no folder input");

    input.value = "/Archive/RSS/";
    input.dispatchEvent(new Event("input"));
    expect(state.saveSettings).not.toHaveBeenCalled();
    input.dispatchEvent(new Event("change"));
    expect(state.settings.autoBackup.folder).toBe("Archive/RSS");
    expect(input.value).toBe("Archive/RSS");
    expect(state.saveSettings).toHaveBeenCalledOnce();

    input.value = "";
    input.dispatchEvent(new Event("change"));
    expect(state.settings.autoBackup.folder).toBe("");
  });

  it("refuses a backup change if storage becomes blocked after the page opened", async () => {
    const state = {
      settings: structuredClone(DEFAULT_SETTINGS),
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
      saveSettings: vi.fn(),
    };
    const plugin = state as unknown as Parameters<
      typeof writeImportExportSettingValue
    >[0];

    await writeImportExportSettingValue(plugin, "import-export.feedList", true);

    expect(state.settings.autoBackup.feedList).toBe(false);
    expect(state.saveSettings).not.toHaveBeenCalled();
  });
});
