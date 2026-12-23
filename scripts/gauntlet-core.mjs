// Part 3 of the release gauntlet (#2138): core Obsidian features, used while the
// dashboard is open and a refresh runs. A failure here means that RSS Dashboard
// may break Obsidian for a user. See docs/development/release-gauntlet.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DIALOG, MENU } from "./gauntlet-app.mjs";
import { check } from "./gauntlet-tasks.mjs";

/** Long enough for one refresh to outlast the slowest check. */
const FEED_DELAY_MS = 25_000;
const EXPLORER = '.workspace-leaf-content[data-type="file-explorer"]';
const PROMPT = ".prompt";
const MANY_FOLDER = "many";
const MANY_NOTES = 80;
const UNIQUE_WORD = "gauntletsearchword";
/** Every dashboard and Reader shortcut letter, with spaces between. */
const TYPED = "m s f t c r o j k x space";

const entry = (path) =>
  `${EXPLORER} [data-path=${JSON.stringify(path)}]`.replaceAll('\\"', '"');

const canvas = (text) =>
  JSON.stringify({
    nodes: [
      { id: "card", type: "text", text, x: 0, y: 0, width: 400, height: 200 },
    ],
    edges: [],
  });

/** Adds the notes that the checks use to a vault that is not open yet. */
export function addCoreFiles(app) {
  const files = {
    // Deleted notes go to the vault's own folder, not the computer's bin.
    ".obsidian/app.json": JSON.stringify({ trashOption: "local" }),
    "typing.md": "",
    "drag-me.md": "Moved by the gauntlet.\n",
    "search-me.md": `This note holds ${UNIQUE_WORD}.\n`,
    "typing.canvas": canvas(""),
    "target/inside.md": "",
  };
  for (let n = 1; n <= MANY_NOTES; n += 1) {
    files[`${MANY_FOLDER}/note-${String(n).padStart(2, "0")}.md`] = "";
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(app.file(path)), { recursive: true });
    writeFileSync(app.file(path), content);
  }
}

/** A refresh is still saving for a moment after the last feed has answered. */
const refreshIdle = (app) =>
  app.waitUntil(
    "the refresh to finish",
    async () =>
      !(await app.window.run(
        "app.plugins.plugins['rss-dashboard'].feedOperationTracker.isRunning",
      )),
    60_000,
  );

/** Starts a refresh of all feeds unless one still runs. */
export async function keepRefreshing({ app, gauntlet }) {
  gauntlet.delayMs = FEED_DELAY_MS;
  if (gauntlet.pending > 0) return;
  await refreshIdle(app);
  gauntlet.round += 1;
  await app.window.run(
    `setTimeout(() => app.commands.executeCommandById("rss-dashboard:refresh-feeds"), 0)`,
  );
  await app.waitUntil("a refresh to start", () => gauntlet.pending > 0);
}

async function showExplorer(app) {
  const open = await app.window.run(
    `Boolean(document.querySelector('${EXPLORER}')?.getBoundingClientRect().width)`,
  );
  if (!open) {
    await app.window.clickSelector(".sidebar-toggle-button.mod-left");
  }
  await app.window.waitFor(
    "the file explorer",
    `document.querySelector('${EXPLORER}')?.getBoundingClientRect().width > 100`,
  );
}

async function explorerMenu(app, path, item) {
  await app.window.clickSelector(entry(path), "right");
  await app.window.click(item, { within: MENU, selector: ".menu-item" });
}

const activeFile = (app) =>
  app.window.run("app.workspace.getActiveFile()?.path ?? null");

async function openFromSwitcher(app, name, path) {
  await app.window.key("Ctrl+o");
  await app.window.waitFor(
    "the quick switcher",
    `Boolean(document.querySelector("${PROMPT} input"))`,
  );
  await app.window.type(name);
  await app.window.key("Enter");
  await app.waitUntil(
    `${path} to open`,
    async () => (await activeFile(app)) === path,
  );
}

