/**
 * A storage path under another config folder's plugin folder means this
 * device's plugin folder (#2028): at load, and in the import confirmation the
 * running plugin shows. A path the user chose is never touched.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { App, type PluginManifest } from "obsidian";

vi.mock("../../../src/modals/whats-new-modal", () => ({
  WhatsNewModal: class {
    open = vi.fn();
  },
}));

vi.mock("../../../src/modals/storage-migration-modal", () => ({
  StorageMigrationModal: class {
    open = vi.fn();
  },
}));

import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";

const PLUGIN_DIR = "plugins/rss-dashboard";
const OTHER = ".other-config/plugins/rss-dashboard";

interface VaultAdapterStub {
  write(path: string, content: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

interface PluginSeams {
  initializeSettingsBackedServices(): void;
  confirmImport(confirmation: unknown): Promise<string>;
  importExportService: {
    importSettingsBundleFromFile(file: File): Promise<unknown>;
  };
}

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  };
}

function savedSettings(
  overrides: Partial<RssDashboardSettings> = {},
): RssDashboardSettings {
  return {
    ...(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings),
    lastShownVersion: "2.7.0",
    storageMode: "vault-shards-v2",
    startupRefreshDelaySeconds: 3600,
    ...overrides,
  };
}

function pointer(folder: string): Record<string, unknown> {
  return {
    metadataStorageMode: "vault-location",
    metadataStorageFolder: folder,
    metadataStorageSchemaVersion: 2,
  };
}

describe("storage paths from another config folder (#2028)", () => {
  let app: App;
  let plugin: RssDashboardPlugin;
  let saveData: Mock<(data: unknown) => Promise<void>>;

  function adapter(): VaultAdapterStub {
    return app.vault.adapter as unknown as VaultAdapterStub;
  }

  function seams(): PluginSeams {
    return plugin as unknown as PluginSeams;
  }

  async function writeVaultSettings(
    folder: string,
    settings: RssDashboardSettings,
  ): Promise<void> {
    await adapter().mkdir(folder);
    await adapter().write(`${folder}/data.json`, JSON.stringify(settings));
    await adapter().write(
      `${folder}/user-state.json`,
      JSON.stringify({ version: 5, states: {} }),
    );
    await adapter().mkdir(settings.storageFolder);
  }

  function createPlugin(data: unknown): void {
    plugin = new RssDashboardPlugin(app, manifest());
    plugin.loadData = vi.fn(() =>
      Promise.resolve(JSON.parse(JSON.stringify(data))),
    );
    saveData = vi.fn(() => Promise.resolve());
    plugin.saveData = saveData;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "debug").mockImplementation(() => {});
    app = App.createMock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("at load", () => {
    it("reads the data from this device's plugin folder and writes no data.json", async () => {
      await writeVaultSettings(
        `${PLUGIN_DIR}/data`,
        savedSettings({
          ...pointer(`${OTHER}/data`),
          storageFolder: `${OTHER}/data/feeds`,
          refreshInterval: 45,
        } as Partial<RssDashboardSettings>),
      );
      createPlugin(pointer(`${OTHER}/data`));
      const writeSpy = vi.spyOn(adapter(), "write");

      await plugin.loadSettings();

      expect(plugin.settings.refreshInterval).toBe(45);
      expect(plugin.settings.metadataStorageFolder).toBe(`${PLUGIN_DIR}/data`);
      expect(plugin.settings.storageFolder).toBe(`${PLUGIN_DIR}/data/feeds`);
      expect(saveData).not.toHaveBeenCalled();
      expect(
        writeSpy.mock.calls.filter(([path]) =>
          String(path).endsWith("data.json"),
        ),
      ).toEqual([]);
    });

    it("never rewrites a vault folder the user chose that contains plugins/rss-dashboard", async () => {
      const chosen = "Notes/plugins/rss-dashboard";
      await writeVaultSettings(
        chosen,
        savedSettings({
          ...pointer(chosen),
          storageFolder: `${chosen}/feeds`,
        } as Partial<RssDashboardSettings>),
      );
      createPlugin(pointer(chosen));

      await plugin.loadSettings();

      expect(plugin.settings.metadataStorageFolder).toBe(chosen);
      expect(plugin.settings.storageFolder).toBe(`${chosen}/feeds`);
    });
  });

  describe("in the import confirmation the plugin shows", () => {
    it("treats a settings bundle's plugin-folder paths as this device's own, so no storage change is announced", async () => {
      await writeVaultSettings(
        `${PLUGIN_DIR}/data`,
        savedSettings({
          ...pointer(`${PLUGIN_DIR}/data`),
          storageFolder: `${PLUGIN_DIR}/data/feeds`,
        } as Partial<RssDashboardSettings>),
      );
      createPlugin(pointer(`${PLUGIN_DIR}/data`));
      await plugin.loadSettings();
      seams().initializeSettingsBackedServices();
      const confirm = vi
        .spyOn(seams(), "confirmImport")
        .mockResolvedValue("cancel");
      const {
        feeds: _feeds,
        folders: _folders,
        availableTags: _tags,
        ...settingsOnly
      } = plugin.settings;
      void _feeds;
      void _folders;
      void _tags;
      const bundle = {
        version: 1,
        exportedAt: 123,
        metadataStorageMode: "vault-location",
        metadataStorageFolder: `${OTHER}/data`,
        settings: {
          ...settingsOnly,
          storageFolder: `${OTHER}/data/feeds`,
          metadataStorageMode: "vault-location",
          metadataStorageFolder: `${OTHER}/data`,
        },
      };

      await seams().importExportService.importSettingsBundleFromFile(
        new File([JSON.stringify(bundle)], "settings.json", {
          type: "application/json",
        }),
      );

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ storageLocationChange: null }),
      );
    });
  });
});
