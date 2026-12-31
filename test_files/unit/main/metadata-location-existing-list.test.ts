/**
 * Applying a metadata location that already holds another install's feed list,
 * with the real plugin and its files (#2399).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { type Feed } from "../../../src/types/types";
import { feed } from "./two-device-sync";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { renderStorageSettingsTab } from "../../../src/settings/tabs/storage-settings-tab";

const PLUGIN_DIR = "my-config/plugins/rss-dashboard";
const FOLDER = "rss-meta";

const filesOf = (app: App): Map<string, string> =>
  (app.vault as unknown as { filesOnDisk: Map<string, string> }).filesOnDisk;
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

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
  const pointer: { value: unknown } = { value: null };
  plugin.loadData = vi.fn(async () => structuredClone(pointer.value));
  plugin.saveData = vi.fn(async (data: unknown) => {
    pointer.value = structuredClone(data);
  });
  await plugin.loadSettings();
  if (folder) {
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = folder;
    plugin.settings.storageFolder = `${folder}/feeds`;
  }
  plugin.settings.feeds = feeds;
  await plugin.saveSettings();
  return { plugin, pointer };
}

describe("a metadata location that already has a feed list (#2399)", () => {
  let app: App;
  let current: Awaited<ReturnType<typeof install>>;
  let before: { files: Map<string, string>; pointer: unknown; json: string };

  const listedIn = (path: string): string[] =>
    (JSON.parse(filesOf(app).get(path) ?? "{}") as { feeds: Feed[] }).feeds.map(
      ({ title }) => title,
    );

  beforeEach(async () => {
    installObsidianDomPolyfills();
    vi.spyOn(console, "debug").mockImplementation(() => {});
    app = App.createMock();
    await install(app, [feed("old-1"), feed("old-2")], FOLDER);
    // Uninstalling takes the plugin's folder and leaves the vault folder.
    for (const path of [...filesOf(app).keys()]) {
      if (path.startsWith(PLUGIN_DIR)) filesOf(app).delete(path);
    }
    current = await install(app, [feed("new-1")]);
    before = {
      files: new Map(filesOf(app)),
      pointer: structuredClone(current.pointer.value),
      json: JSON.stringify(current.plugin.settings),
    };

    const container = document.body.appendChild(createDiv());
    renderStorageSettingsTab(container, current.plugin);
    const row = [...container.querySelectorAll(".setting-item")].find(
      (el) =>
        el.querySelector(".setting-item-name")?.textContent ===
        "Metadata data.json location",
    );
    const input = row?.querySelector("input");
    if (!row || !input) throw new Error("No metadata location row");
    input.value = FOLDER;
    input.dispatchEvent(new Event("input"));
    choose(container, "Apply metadata location");
    await flush();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  function choose(root: ParentNode, text: string): void {
    const button = [...root.querySelectorAll("button")].find(
      (el) => el.textContent === text,
    );
    if (!button) throw new Error(`No button ${text}`);
    button.click();
  }

  it("leaves both lists and the location in use alone when cancelled", async () => {
    choose(document, "Cancel");
    await flush();

    expect(filesOf(app)).toEqual(before.files);
    expect(current.pointer.value).toEqual(before.pointer);
    expect(JSON.stringify(current.plugin.settings)).toBe(before.json);

    // A later save still goes to the location in use.
    await current.plugin.saveSettings();
    expect(listedIn(`${FOLDER}/data.json`)).toEqual(["old-1", "old-2"]);
    expect(
      (current.pointer.value as { feeds: Feed[] }).feeds.map(
        ({ title }) => title,
      ),
    ).toEqual(["new-1"]);
  });

  it("replaces the list only after Replace", async () => {
    expect(filesOf(app)).toEqual(before.files);

    choose(document, "Replace");
    await flush();

    expect(listedIn(`${FOLDER}/data.json`)).toEqual(["new-1"]);
    expect(current.plugin.settings.metadataStorageFolder).toBe(FOLDER);
  });
});
