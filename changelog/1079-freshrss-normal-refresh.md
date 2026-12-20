---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079
---

- Pull linked FreshRSS subscriptions during normal refresh while keeping article actions local. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
- Import new FreshRSS articles on every refresh while older history is still being imported, and stop reporting a partial pull for feeds with more than 250 articles once their history is complete. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
- Pull from FreshRSS, not the source website, when you choose **Update feed** or **Retry import** for a feed linked to FreshRSS, and leave linked feeds out of scheduled direct refreshes, resumed imports, and profile image lookups. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
- Refresh a feed you excluded from refresh when you refresh it directly while FreshRSS is set up. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
- Configure and test a FreshRSS connection in Settings using an Obsidian SecretStorage reference, and see the latest pull status. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
- Open the FreshRSS setup guide from the FreshRSS settings page. [GH Issue #1079](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079)
