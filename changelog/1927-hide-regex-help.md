---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1927
---

- Dashboard article search now works more like Obsidian's own search. Press Enter to search; the **Search** and **Explain search** buttons are gone, and Enter in an empty field clears the applied search. A **Match case** button inside the field makes plain-text searches match capital letters exactly; a regex, written as a complete slash-delimited JavaScript expression such as `/^OpenAI/i` or `/podcast|video/`, keeps its own flags (`i`, `m`, `s`, `u`), so it stays case-sensitive unless you add `i`. A **Search settings** button beside the field shows or hides the search options: a breakdown of how the query you are typing will be read, and the **Search in** scope. They are hidden by default and the choice is remembered. This replaces the regex examples that were always shown under the field, and the options no longer appear just because the field has focus. The match count above the list still reports what the applied search found. [GH Issue #1927](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1927)