/** The checks, in order. The last one turns the plugin off. */
export const CORE_CHECKS = [
  {
    name: "Create, rename, move and delete a note",
    async run({ app }) {
      await showExplorer(app);
      await app.window.click("New note", { within: EXPLORER });
      await app.waitUntil(
        "a new note",
        async () => (await activeFile(app)) === "Untitled.md",
      );
      await app.window.waitFor(
        "the cursor in the new note's title",
        "document.activeElement.classList.contains('inline-title')",
      );
      await app.window.run("document.execCommand('selectAll')");
      await app.window.type("Gauntlet note");
      await app.window.key("Enter");
      await app.saved("the new note", () =>
        existsSync(app.file("Gauntlet note.md")),
      );

      await explorerMenu(app, "Gauntlet note.md", "Rename...");
      await app.window.run("document.execCommand('selectAll')");
      await app.window.type("Renamed note");
      await app.window.key("Enter");
      await app.saved(
        "the new name",
        () =>
          existsSync(app.file("Renamed note.md")) &&
          !existsSync(app.file("Gauntlet note.md")),
      );

      await explorerMenu(app, "Renamed note.md", "Move file to...");
      await app.window.type("target");
      await app.window.key("Enter");
      await app.saved("the note in its new folder", () =>
        existsSync(app.file("target/Renamed note.md")),
      );

      await app.window.run(
        "app.workspace.getLeavesOfType('file-explorer')[0].view.revealInFolder(app.vault.getFileByPath('target/Renamed note.md'))",
      );
      await explorerMenu(app, "target/Renamed note.md", "Delete file");
      const dialog = await app.dialogWindow();
      await dialog.click("Delete", { within: DIALOG });
      await app.saved(
        "the note deleted",
        () => !existsSync(app.file("target/Renamed note.md")),
      );
    },
  },
  {
    name: "Expand, scroll and drag in the file explorer",
    async run({ app }) {
      await showExplorer(app);
      await app.window.clickSelector(entry(MANY_FOLDER));
      await app.window.waitFor(
        "the folder to expand",
        `Boolean(document.querySelector('${entry(`${MANY_FOLDER}/note-01.md`)}'))`,
      );
      const list = `document.querySelector('${EXPLORER} .nav-files-container')`;
      const before = await app.window.run(`${list}.scrollTop`);
      await app.window.wheel(`${EXPLORER} .nav-files-container`, 600);
      await app.window.waitFor(
        "the file list to scroll",
        `${list}.scrollTop > ${before}`,
      );
      await app.window.wheel(`${EXPLORER} .nav-files-container`, -6000);
      await app.window.clickSelector(entry(MANY_FOLDER));

      await app.window.drag(entry("drag-me.md"), entry("target"));
      await app.saved(
        "the dragged note in the folder",
        () =>
          existsSync(app.file("target/drag-me.md")) &&
          !existsSync(app.file("drag-me.md")),
      );
    },
  },
  {
    name: "Use Search and the quick switcher",
    async run({ app }) {
      await openFromSwitcher(app, "search-me", "search-me.md");
      await app.window.key("Ctrl+Shift+f");
      await app.window.waitFor(
        "the Search box",
        `document.activeElement?.closest('.workspace-leaf-content[data-type="search"]') !== null`,
      );
      await app.window.type(UNIQUE_WORD);
      await app.window.waitFor(
        "one search result",
        `document.querySelectorAll('.workspace-leaf-content[data-type="search"] .search-result').length === 1`,
      );
    },
  },
  {
    name: "Type in a note, with spaces and shortcut letters",
    async run({ app }) {
      await openFromSwitcher(app, "typing.md", "typing.md");
      await app.window.clickSelector(".workspace-leaf.mod-active .cm-content");
      await app.window.typeKeys(TYPED);
      await app.saved(
        `"${TYPED}" in the note`,
        () => readFileSync(app.file("typing.md"), "utf8").trim() === TYPED,
      );
    },
  },
  {
    name: "Type in a Canvas card, with spaces and shortcut letters",
    async run({ app }) {
      await openFromSwitcher(app, "typing.canvas", "typing.canvas");
      await app.window.doubleClick(".workspace-leaf.mod-active .canvas-node");
      await app.window.waitFor(
        "the card's editor",
        `Boolean(document.querySelector(".workspace-leaf.mod-active .canvas-node.is-editing"))`,
      );
      await app.window.typeKeys(TYPED);
      await app.window.key("Escape");
      await app.saved(
        `"${TYPED}" in the card`,
        () => app.readJson("typing.canvas").nodes[0].text.trim() === TYPED,
      );
    },
  },
  {
    name: "Open and close a popout window",
    async run({ app }) {
      const popouts = () =>
        app.window.run("app.workspace.floatingSplit.children.length");
      await openFromSwitcher(app, "search-me", "search-me.md");
      await app.window.clickSelector(
        ".workspace-tab-header.is-active.mod-active",
        "right",
      );
      await app.window.click("Move to new window", {
        within: MENU,
        selector: ".menu-item",
      });
      await app.waitUntil(
        "the popout window",
        async () => (await popouts()) === 1,
      );
      await app.window.run(
        "setTimeout(() => app.workspace.floatingSplit.children[0].win.close(), 0)",
      );
      await app.waitUntil(
        "the popout window to close",
        async () => (await popouts()) === 0,
      );
      check(
        await app.window.run(
          "app.workspace.getLeavesOfType('rss-dashboard-view').length === 1",
        ),
        "The dashboard closed with the popout window.",
      );
    },
  },
  {
    name: "Finish the refresh that ran during the checks",
    refreshing: false,
    async run({ app, gauntlet }) {
      gauntlet.delayMs = 0;
      const feeds = app.data().feeds;
      await refreshIdle(app);
      await app.saved("the refreshed articles of every feed", () =>
        feeds.every(({ feedId }) =>
          app.articles(feedId).some((item) => item.guid.includes("-new-")),
        ),
      );
    },
  },
  {
    name: "Turn RSS Dashboard off",
    async run({ app }) {
      const left = () =>
        app.window.run(`(() => {
          const found = [];
          if (app.plugins.plugins["rss-dashboard"]) found.push("the plugin");
          if (document.querySelector('.workspace-leaf-content[data-type^="rss-"]')) found.push("a view");
          if (document.querySelector('.workspace-ribbon [aria-label="RSS Dashboard"]')) found.push("the ribbon icon");
          if (document.querySelector('.status-bar-item.plugin-rss-dashboard')) found.push("the status bar item");
          if ([...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.cssText.includes(".rss-dashboard-")); } catch { return false; } })) found.push("the styles");
          return found.join(", ");
        })()`);
      check(
        (await left()).includes("the styles"),
        "The check cannot find the plugin's styles while it is on.",
      );
      const settings = await app.openCoreSettings("Community plugins");
      // The name in this list also holds the version and the author.
      await settings.waitFor(
        "RSS Dashboard in the list of installed plugins",
        `(() => {
          const name = [...document.querySelectorAll(".setting-item.mod-toggle .setting-item-name")]
            .find((element) => element.textContent.startsWith("RSS Dashboard "));
          name?.closest(".setting-item").setAttribute("data-gauntlet-plugin", "");
          return Boolean(name);
        })()`,
      );
      await settings.clickSelector(
        "[data-gauntlet-plugin] .checkbox-container",
      );
      await app
        .waitUntil("the plugin to turn off", async () => (await left()) === "")
        .catch(async () => {
          throw new Error(`Still there with the plugin off: ${await left()}.`);
        });
    },
  },
  {
    name: "No console error from RSS Dashboard",
    refreshing: false,
    async run({ app }) {
      const errors = app.window.pluginErrors;
      check(
        errors.length === 0,
        `${errors.length} error(s), such as: ${errors[0]}`,
      );
    },
  },
];
