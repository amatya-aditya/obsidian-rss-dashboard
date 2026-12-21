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

/**
 * Whether a folder is the plugin's own folder or sits inside it. A path under
 * another config folder name (a copied or imported config) counts too, so it
 * also matches `/plugins/<id>` anywhere in the path.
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
  const tail = `/plugins/${manifest.id.toLowerCase()}`;
  return (
    path === own ||
    path.startsWith(`${own}/`) ||
    path.endsWith(tail) ||
    path.includes(`${tail}/`)
  );
}
