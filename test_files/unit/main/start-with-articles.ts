import type RssDashboardPlugin from "../../../main";

/**
 * Starts the plugin and waits for its articles too. `onload()` resolves before
 * they are loaded, so that Obsidian does not wait for them (#2093).
 */
export async function startWithArticles(
  plugin: RssDashboardPlugin,
): Promise<void> {
  await plugin.onload();
  await new Promise<void>((resolve) => plugin.whenArticlesLoaded(resolve));
}
