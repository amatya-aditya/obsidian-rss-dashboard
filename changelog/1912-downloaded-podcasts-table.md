---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912
---

- Media settings now lists the podcast audio that is actually in the podcast audio folder: a **Downloaded podcasts** table grouped by feed folder, each episode showing its title and size with a red **Delete** action and a neutral **Undo** that stays available until Obsidian closes. The table is read from the folder on every open, so files added by sync or by hand appear and files left behind by an earlier folder appear too; changing the folder does not move existing downloads, and there is no relink or rescan. A status line reports how many files and how much space the folder holds, long feeds reveal their remaining rows on request, and the listing states that the audio is stored in this vault and may not sync. Each completed download also records when this device finished it, so a later retention option can age files by that time. The playlist's status now reads **Downloaded**, with the local-only caveat still available on hover, on focus, and to assistive technology. [GH Issue #1912](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1912)
