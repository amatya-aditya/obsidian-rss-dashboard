import { afterEach, describe, expect, it, vi } from "vitest";
import { App, type MockApp, type PluginManifest } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import RssDashboardPlugin from "../../../main";
installObsidianDomPolyfills();

function createManifest(app: MockApp): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "3.0.0",
    minAppVersion: "1.13.4",
    author: "Test",
    description: "Test plugin",
    dir: `${app.vault.configDir}/plugins/rss-dashboard`,
  };
}

describe("command icons", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  // Obsidian's phone bottom bar shows a command by its icon alone.
  it("gives each command people put on the phone's bottom bar its own icon", async () => {
    const app = App.createMock();
    const plugin = new RssDashboardPlugin(app, createManifest(app));
    plugin.loadData = vi.fn().mockResolvedValue(null);
    plugin.saveData = vi.fn().mockResolvedValue(undefined);
    (app.vault as unknown as { on: unknown }).on = (name: string) => ({ name });
    const addCommand = vi.spyOn(plugin, "addCommand");

    await plugin.onload();

    const commands = addCommand.mock.calls.map(([command]) => command);
    const icon = (id: string) =>
      commands.find((command) => command.id === id)?.icon;
    expect({
      "open-dashboard": icon("open-dashboard"),
      "open-discover": icon("open-discover"),
      "refresh-feeds": icon("refresh-feeds"),
      "toggle-sidebar": icon("toggle-sidebar"),
    }).toEqual({
      "open-dashboard": "compass",
      "open-discover": "telescope",
      "refresh-feeds": "refresh-cw",
      "toggle-sidebar": "sidebar",
    });
    plugin.onunload();
  });
});
