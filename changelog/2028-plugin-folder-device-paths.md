---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028
---

- A storage path under another config folder's `plugins/rss-dashboard`, from a Portable data bundle, a Settings bundle, a preferences file or a copied config folder, now means this device's plugin folder, so a second profile no longer reads and writes the first one's data. A folder you chose yourself is never changed. The dashboard alert for articles that haven't reached a device now names the plugin folder and the move to a visible vault folder instead of calling it a hidden folder. [GH Issue #2028](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028)
