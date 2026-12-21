---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028
---

- A storage path under another config folder's `plugins/rss-dashboard`, from a bundle, a preferences file or a copied config folder, now means this device's plugin folder, so a second profile no longer reads and writes the first one's data. Vault folders you chose are not changed. [GH Issue #2028](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028)
- The dashboard alert for articles that haven't reached a device now names the plugin folder and the move to a visible vault folder. [GH Issue #2028](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2028)
