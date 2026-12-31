// Part 2 of the release gauntlet (#2138): the everyday tasks of a user, done with
// real clicks and checked on screen and in the saved files. Buttons are found by
// the names the wiki uses. A task goes in only if it is common, or if it would
// have caught a bug that reached a release.
// See docs/development/release-gauntlet.md.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { card, DIALOG, MENU, SIDEBAR } from "./gauntlet-app.mjs";
import {
  NEW_ARTICLES_PER_ROUND,
  RECENT_FEED_ARTICLES,
  RECENT_FEED_PATH,
  RECENT_FEED_TITLE,
} from "./gauntlet-feeds.mjs";

const FEED = "Gauntlet feed 001";
const HIDDEN_ARTICLE = "Article 1 of feed 2";
const HIGHLIGHT = "linen";
const TAG = "Gauntlet tag";
const TEMPLATE = "Gauntlet template";
const TEMPLATE_MARK = "Saved by the gauntlet";
const SAVED_FOLDER = "saved-articles";
const READER = '.workspace-leaf-content[data-type="rss-reader-view"]';

export function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** The entries of `before` that `after` lost or changed. */
export function changedStates(before, after) {
  return Object.keys(before).filter(
    (id) => !isDeepStrictEqual(before[id], after[id]),
  );
}

/** Feeds without the fields that every refresh writes. */
function feedOptions(feeds) {
  return feeds.map((feed) =>
    Object.fromEntries(
      Object.entries(feed).filter(
        ([key]) => !/^last|iconUrl|etag|modified/i.test(key),
      ),
    ),
  );
}

