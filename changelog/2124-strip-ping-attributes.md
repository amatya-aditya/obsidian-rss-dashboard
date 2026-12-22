---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2124
---

- Links and images in feed content no longer keep the `ping` and `attributionsrc` attributes, which can report a click or an image load to another address. This covers the Reader, podcast episode details, and feed HTML kept in a saved note; notes you already saved are unchanged. [GH Issue #2124](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2124)
