---
type: developer
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1863
---

- The build comment on a pull request is now serialised per pull request, and its lookup reads every page of comments and only rewrites a comment the workflow itself created. Two `Test` runs finishing close together update that one comment instead of posting a second copy of it, so a push no longer sends the same notification twice. [GH Issue #1863](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1863)
