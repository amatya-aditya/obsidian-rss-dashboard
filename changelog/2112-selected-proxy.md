---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2112
---

- Use only the proxy selected in **Proxy URL** for feed refreshes, feed previews and Pocket Casts links, instead of also sending the address to the built-in public proxies. With **Proxy URL** left empty, no proxy is used. [GH Issue #2112](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2112)
- Follow **Enable CORS proxy** and **Proxy URL** when a feed icon setting looks up profile images, instead of always using the public proxies. [GH Issue #2121](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2121)
