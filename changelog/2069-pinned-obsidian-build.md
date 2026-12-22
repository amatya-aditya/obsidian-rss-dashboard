---
type: developer
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2069
---

- `scripts/obsidian-build.mjs` fetches an official Obsidian installer for a pinned version (default: the `minAppVersion` floor), verifies it against the SHA-256 the release publishes, and extracts it with 7-Zip, so the fixture vault can run exactly that version; the fixture-vault guide documents the launch recipe. [GH Issue #2069](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2069)
