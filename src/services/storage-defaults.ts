/**
 * The one place that knows where storage lands when a folder setting is empty.
 * An empty Metadata location keeps `user-state.json` in `.rss-dashboard-data`,
 * and an empty feed storage folder means `.rss-dashboard-data/feeds`. Code that
 * asks where data lives, or whether a folder is in use, resolves through here
 * (the `no-restricted-syntax` rule in `eslint.config.mjs` bans the literals
 * elsewhere in `src/`).
 */
export const DEFAULT_METADATA_FOLDER = ".rss-dashboard-data";
export const DEFAULT_FEED_STORAGE_FOLDER = `${DEFAULT_METADATA_FOLDER}/feeds`;

/** The Metadata location with slashes trimmed, or the default when empty. */
export function resolveMetadataFolder(value: string | undefined): string {
  const folder = (value ?? "").trim().replace(/^\/+|\/+$/g, "");
  return folder || DEFAULT_METADATA_FOLDER;
}

/** The feed storage folder, trimmed, or the default when empty. */
export function resolveFeedStorageFolder(value: string | undefined): string {
  return value?.trim() || DEFAULT_FEED_STORAGE_FOLDER;
}
