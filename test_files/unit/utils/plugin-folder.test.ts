import { describe, expect, it } from "vitest";
import {
  isInsidePluginFolder,
  resolveDevicePluginPath,
} from "../../../src/utils/plugin-folder";

const manifest = {
  id: "rss-dashboard",
  dir: ".obsidian/plugins/rss-dashboard",
};
const configDir = ".obsidian";
const OWN = ".obsidian/plugins/rss-dashboard";

describe("isInsidePluginFolder", () => {
  it("matches this device's plugin folder and anything inside it", () => {
    expect(isInsidePluginFolder(OWN, manifest, configDir)).toBe(true);
    expect(isInsidePluginFolder(`${OWN}/data/feeds`, manifest, configDir)).toBe(
      true,
    );
  });

  it("matches another config folder's plugin folder at the vault root", () => {
    expect(
      isInsidePluginFolder(
        ".obsidian-mobile/plugins/rss-dashboard/data",
        manifest,
        configDir,
      ),
    ).toBe(true);
  });

  it("does not match a vault folder that merely contains plugins/rss-dashboard", () => {
    expect(
      isInsidePluginFolder("Notes/plugins/rss-dashboard", manifest, configDir),
    ).toBe(false);
    expect(
      isInsidePluginFolder(
        "Notes/.obsidian/plugins/rss-dashboard/data",
        manifest,
        configDir,
      ),
    ).toBe(false);
    expect(
      isInsidePluginFolder("plugins/rss-dashboard", manifest, configDir),
    ).toBe(false);
  });

  it("does not match another plugin's folder or a longer name", () => {
    expect(
      isInsidePluginFolder(".obsidian/plugins/other", manifest, configDir),
    ).toBe(false);
    expect(
      isInsidePluginFolder(
        ".obsidian/plugins/rss-dashboard-extra",
        manifest,
        configDir,
      ),
    ).toBe(false);
  });
});

describe("resolveDevicePluginPath", () => {
  function resolve(path: string, ownDir = OWN, id = "rss-dashboard"): string {
    return resolveDevicePluginPath(path, ownDir, id);
  }

  it("maps another config folder's plugin folder to this device's", () => {
    expect(
      resolve(
        ".obsidian-mobile/plugins/rss-dashboard/data/feeds",
        ".config2/plugins/rss-dashboard",
      ),
    ).toBe(".config2/plugins/rss-dashboard/data/feeds");
  });

  it("maps the plugin folder itself", () => {
    expect(resolve(".obsidian-mobile/plugins/rss-dashboard")).toBe(OWN);
  });

  it("leaves this device's own path unchanged", () => {
    expect(resolve(`${OWN}/data`)).toBe(`${OWN}/data`);
  });

  it("never rewrites a path the user chose", () => {
    for (const path of [
      "Notes/plugins/rss-dashboard",
      "Notes/.obsidian/plugins/rss-dashboard/data",
      "rss-dashboard-data/feeds",
      ".obsidian/plugins/rss-dashboard-extra",
      "",
    ]) {
      expect(resolve(path)).toBe(path);
    }
  });

  it("matches the folder name without regard to case and keeps the rest", () => {
    expect(resolve(".Obsidian-Mobile/Plugins/RSS-Dashboard/Data")).toBe(
      `${OWN}/Data`,
    );
  });

  it("tolerates a trailing slash and a leading ./ or /", () => {
    for (const path of [
      ".obsidian-mobile/plugins/rss-dashboard/data/",
      "./.obsidian-mobile/plugins/rss-dashboard/data",
      "/.obsidian-mobile/plugins/rss-dashboard/data",
    ]) {
      expect(resolve(path)).toBe(`${OWN}/data`);
    }
  });

  it("takes the plugin id it is given, not the last segment of the plugin folder", () => {
    const custom = ".obsidian/plugins/renamed-folder";
    expect(
      resolve(".other/plugins/rss-dashboard/data", custom, "rss-dashboard"),
    ).toBe(`${custom}/data`);
    expect(resolve(".other/plugins/renamed-folder/data", custom)).toBe(
      ".other/plugins/renamed-folder/data",
    );
  });
});
