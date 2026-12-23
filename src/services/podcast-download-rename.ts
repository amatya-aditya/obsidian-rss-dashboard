/**
 * Keeps a podcast download's device-local facts with its file (#2153).
 *
 * The download time, the Keep mark and the queued deletion are all keyed by
 * vault path, so a rename or move inside the vault has to re-key them. A rename
 * made while the plugin is off, or one that arrives from sync as a delete and a
 * create, sends no rename event and is not followed.
 */
import { normalizePath } from "obsidian";

/**
 * Where `path` is after `oldPath` became `newPath`, or null when the rename
 * did not move it. Covers the renamed file itself and everything under a
 * renamed folder.
 */
export function renamedVaultPath(
  path: string,
  oldPath: string,
  newPath: string,
): string | null {
  const from = normalizePath(oldPath);
  if (path !== from && !path.startsWith(`${from}/`)) return null;
  return `${normalizePath(newPath)}${path.slice(from.length)}`;
}
