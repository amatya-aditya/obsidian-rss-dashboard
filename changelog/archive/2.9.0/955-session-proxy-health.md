---
type: feature
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/955
---

- Full-article fetches on the **auto** CORS proxy setting now remember, for the session, which built-in proxies have been working. After a proxy hangs, fails to resolve, or returns a server error, the next article tries the other proxies first, and a proxy that fails three times in a row is skipped for 5 minutes (longer if it keeps failing) before it gets one more try. A site's own refusal, such as a 403 or a bot challenge, never counts against a proxy, and if every proxy is skipped they are all tried anyway. Nothing extra is sent to any proxy, nothing is saved, and a single proxy you configure yourself is used as before. [GH Issue #955](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/955)
