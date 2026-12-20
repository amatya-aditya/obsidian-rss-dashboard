# ADR 0056: Keep plugin-folder storage single-device

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-20

## Context and problem

Since 2.7.0, new installs keep feed shards and `user-state.json` in a `data/` folder inside the plugin's own folder, so uninstalling the plugin removes them. #2028 asked to make that storage work across synced devices by detecting files that sync into it. Obsidian 1.15.1's Sync filter carries only a plugin folder's top-level `manifest.json`, `main.js`, `styles.css` and `data.json`, and never a subfolder, whatever the user's sync settings. The files would never arrive, so there would be nothing to detect. Tools that copy the whole config folder, such as Syncthing or Git, do carry it, but the sync guide already steers users to visible folders. [Plugin-folder sync issue](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028) · [External-write probe](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1403)

## Decision

Plugin-folder storage stays the new-install default and is single-device storage. The plugin does not watch it for files arriving from other devices. Settings > Storage and the sync guide say that it does not sync, and a user who syncs moves to a visible vault folder with the existing storage-folder and metadata-location steps. A plugin-folder path names the current device's plugin folder, so an import or a copied config folder that brings in one under another config folder name is resolved to this device's own. Paths the user chose are never rewritten.

## Consequences

- Uninstalling still removes the data of a single-device install.
- A user who syncs has to take a deliberate step. Until they do, a second device shows only the dashboard alert, not their articles.
- No `raw`-event watcher or mobile event testing is needed for the config folder.
- If Obsidian Sync starts carrying plugin subfolders, this decision should be revisited.

## Considered options

- **Detect synced changes in the plugin folder** through Obsidian's `raw` event or `adapter.stat` polling. Obsidian Sync never delivers those files, so this would help only whole-config-folder tools, which the sync guide already advises against.
- **Restore a visible vault folder as the new-install default.** New installs would sync out of the box, but uninstalling would again leave data behind, undoing the 2.7.0 decision.