function opml(origin) {
  const feeds = [101, 102].map(
    (n) =>
      `<outline text="Gauntlet feed ${n}" title="Gauntlet feed ${n}" type="rss" xmlUrl="${origin}/gauntlet/feeds/${n}.xml"/>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>Gauntlet</title></head><body><outline text="Imported">${feeds.join("")}</outline></body></opml>`;
}

/** An imported article is stored under its ID in the export, not its address. */
const STARRED_IDS = ["00000000fb000001", "00000000fb000002"];

function starredExport(origin) {
  const item = (id, feed, title) => {
    const href = `${origin}/gauntlet/articles/${feed}-starred`;
    return {
      id: `tag:google.com,2005:reader/item/${id}`,
      categories: ["user/1/state/com.google/starred"],
      title,
      published: 1788177600,
      starred: 1788264000,
      canonical: [{ href }],
      alternate: [{ href, type: "text/html" }],
      summary: { direction: "ltr", content: `<p>${title}</p>` },
      author: "Gauntlet",
      origin: {
        streamId: `feed/${origin}/gauntlet/feeds/${feed}.xml`,
        title: `Gauntlet feed ${String(feed).padStart(3, "0")}`,
        htmlUrl: `${origin}/gauntlet/`,
      },
    };
  };
  return JSON.stringify({
    direction: "ltr",
    id: "user/-/state/com.google/starred",
    title: "Starred",
    updated: 1788350400,
    items: [
      item(STARRED_IDS[0], 1, "Starred article from a feed in the vault"),
      item(STARRED_IDS[1], 103, "Starred article from a new feed"),
    ],
  });
}

// The tab's text ends in its number of rules, so it cannot be found by name.
const RULES_TAB = `${DIALOG} .rss-feed-window-tab:last-child`;

/**
 * The tasks, in order. `run` does the task and checks it; `kept` checks it
 * again after Obsidian restarts. Both throw with what went wrong.
 * `context` holds `app`, `origin`, `gauntlet` (the served round) and
 * `workDir`.
 */
export const TASKS = [
  {
    name: "Add a feed by its address",
    async run({ app, origin }) {
      await app.window.click("Add feed", { within: SIDEBAR });
      await app.window.fill("Feed URL", `${origin}${RECENT_FEED_PATH}`, {
        within: DIALOG,
      });
      await app.window.click("Load", { within: DIALOG });
      await app.window.waitFor(
        "the feed found",
        `document.querySelector("${DIALOG}").textContent.includes("RSS feed found")`,
      );
      await app.window.click("Add feed", { within: DIALOG });
      await app.dialogClosed(app.window);
      await app.sidebarShows(RECENT_FEED_TITLE);
      await app.cardShown("0-recent-1");
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.sidebarShows(RECENT_FEED_TITLE);
      await app.saved("the new feed and its articles", () => {
        const { feedId } = app.feed(RECENT_FEED_TITLE);
        return app.articles(feedId).length === RECENT_FEED_ARTICLES;
      });
    },
  },
  {
    name: "Refresh all feeds",
    async run({ app, gauntlet }) {
      const before = app.states();
      const count = app.articles("gauntlet-1").length;
      const feeds = app
        .data()
        .feeds.filter((feed) => feed.feedId.startsWith("gauntlet-"));
      gauntlet.round += 1;
      await app.window.click("Refresh all feeds", {
        within: SIDEBAR,
        selector: "button",
      });
      await app.cardShown(`1-new-${NEW_ARTICLES_PER_ROUND}`);
      await app.saved("the new articles of every feed", () =>
        feeds.every(
          ({ feedId }) =>
            app.articles(feedId).length === count + NEW_ARTICLES_PER_ROUND,
        ),
      );
      const changed = changedStates(before, app.states());
      check(
        changed.length === 0,
        `The refresh changed the state of ${changed.length} article(s), such as ${changed[0]}.`,
      );
    },
    async kept({ app }) {
      await app.cardShown(`1-new-${NEW_ARTICLES_PER_ROUND}`);
    },
  },
  {
    name: "Change the options of one feed",
    async run({ app }) {
      const others = () =>
        feedOptions(app.data().feeds.filter((feed) => feed.title !== FEED));
      const before = others();
      await app.feedMenu(FEED, "Edit feed");
      await app.window.click("Options", { within: DIALOG });
      await app.window.choose("Max items", "100 items", {
        within: DIALOG,
      });
      await app.window.click("Save", { within: DIALOG });
      await app.dialogClosed(app.window);
      await this.kept({ app });
      check(
        isDeepStrictEqual(before, others()),
        "The options of another feed changed too.",
      );
    },
    async kept({ app }) {
      await app.saved(
        "the feed's new limit",
        () => app.feed(FEED).maxItemsLimit === 100,
      );
    },
  },
  {
    name: "Add a keyword rule, then remove it",
    async run({ app }) {
      const title = "Gauntlet feed 002";
      const rules = () => app.feed(title).keywordRules.rules;
      await app.cardShown("2-1");
      await app.feedMenu(title, "Edit feed");
      await app.window.clickSelector(RULES_TAB);
      await app.window.click("Add new rule...", { within: DIALOG });
      await app.window.click("Exclude", { within: DIALOG });
      await app.window.fill("Keyword or phrase", HIDDEN_ARTICLE, {
        within: DIALOG,
      });
      await app.window.click("Save", { within: DIALOG });
      await app.dialogClosed(app.window);
      await app.cardShown("2-1", false);
      await app.saved("the rule", () => rules()[0]?.keyword === HIDDEN_ARTICLE);

      await app.feedMenu(title, "Edit feed");
      await app.window.clickSelector(RULES_TAB);
      await app.window.click("Delete rule 1", { within: DIALOG });
      await app.window.click("Save", { within: DIALOG });
      await app.dialogClosed(app.window);
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.cardShown("2-1");
      await app.saved(
        "the feed without the rule",
        () => app.feed("Gauntlet feed 002").keywordRules.rules.length === 0,
      );
    },
  },
  {
    name: "Add a highlight and see it in the Reader",
    async run({ app }) {
      const settings = await app.openSettings("Highlights");
      await settings.clickField("Enable word highlighting");
      await settings.fill("Word or phrase", HIGHLIGHT);
      await settings.click("Add word");
      await app.closeSettings();
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.saved("the highlight", () => {
        const { enabled, words } = app.data().highlights;
        return enabled && words.some((word) => word.text === HIGHLIGHT);
      });
      await app.window.clickSelector(
        `${card("1-1")} .rss-dashboard-article-title`,
      );
      await app.window.waitFor(
        "the highlight in the Reader",
        `[...document.querySelectorAll('${READER} mark')].some((mark) => mark.textContent.toLowerCase() === "${HIGHLIGHT}")`,
      );
      await app.window.click("Back to dashboard", { within: READER });
    },
  },
  {
    name: "Create a tag, apply it, then delete it",
    async run({ app }) {
      const hasTag = () =>
        app.data().availableTags.some((tag) => tag.name === TAG);
      const applied = () =>
        (app.state("3-1").tags ?? []).some((tag) => tag.name === TAG);
      await app.window.click("Manage tags", { within: card("3-1") });
      await app.window.clickField("Add new tag...");
      await app.window.type(TAG);
      await app.window.click("Add tag");
      await app.saved("the new tag on the article", () => {
        return hasTag() && applied();
      });
      await app.window.waitFor(
        "the tag on the card",
        `document.querySelector(${JSON.stringify(card("3-1"))}).textContent.includes("${TAG}")`,
      );
      await app.window.click("Delete tag", { last: true });
      const dialog = await app.dialogWindow();
      await dialog.click("Delete", { within: DIALOG });
      await app.dialogClosed(dialog);
      await app.window.key("Escape"); // The tag menu is still open.
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.saved(
        "the tag deleted everywhere",
        () =>
          !app.data().availableTags.some((tag) => tag.name === TAG) &&
          Object.values(app.states()).every(
            (state) => !(state.tags ?? []).some((tag) => tag.name === TAG),
          ),
      );
    },
  },
  {
    name: "Mark articles as read, star one, and undo",
    async run({ app }) {
      const undone = card("4-1");
      await app.window.click("Mark as read", { within: undone });
      await app.window.click("Mark as read", { within: card("4-2") });
      await app.window.click("Add to starred items", { within: undone });
      await app.window.click("Add to starred items", { within: card("4-2") });
      await app.saved(
        "both articles read and starred",
        () =>
          app.state("4-1").read &&
          app.state("4-1").starred &&
          app.state("4-2").read &&
          app.state("4-2").starred,
      );
      await app.window.click("Mark as unread", { within: undone });
      await app.window.click("Remove from starred items", { within: undone });
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.saved(
        "one article undone and the other still read and starred",
        () =>
          !app.state("4-1").read &&
          !app.state("4-1").starred &&
          app.state("4-2").read &&
          app.state("4-2").starred,
      );
      await app.window.waitFor(
        "the same on the cards",
        `document.querySelector(${JSON.stringify(card("4-1"))})?.matches(".unread.unstarred") && !document.querySelector(${JSON.stringify(card("4-2"))})?.matches(".unread, .unstarred")`,
      );
    },
  },
  {
    name: "Save an article as a note",
    async run({ app }) {
      await app.window.click("Save fetched content to notes", {
        within: card("5-1"),
      });
      await app.window.click("Save with default settings", {
        within: MENU,
        selector: ".menu-item",
      });
      await this.kept({ app });
    },
    async kept({ app }) {
      const path = `${SAVED_FOLDER}/Article 1 of feed 5.md`;
      await app.saved(
        "the note and the article marked as saved",
        () =>
          readFileSync(app.file(path), "utf8").includes(
            "Article 1 of feed 5",
          ) && app.state("5-1").savedFilePath === path,
      );
    },
  },
  {
    name: "Save an article with a custom template",
    async run({ app }) {
      const settings = await app.openSettings("Article saving");
      await settings.fill(
        "Default article template",
        `${TEMPLATE_MARK}: {{title}}\n\n{{content}}`,
      );
      await settings.click("Save as template");
      const dialog = await app.dialogWindow();
      await dialog.fill("Template name", TEMPLATE, { within: DIALOG });
      await dialog.click("Save", { within: DIALOG });
      await app.dialogClosed(dialog);
      await settings.click("Reset");
      await app.closeSettings();

      await app.window.click("Save fetched content to notes", {
        within: card("6-1"),
      });
      await app.window.click("Save to custom folder...", {
        within: MENU,
        selector: ".menu-item",
      });
      await app.window.choose("Saved template:", TEMPLATE, { within: DIALOG });
      await app.window.click("Save", { within: DIALOG });
      await app.dialogClosed(app.window);
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.saved(
        "the template, and the note written with it",
        () =>
          app
            .data()
            .articleSaving.savedTemplates.some(
              (template) => template.name === TEMPLATE,
            ) &&
          readFileSync(
            app.file(`${SAVED_FOLDER}/Article 1 of feed 6.md`),
            "utf8",
          ).startsWith(`${TEMPLATE_MARK}: Article 1 of feed 6`),
      );
    },
  },
  {
    name: "Save a backup, change something, then restore it",
    async run({ app }) {
      const before = app.states();
      const feeds = app.data().feeds.map((feed) => feed.title);
      let settings = await app.openSettings("Import/Export");
      await settings.saveDownloadsTo(app.downloads);
      await settings.click("Export portable data bundle");
      const backup = await app.download();
      await app.closeSettings();

      await app.window.click("Add to starred items", { within: card("3-2") });
      await app.saved("the change", () => app.state("3-2").starred);

      settings = await app.openSettings("Import/Export");
      await settings.chooseFile(
        () => settings.click("Import portable data bundle"),
        backup,
      );
      const dialog = await app.dialogWindow();
      await dialog.click("Replace", { within: DIALOG });
      // Obsidian shows the result in the window that has the focus by then.
      await app.saved("the change undone", () => !app.state("3-2").starred);
      const result = await app.dialogWindow();
      await result.click("OK", { within: DIALOG });
      await app.dialogClosed(result);
      await app.closeSettings();
      const changed = changedStates(before, app.states());
      check(
        changed.length === 0,
        `The restore did not bring back the state of ${changed.length} article(s), such as ${changed[0]}.`,
      );
      check(
        isDeepStrictEqual(
          feeds,
          app.data().feeds.map((feed) => feed.title),
        ),
        "The restore did not bring back the same feeds.",
      );
    },
    async kept({ app }) {
      await app.saved(
        "the restored article",
        () => !app.state("3-2").starred && app.state("4-2").starred,
      );
    },
  },
  {
    name: "Import starred.json and feeds.opml",
    async run({ app, origin, workDir }) {
      const importFile = async (button, name, content, confirm, fileType) => {
        const file = join(workDir, name);
        writeFileSync(file, content);
        const settings = await app.openSettings("Import/Export");
        if (fileType) await settings.choose("File type", fileType);
        await settings.click(button);
        const dialog = await app.dialogWindow();
        await dialog.chooseFile(
          () => dialog.click("Import file...", { within: DIALOG }),
          file,
        );
        await dialog.click(confirm, { within: DIALOG });
        await app.dialogClosed(dialog);
        await app.closeSettings();
      };
      await importFile(
        "Import OPML/XML",
        "feeds.opml",
        opml(origin),
        "Import 2 feeds",
        "Feed list (OPML)",
      );
      await importFile(
        "Import starred articles",
        "starred.json",
        starredExport(origin),
        "Import 2 articles",
      );
      await this.kept({ app });
    },
    async kept({ app }) {
      await app.sidebarShows("Gauntlet feed 101");
      await app.sidebarShows("Gauntlet feed 102");
      await app.saved(
        "the imported feeds with their articles",
        () =>
          app.articles(app.feed("Gauntlet feed 101").feedId).length > 0 &&
          app.articles(app.feed("Gauntlet feed 102").feedId).length > 0,
      );
      await app.saved("the imported articles as starred", () =>
        STARRED_IDS.every((id) => app.state(id).starred),
      );
    },
  },
];

/** What an upgrade must keep, read from the running plugin. */
export const SNAPSHOT_EXPRESSION = `(() => {
  const { settings } = app.plugins.plugins["rss-dashboard"];
  return JSON.stringify({
    feeds: settings.feeds.map((feed) => ({
      title: feed.title,
      url: feed.url,
      folder: feed.folder,
      maxItemsLimit: feed.maxItemsLimit,
      autoDeleteDuration: feed.autoDeleteDuration,
      rules: feed.keywordRules?.rules ?? [],
      articles: feed.items.map((item) => [item.guid, item.title, Boolean(item.read), Boolean(item.starred), Boolean(item.saved), (item.tags ?? []).map((tag) => tag.name)]),
    })),
    folders: settings.folders.map((folder) => folder.name),
    tags: settings.availableTags.map((tag) => tag.name),
    refreshInterval: settings.refreshInterval,
    viewStyle: settings.viewStyle,
    highlights: settings.highlights,
    savedFolder: settings.articleSaving.defaultFolder,
    template: settings.articleSaving.defaultTemplate,
    savedTemplates: settings.articleSaving.savedTemplates,
  });
})()`;

/** The names of the parts of a snapshot that an upgrade changed. */
export function snapshotDifferences(before, after) {
  return Object.keys(before).filter(
    (key) => !isDeepStrictEqual(before[key], after[key]),
  );
}
