/**
 * Importing a bundle whose metadata location already holds another install's
 * feed list, with the real plugin and its files (#2403).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { type Feed } from "../../../src/types/types";
import { feed } from "./two-device-sync";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const PLUGIN_DIR = "my-config/plugins/rss-dashboard";
const FOLDER = "rss-meta";

const filesOf = (app: App): Map<string, string> =>
  (app.vault as unknown as { filesOnDisk: Map<string, string> }).filesOnDisk;
const flush = () => new Promise((resolve) => setTimeout(resolve, 40));

const listedIn = (app: App, path: string): string[] =>
  (JSON.parse(filesOf(app).get(path) ?? "{}") as { feeds: Feed[] }).feeds.map(
    ({ title }) => title,
  );

/** An install with nothing in the plugin folder yet, over the given vault. */
async function install(app: App, feeds: Feed[], folder?: string) {
  const plugin = new RssDashboardPlugin(app, {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "3.0.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: PLUGIN_DIR,
  } as PluginManifest);
  let pointer: unknown = null;
  plugin.loadData = vi.fn(async () => structuredClone(pointer));
  plugin.saveData = vi.fn(async (data: unknown) => {
    pointer = structuredClone(data);
  });
  plugin.addStatusBarItem = () => createDiv();
  await plugin.loadSettings();
  if (folder) {
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = folder;
    plugin.settings.storageFolder = `${folder}/feeds`;
  }
  plugin.settings.feeds = feeds;
  await plugin.saveSettings();
  (
    plugin as unknown as { initializeSettingsBackedServices(): void }
  ).initializeSettingsBackedServices();
  return plugin;
}

function bundleFile(bundle: unknown): File {
  return {
    name: "bundle.json",
    text: async () => JSON.stringify(bundle),
  } as unknown as File;
}

const dialogText = (): string => document.body.textContent ?? "";

function choose(text: string): void {
  const button = [...document.querySelectorAll("button")].find(
    (el) => el.textContent === text,
  );
  if (!button) throw new Error(`No button ${text}`);
  button.click();
}

describe("an import that moves data.json to a folder with a feed list (#2403)", () => {
  let app: App;
  let bundles: { portable: unknown; settings: unknown };

  beforeEach(async () => {
    installObsidianDomPolyfills();
    vi.spyOn(console, "debug").mockImplementation(() => {});
    const source = await install(App.createMock(), [feed("backup-1")], FOLDER);
    bundles = {
      portable: structuredClone(source.getPortableDataBundle()),
      settings: structuredClone(source.getSettingsBundle()),
    };
    app = App.createMock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  /** Leaves an earlier install's list in the vault folder, then reinstalls. */
  async function reinstallOverOldList(): Promise<RssDashboardPlugin> {
    await install(app, [feed("old-1"), feed("old-2")], FOLDER);
    for (const path of [...filesOf(app).keys()]) {
      if (path.startsWith(PLUGIN_DIR)) filesOf(app).delete(path);
    }
    return install(app, [feed("new-1")]);
  }

  const importers = {
    portable: (plugin: RssDashboardPlugin) =>
      plugin.importPortableDataBundleFromFile(bundleFile(bundles.portable)),
    settings: (plugin: RssDashboardPlugin) =>
      plugin.importSettingsBundleFromFile(bundleFile(bundles.settings)),
  };

  it.each([
    ["portable", "Replace", ["backup-1"]],
    ["settings", "Overwrite", ["new-1"]],
  ] as const)(
    "names the list a %s bundle replaces before it is replaced",
    async (kind, confirmLabel, expected) => {
      const plugin = await reinstallOverOldList();
      const done = importers[kind](plugin);
      await flush();

      expect(dialogText()).toContain(
        "rss-meta already has a data.json with 2 feeds.",
      );
      expect(listedIn(app, `${FOLDER}/data.json`)).toEqual(["old-1", "old-2"]);

      choose(confirmLabel);
      expect(await done).toBe("committed");
      expect(listedIn(app, `${FOLDER}/data.json`)).toEqual(expected);
    },
  );

  it.each(["portable", "settings"] as const)(
    "changes nothing when a %s bundle import is cancelled",
    async (kind) => {
      const plugin = await reinstallOverOldList();
      const files = new Map(filesOf(app));
      const settings = JSON.stringify(plugin.settings);
      const done = importers[kind](plugin);
      await flush();

      choose("Cancel");
      expect(await done).toBe("canceled");
      expect(filesOf(app)).toEqual(files);
      expect(JSON.stringify(plugin.settings)).toBe(settings);
    },
  );

  it("says so when the data.json in the folder cannot be read", async () => {
    const plugin = await reinstallOverOldList();
    filesOf(app).set(`${FOLDER}/data.json`, "{ not json");
    const done = importers.portable(plugin);
    await flush();

    expect(dialogText()).toContain(
      "rss-meta already has a data.json that could not be read.",
    );
    choose("Cancel");
    await done;
  });

  it("names no other list when the folder has no data.json", async () => {
    const plugin = await install(app, [feed("new-1")]);
    const done = importers.portable(plugin);
    await flush();

    expect(dialogText()).toContain("data.json location changes");
    expect(dialogText()).not.toContain("already has");
    choose("Cancel");
    await done;
  });

  it("names no other list when the file spells the folder in use differently", async () => {
    const plugin = await install(app, [feed("new-1")], "RSS-Meta");
    const done = importers.portable(plugin);
    await flush();

    expect(dialogText()).not.toContain("already has");
    choose("Cancel");
    await done;
  });
});
