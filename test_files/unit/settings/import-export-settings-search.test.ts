import { describe, expect, it, vi } from "vitest";
import {
  createImportExportSettingsPage,
  writeImportExportSettingValue,
} from "../../../src/settings/import-export-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";

describe("Import/Export settings search", () => {
  it("exposes the three saved automatic backup toggles and excludes action rows", () => {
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
      "Back up data.json",
      "Back up feeds (feeds.opml)",
      "Back up user preferences",
    ]);
    const excludedStoredKeys: string[] = [];
    expect(toggles.map((row) => row.control?.key).sort()).toEqual(
      Object.keys(DEFAULT_SETTINGS.autoBackup)
        .filter((key) => !excludedStoredKeys.includes(key))
        .map((key) => "import-export." + key)
        .sort(),
    );
    expect(groups[1].items.every((row) => row.searchable === false)).toBe(true);
  });

  it.each(["backupDataJson", "backupOpml", "backupUserdata"] as const)(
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

    await writeImportExportSettingValue(
      plugin,
      "import-export.backupDataJson",
      true,
    );

    expect(state.settings.autoBackup.backupDataJson).toBe(false);
    expect(state.saveSettings).not.toHaveBeenCalled();
  });
});
