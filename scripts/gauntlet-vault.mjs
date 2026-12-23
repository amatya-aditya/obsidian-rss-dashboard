// Builds the release gauntlet's vault (#2138): the fixture vault's Obsidian
// settings and notes, with many local feeds instead of the 12 seeded ones.
// See docs/development/release-gauntlet.md.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  DEFAULT_ARTICLES,
  DEFAULT_FEEDS,
  gauntletArticles,
  gauntletFeeds,
} from "./gauntlet-feeds.mjs";
import {
  buildSettings,
  feedConfig,
  METADATA_FOLDER,
  METADATA_PATH,
  PLUGIN_ID,
  STORAGE_FOLDER,
  TAGS,
  TEMPLATE_DIR,
  toUserState,
  USER_STATE_PATH,
} from "./generate-fixture-vault.mjs";
import { setupFixtureVault } from "./setup-fixture-vault.mjs";

const DASHBOARD_VIEW_TYPE = "rss-dashboard-view";

/** Every third article is read, every eighth starred and every tenth tagged. */
function articleState(index) {
  return {
    read: index % 3 === 0,
    starred: index % 8 === 0,
    tags: index % 10 === 0 ? [TAGS.research] : undefined,
  };
}

/**
 * The generated data files, as `{ vault path: content }`.
 *
 * @param {{ feeds?: number, articles?: number, origin?: string }} [options]
 * @returns {Record<string, string>}
 */
export function buildGauntletFiles({
  feeds = DEFAULT_FEEDS,
  articles = DEFAULT_ARTICLES,
  origin,
} = {}) {
  const files = {};
  const states = {};
  const configs = gauntletFeeds(feeds, origin).map((feed) => {
    const entries = gauntletArticles(feed.number, { articles, origin }).map(
      ({ content, ...rest }) => ({
        item: {
          ...rest,
          description: content,
          content,
          feedTitle: feed.title,
          feedUrl: feed.url,
          coverImage: "",
          mediaType: "article",
        },
      }),
    );
    const config = feedConfig(feed, entries);
    files[`${STORAGE_FOLDER}/${feed.feedId}.json`] = JSON.stringify({
      version: 1,
      feedId: feed.feedId,
      feedUrl: feed.url,
      updatedAt: config.lastUpdated,
      items: entries.map((entry) => entry.item),
    });
    entries.forEach(({ item }, index) => {
      const state = articleState(index + 1);
      if (state.read || state.starred || state.tags)
        states[`${feed.feedId}:${item.guid}`] = toUserState(state);
    });
    return config;
  });
  files[METADATA_PATH] = JSON.stringify(buildSettings(configs));
  files[USER_STATE_PATH] = JSON.stringify({ version: 3, states });
  return files;
}

/**
 * Creates or resets the vault at `target` with the plugin build in `buildDir`
 * (`main.js`, `manifest.json` and `styles.css`). Returns the vault path and the
 * plugin version.
 */
export function setupGauntletVault({
  target,
  buildDir,
  feeds,
  articles,
  origin,
}) {
  const template = mkdtempSync(join(tmpdir(), "gauntlet-template-"));
  try {
    cpSync(TEMPLATE_DIR, template, { recursive: true });
    rmSync(join(template, METADATA_FOLDER), { recursive: true, force: true });
    for (const [path, content] of Object.entries(
      buildGauntletFiles({ feeds, articles, origin }),
    )) {
      const file = join(template, ...path.split("/"));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    return setupFixtureVault({
      repoRoot: buildDir,
      templateDir: template,
      target,
    });
  } finally {
    rmSync(template, { recursive: true, force: true });
  }
}

/** A saved workspace with one tab: the dashboard, or an empty one. */
export function workspaceLayout({ dashboard }) {
  const leaf = {
    id: "gauntlet-leaf",
    type: "leaf",
    state: dashboard
      ? {
          type: DASHBOARD_VIEW_TYPE,
          state: {},
          icon: "rss",
          title: "RSS dashboard",
        }
      : { type: "empty", state: {}, icon: "lucide-file", title: "New tab" },
  };
  return {
    main: {
      id: "gauntlet-main",
      type: "split",
      children: [{ id: "gauntlet-tabs", type: "tabs", children: [leaf] }],
      direction: "vertical",
    },
    active: leaf.id,
    lastOpenFiles: [],
  };
}

/** Puts a closed vault in the state one setup starts from. */
export function applySetup(vaultDir, { plugin, dashboard }) {
  const config = join(vaultDir, ".obsidian");
  writeFileSync(
    join(config, "community-plugins.json"),
    JSON.stringify(plugin ? [PLUGIN_ID] : []),
  );
  writeFileSync(
    join(config, "workspace.json"),
    JSON.stringify(workspaceLayout({ dashboard })),
  );
}
