// The app a gauntlet part drives (#2138): the vault window, the Settings window
// and the plugin's files on disk, so a check can compare the screen with what
// was saved. See docs/development/release-gauntlet.md.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { attachSettings, attachVault, settingsIsOpen } from "./gauntlet-ui.mjs";
import {
  METADATA_PATH,
  STORAGE_FOLDER,
  USER_STATE_PATH,
} from "./generate-fixture-vault.mjs";

const SETTINGS_PAGE = ".vertical-tab-content-container";
/** A dialog of the plugin; Settings itself is also drawn as a modal. */
export const DIALOG = ".modal:not(.mod-settings)";
export const SIDEBAR = ".rss-dashboard-sidebar";
export const MENU = ".menu";
const SAVE_TIMEOUT_MS = 15_000;
const POLL_MS = 150;

/** The dashboard card of a gauntlet article, by the end of its address. */
export function card(key) {
  return `.rss-dashboard-article-card[data-article-guid$="/${key}"]`;
}

export class App {
  constructor({ profile, vault, downloads }) {
    this.profile = profile;
    this.vaultDir = vault;
    this.downloads = downloads;
    mkdirSync(downloads, { recursive: true });
  }

  async attach() {
    this.window = await attachVault(this.profile);
    await this.window.waitFor(
      "the plugin to load",
      "Boolean(globalThis.app?.workspace?.layoutReady && app.plugins.plugins['rss-dashboard'])",
      60_000,
    );
    await this.window.useDesktopSize();
  }

  detach() {
    this.settings?.close();
    this.settings = undefined;
    this.window?.close();
    this.window = undefined;
  }

  // --- screen --------------------------------------------------------------

  /** Opens the dashboard from the ribbon. */
  async openDashboard() {
    await this.window.click("RSS Dashboard", {
      within: ".workspace-ribbon",
    });
    await this.window.waitFor(
      "the dashboard",
      `Boolean(document.querySelector('.workspace-leaf-content[data-type="rss-dashboard-view"][data-rss-ready]'))`,
    );
  }

  /** Opens one page of the plugin's settings from the dashboard's sidebar. */
  async openSettings(page) {
    this.settings?.close();
    await this.window.click("Settings", { within: SIDEBAR });
    this.settings = await attachSettings(this.profile);
    await this.settings.click(page, {
      within: SETTINGS_PAGE,
      selector: ".setting-item-name",
    });
    await this.settings.waitFor(
      `the ${page} settings`,
      // The titles of the pages above this one stay in the document, hidden.
      `[...document.querySelectorAll(".setting-page-title")].some((title) => title.offsetWidth > 0 && title.textContent === ${JSON.stringify(page)})`,
    );
    return this.settings;
  }

  /** Opens a page of Obsidian's own settings. */
  async openCoreSettings(page) {
    this.settings?.close();
    await this.window.key("Ctrl+,");
    this.settings = await attachSettings(this.profile);
    await this.settings.click(page, { selector: ".vertical-tab-nav-item" });
    return this.settings;
  }

  async closeSettings() {
    this.settings?.close();
    this.settings = undefined;
    if (await settingsIsOpen(this.profile)) {
      const settings = await attachSettings(this.profile);
      await settings.run("setTimeout(() => window.close(), 0)");
      settings.close();
    }
  }

  /** The window that shows a dialog now. Obsidian can use either one. */
  async dialogWindow() {
    const deadline = Date.now() + SAVE_TIMEOUT_MS;
    while (true) {
      for (const page of [this.settings, this.window]) {
        if (await page?.run(`Boolean(document.querySelector("${DIALOG}"))`))
          return page;
      }
      if (Date.now() > deadline) throw new Error("No dialog opened.");
      await sleep(POLL_MS);
    }
  }

  async dialogClosed(page) {
    await page.waitFor(
      "the dialog to close",
      `!document.querySelector("${DIALOG}")`,
      SAVE_TIMEOUT_MS,
    );
  }

  /** Opens a feed's menu in the sidebar and selects `item`. */
  async feedMenu(title, item) {
    await this.window.click(title, {
      within: SIDEBAR,
      selector: ".rss-dashboard-feed-name",
      button: "right",
    });
    await this.window.click(item, { within: MENU, selector: ".menu-item" });
  }

  async sidebarShows(title) {
    await this.window.waitFor(
      `"${title}" in the sidebar`,
      `[...document.querySelectorAll(".rss-dashboard-feed-name")].some((name) => name.textContent.trim() === ${JSON.stringify(title)})`,
    );
  }

  async cardShown(key, shown = true) {
    await this.window.waitFor(
      `article ${key} to be ${shown ? "shown" : "hidden"}`,
      `Boolean(document.querySelector(${JSON.stringify(card(key))})) === ${shown}`,
    );
  }

  /** Closes menus, dialogs and Settings, so a failed task does not stop the next. */
  async reset() {
    await this.closeSettings();
    for (let i = 0; i < 5; i += 1) await this.window.key("Escape");
  }

  // --- files ---------------------------------------------------------------

  file(relativePath) {
    return join(this.vaultDir, ...relativePath.split("/"));
  }

  readJson(relativePath) {
    return JSON.parse(readFileSync(this.file(relativePath), "utf8"));
  }

  data() {
    return this.readJson(METADATA_PATH);
  }

  feed(title) {
    return this.data().feeds.find((feed) => feed.title === title);
  }

  /** Every article's saved state, by `<feed id>:<guid>`. */
  states() {
    return this.readJson(USER_STATE_PATH).states;
  }

  /** The saved state of the article whose address ends in `key`. */
  state(key) {
    const found = Object.entries(this.states()).find(([id]) =>
      id.endsWith(`/${key}`),
    );
    return found?.[1] ?? {};
  }

  articles(feedId) {
    const path = `${STORAGE_FOLDER}/${feedId}.json`;
    return existsSync(this.file(path)) ? this.readJson(path).items : [];
  }

  /** Waits until `check` returns true. */
  async waitUntil(what, check, timeoutMs = SAVE_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (!(await check())) {
      if (Date.now() > deadline) {
        throw new Error(`Waited ${timeoutMs / 1000} s for ${what}.`);
      }
      await sleep(POLL_MS);
    }
  }

  /** Waits until `check` holds for the files. The plugin saves after a delay. */
  async saved(what, check) {
    await this.waitUntil(`the saved files to show ${what}`, () => {
      try {
        return check();
      } catch {
        // A file that is being written is read again.
        return false;
      }
    });
  }

  /** The first finished download, once its size stops changing. */
  async download() {
    const deadline = Date.now() + SAVE_TIMEOUT_MS;
    let size = -1;
    while (Date.now() < deadline) {
      const name = readdirSync(this.downloads).find(
        (entry) => !entry.endsWith(".crdownload"),
      );
      if (name) {
        const file = join(this.downloads, name);
        const now = statSync(file).size;
        if (now > 0 && now === size) return file;
        size = now;
      }
      await sleep(300);
    }
    throw new Error("No file was exported.");
  }
}
