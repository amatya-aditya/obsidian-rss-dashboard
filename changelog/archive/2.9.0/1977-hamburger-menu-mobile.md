---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1977
---

- The dashboard's **Menu** button behaves on a phone: the regex examples and **Search in:** row appear when you reach the search field instead of filling the menu from the start, so the menu is short again and no control moves out from under your finger; **Search** and Enter close the menu once the query is accepted, while an invalid pattern or a timed-out one keeps it open so its message stays visible; a feed refresh in the background no longer closes a menu you left open, and never puts the keyboard back up on its own (a refresh that lands while you are typing still rebuilds the menu, so the field loses focus); and the duplicate **Keyboard shortcuts** row is gone, with Settings → General → **Keyboard shortcuts** and the Show keyboard shortcuts command still opening the reference. [GH Issue #1977](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1977)
