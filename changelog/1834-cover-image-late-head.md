---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1834
---

- Cover-image fetching now finds page-declared `og:image` or `twitter:image` metadata beyond 256 KB when it appears before `</head>`. Pages without a closing head keep the 256 KB limit, and the metadata-only fetch still skips body parsing and Readability. [GH Issue #1834](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1834)
