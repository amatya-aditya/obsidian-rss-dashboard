---
type: developer
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/403
---

- The 3.0 development baseline declares `3.0.0-dev` with an Obsidian 1.13.4 minimum on `dev`, so 3.0-only work can land while 2.9 keeps the 1.8.7 floor on its release branch. The compatibility check now enforces 1.8.7 below 3.0 and 1.13.4 from 3.0 onward, allows the exact development marker only on `dev` and PRs targeting it, and rejects it on `master` and release branches; `version-bump` and `check:pre-release --release` keep the marker out of `versions.json` and release publishing. [GH Issue #403](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/403)
