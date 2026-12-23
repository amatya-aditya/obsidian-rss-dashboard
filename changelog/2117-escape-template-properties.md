---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2117
---

- Saved-note templates now escape values placed inside double-quoted YAML properties, so an article title, summary, author, or other value containing a double quote no longer breaks the note's properties. The same values in the note body stay unchanged, and the web viewer's templates get the same fix. [GH Issue #2117](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2117)
