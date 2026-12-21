import { normalizePath } from "obsidian";

interface PluginManifestLike {
  id: string;
  dir?: string;
}

/** The plugin's own folder: `manifest.dir`, else `<configDir>/plugins/<id>`. */
export function resolvePluginDir(
  manifest: PluginManifestLike,
  configDir: string,
): string {
  return manifest.dir ?? `${configDir}/plugins/${manifest.id}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matches `<config folder>/plugins/<id>` at the start of a vault path: the
 * first segment is a dot-folder (a config folder, whatever device named it),
 * then exactly `plugins/<id>`. A folder the user chose, such as
 * `Notes/plugins/<id>`, never matches.
 */
function pluginFolderPrefix(pluginId: string): RegExp {
  return new RegExp(`^\\.[^/]+/plugins/${escapeRegExp(pluginId)}(?=/|$)`, "i");
}

/**
 * Whether a folder is the plugin's own folder or sits inside it. A path under
 * another config folder name (a copied or imported config) counts too, but only
 * when it starts at the vault root.
 */
export function isInsidePluginFolder(
  folder: string,
  manifest: PluginManifestLike,
  configDir: string,
): boolean {
  const path = normalizePath(folder).toLowerCase();
  const own = normalizePath(
    resolvePluginDir(manifest, configDir),
  ).toLowerCase();
  return (
    path === own ||
    path.startsWith(`${own}/`) ||
    pluginFolderPrefix(manifest.id).test(path)
  );
}

/**
 * Maps a path under another config folder's plugin folder (`.obsidian-mobile/
 * plugins/<id>/…`, from a bundle or a copied config folder) to this device's
 * plugin folder, `ownPluginDir`. Every other path, including a vault folder
 * that merely contains `plugins/<id>`, comes back unchanged.
 */
export function resolveDevicePluginPath(
  path: string,
  ownPluginDir: string,
): string {
  const own = normalizePath(ownPluginDir);
  const pluginId = own.slice(own.lastIndexOf("/") + 1);
  const normalized = normalizePath(path);
  const prefix = pluginFolderPrefix(pluginId);
  if (!prefix.test(normalized)) return path;
  return `${own}${normalized.replace(prefix, "")}`;
}
