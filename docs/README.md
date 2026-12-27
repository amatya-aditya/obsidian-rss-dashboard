# Documentation

Welcome to RSS Dashboard's documentation. Find guides, workflows, references, and answers here.

## How this folder is organized

| Folder                                    | What's in it                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| [`user/`](./user/)                        | Guides for people using the plugin                                     |
| [`development/`](./development/README.md) | How the plugin is built, tested, designed, and released                |
| [`specs/`](./specs/README.md)             | The spec graph: product goal, architecture, and one spec per module    |
| [`adr/`](./adr/)                          | Architecture decision records: why the code is shaped the way it is    |
| [`planning/`](./planning/)                | Supporting documents that serve several issues, and the public roadmap |
| [`releases/`](./releases/)                | Release notes, announcements, and their templates                      |
| [`agents/`](./agents/)                    | Conventions for AI coding agents working in this repo                  |
| [`archive/`](./archive/README.md)         | Finished plans and past investigations, kept for history               |

[`SECURITY.md`](./SECURITY.md) covers privacy, security, and how to verify a release.

---

## Getting Started

New to RSS Dashboard? Start here to get up and running in minutes.

- **[Getting Started Guide](./user/get-started/Add-your-first-feed.md)** — Add your first feed, discover content, read articles, organize, and save what matters. A complete first-run workflow.
- **[Installation Methods](./user/get-started/Install.md)** — Community Plugins (standard), BRAT (beta testing), or manual installation for advanced users.

---

## Core Workflows

Master the everyday tasks that make RSS Dashboard powerful.

- **[Tags Primer](./user/concepts/Tags.md)** — Organize feeds and articles with automatic and manual tags. Learn precedence, backfill strategies, and filter modes.
- **[Search the Sidebar](./user/how-to/Search-the-sidebar.md)** — Filter feeds, folders, and tags from the sidebar, open and clear search on desktop and mobile, and find article-title search in the dashboard menu.
- **[Keyboard Shortcuts](./user/reference/Keyboard-shortcuts.md)** — Quick reference for all available shortcuts. Open it with `?`, the **Show keyboard shortcuts** command, or Settings → RSS Dashboard → General.
- **[Settings](./user/reference/Settings.md)** — Every setting with its description and default value.
- **[Commands](./user/reference/Commands.md)** — Every command in the command palette, and when it is available.
- **[Syncing Guide](./user/how-to/Sync-across-devices.md)** — Set up RSS Dashboard on multiple devices with Obsidian Sync or other sync solutions, including essential setup order and naming rules.
- **[FreshRSS Guide](./user/how-to/Connect-to-FreshRSS.md)** — Connect to your FreshRSS server and pull its subscriptions and articles, with optional two-way sync of read and starred articles.
- **[Listen to Podcasts](./user/how-to/Listen-to-podcasts.md)** — Add a podcast, play episodes, and download them.
- **[Queue Podcasts and Videos](./user/how-to/Queue-podcasts-and-videos.md)** — Line up episodes and videos and play them in order.
- **[Back Up and Restore](./user/how-to/Back-up-and-restore.md)** — Keep a copy of your feeds, articles, and settings, and bring them back.
- **[Import Starred Articles](./user/how-to/Import-starred-articles.md)** — Migrate a Google Reader-compatible `starred.json` export (Inoreader, FreshRSS): what gets imported, the Options toggles, and how full-content fetching works.
- **Move from another reader** — Step-by-step guides for [Inoreader](./user/how-to/Move-from-Inoreader.md), [FreshRSS](./user/how-to/Move-from-FreshRSS.md), and [any reader with OPML](./user/how-to/Move-from-any-reader-with-OPML.md).
- **[Filter Articles by Keyword](./user/how-to/Filter-articles-by-keyword.md)** — Show or hide articles with rules for all feeds or one feed.
- **[Save with a Custom Template](./user/how-to/Save-articles-with-a-custom-template.md)** — Choose what a saved note contains.

---

## Reference

Detailed guides for specific features and use cases.

- **[Storage & Vault Shards Guide](./user/concepts/Storage-modes.md)** — How your data is organized, why Legacy JSON and Shard v1 vaults are read-only in 3.0, and the one-way migration to Shard v2.
- **[One-Click Subscribe URI](./user/get-started/Add-your-first-feed.md#subscribe-from-a-browser-or-another-app)** — Add feeds directly from browser extensions and external apps using Obsidian URI protocol.
- **[Template Variables](./user/reference/Template-variables.md)** — Every variable you can use in a saved-note template.
- **[Starred Import Compatibility](./user/reference/Starred-import-compatibility.md)** — Which export files the starred import accepts.
- **[Network Use](./user/reference/Network-use.md)** — Every service the plugin can contact, what it sends, and how to stop it.
- **How it works** — [Refresh](./user/concepts/How-refresh-works.md), [retention](./user/concepts/How-retention-works.md), and [rules](./user/concepts/How-rules-are-applied.md).

---

## Privacy & Security

Your data, your control.

- **[Security & Privacy](./SECURITY.md)** — How your data is stored and transmitted, what information we collect (none), and YouTube privacy details. Complete transparency.

---

## Troubleshooting

Something not working? Find answers here.

- **[Troubleshooting & FAQ](./user/help/Troubleshooting-and-FAQ.md)** — Solutions for common issues: feed not loading, YouTube problems, audio playback, sync issues, and how to get help.

---

## For Contributors & Developers

Want to contribute or understand how the plugin works internally?

- **[Contributing Guide](../CONTRIBUTING.md)** — How to set up development, run tests, follow branching strategy, and open a pull request. Before you start, read the compliance declarations.
- **[Development Docs](./development/README.md)** — Internal architecture, data flows, design specifications, testing guides, and release workflow. For plugin developers and maintainers.
- **[Wiki Style Guide](./development/wiki-style-guide.md)** — How to write and format the user pages in `docs/user/`.
- **[Spec Graph](./specs/README.md)** — The product goal, the architecture guardrails, and one spec per module: the boundaries and decisions a change has to respect.
- **[Plugin Scorecard](./development/plugin-scorecard.md)** — Plugin audit and compliance status (for developers and auditors).
- **[Release Notes & Changelog](../CHANGELOG.md)** — What's new in each version and the complete history of changes.

---

## Release Notes

- **[Latest Release](../CHANGELOG.md)** — See what's new in the current version.
- **[Version History](./releases/)** — Release notes for all previous versions.

---

## Need More Help?

- 💬 **[Discord Community](https://discord.gg/9bu7V9BBbs)** — Join the community for discussions, questions, and real-time help.
- 🐛 **[GitHub Issues](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues)** — Report bugs or request features.
- 📋 **[Public Roadmap](./planning/public-roadmap.md)** — See what's being planned and what we're exploring.

---

## Quick Links

| Need          | Link                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| First time?   | [Getting Started](./user/get-started/Add-your-first-feed.md)                                                                |
| Install help  | [Installation Methods](./user/get-started/Install.md)                                                                       |
| Tag questions | [Tags Primer](./user/concepts/Tags.md)                                                                                      |
| Sync issues   | [Syncing Guide](./user/how-to/Sync-across-devices.md)                                                                       |
| Stuck?        | [Troubleshooting](./user/help/Troubleshooting-and-FAQ.md)                                                                   |
| Want to help? | [Contributing](../CONTRIBUTING.md)                                                                                          |
| Feedback?     | [Discord](https://discord.gg/9bu7V9BBbs) or [GitHub Issues](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues) |
