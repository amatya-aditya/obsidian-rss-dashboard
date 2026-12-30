---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2397
docs: none - bug fix that no wiki page describes
---

- An image whose address in a feed is only the word `undefined` or `null`, as some NPR articles have, is left out instead of being requested and failing with a 404 in the console. This covers articles already stored. [GH Issue #2397](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2397)
