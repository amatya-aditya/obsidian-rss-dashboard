<div align="center">
  <img src="assets/branding/logo.png" alt="RSS Dashboard Logo" width="180" />
</div>

# RSS Dashboard

Only the feeds you need. Stream the world's knowledge into your vault: RSS, podcasts, YouTube, and more, all in one dashboard.

[![Latest release](https://img.shields.io/github/v/release/amatya-aditya/obsidian-rss-dashboard?style=flat-square&color=573E7A&label=release)](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/latest)
[![License](https://img.shields.io/github/license/amatya-aditya/obsidian-rss-dashboard)](https://github.com/amatya-aditya/obsidian-rss-dashboard/blob/main/LICENSE)
![Total downloads](https://img.shields.io/github/downloads/amatya-aditya/obsidian-rss-dashboard/total)

**[Install](#installation)** · **[Documentation](docs/)** · **[Accessibility](ACCESSIBILITY.md)** · **[Discord](https://discord.gg/9bu7V9BBbs)** · **[Latest Release](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases/latest)** · **[Contributing](CONTRIBUTING.md)**

![RSS Dashboard reader view](assets/2.2/2.2_Dashboard_reader.jpg)

## What is RSS Dashboard?

A free, open-source Obsidian plugin that streams RSS, podcasts, YouTube, and more directly into your vault. Read, organize, and save content without leaving Obsidian.

**No ads. No trackers. No pop-ups. Open source.**

## Community & Philosophy

Built for people who value privacy and data ownership. Part of the Obsidian ecosystem—developed in the open, funded by the community, and designed to integrate seamlessly with your vault.

Want to help shape the next release? [Join Discord](https://discord.gg/9bu7V9BBbs)

## Read Without Distraction

Full article content fetched and rendered right in Obsidian. No ads, no distracting sidebars—just the text you came to read. Track your progress through articles, videos, and podcasts. Resume where you left off, distraction-free.

Podcast episodes whose description lists timestamped chapters get clickable markers on the player's seek bar. Hover or focus one to preview the start time, title, and chapter length, and click or press Enter to jump there. Turn the markers off under **Settings → RSS Dashboard → Media → Show chapter markers on the seek bar**, or run **Toggle podcast chapter markers** from the command palette. Many shows list no timestamps, so most episodes show no markers.

**Podcast timestamp notes.** Select **Add timestamp** below the seek bar or press `Shift+M` with the player focused. Add notes beside clickable timestamps in your saved episode note and show them on the seek bar with **Show note markers**. Switch back to the Reader to return focus to the player.

**YouTube timestamp notes.** Select **Add timestamp** below a YouTube video or press `Shift+M` while its Reader controls have focus. The plugin adds a Reader link and a separate YouTube link to the saved video note. Select the Reader link in Reading View, Ctrl/Cmd-click it in desktop Live Preview, or tap it on mobile to return to that moment. **Show note markers** toggles the note markers below the video independently of YouTube's native scrubber. When note capture opens the editor, switch back to the Reader to continue watching. The command **Add YouTube timestamp** can be bound in Obsidian Hotkeys; the command has no default global hotkey.

## Build Your Reading System

Your feeds, organized your way. Create folders and subfolders, add custom tags, filter by read status or feed, sort by date or category. Refresh when you choose, or set an automatic refresh interval (off by default). Find a feed, folder, or tag fast with [Search the sidebar](docs/user/how-to/Search-the-sidebar.md). Find new feeds by topic in Discover, inside the dashboard, or browse smaller independent blogs from Kagi Small Web.

![RSS Dashboard dashboard and organization](assets/2.2/2.2_Dashboard.jpg)

## Keep What Matters

Save articles directly to your vault as Markdown. Customize what gets saved with templates, frontmatter variables, and automatic tagging. Your archive, perfectly formatted.

## Own Your Data

Your data is stored on your device. Completely open source. No ads, no tracking, no paywalls. The plugin talks to the feed servers you subscribe to, and a few third-party services can see part of what you read. The CORS proxy fallback (on by default) sends feed and article URLs to the proxy services. Icon requests send only a site's domain name to Google. While you have Discover open, it loads public lists from Apple Podcasts (which gets the region of your system language), Kagi, GitHub and Bear Blog. See the [security and privacy policy](docs/SECURITY.md) for the full list and how to turn them off. Full control over what you read and how it's organized.

## Move Your Data Freely

Import and export your subscriptions as OPML. Support for RSS, Atom, JSON feeds, YouTube channels, podcasts, and Mastodon accounts. Migrating from Inoreader or FreshRSS? [Import your starred articles](docs/user/how-to/Import-starred-articles.md) directly. Switch tools anytime—your data comes with you.

## Screenshots

> [!NOTE]
> These screenshots predate 2.7.0. The **Twitter** folder and the X/Twitter feeds in the sidebar relied on the Nitter integration, which was removed in 2.7.0 after Nitter shut down. See the [changelog](CHANGELOG.md) for details and alternatives.

![RSS Dashboard Discover page](assets/2.2/2.2_Discover.jpg)

## Version 2.2.0 Demo

Version 2.2.0 demo (core experience remains similar).

[![What's New in 2.2.0?](assets/2.2/video_thumbnail/2.2_Dashboard_video_thumbnail_youtube_icon.png)](https://www.youtube.com/watch?v=Lq2TRCZlqlQ)

## Installation

1. Open **Settings** in Obsidian.
2. Go to **Community plugins** → disable **Restricted mode** (if enabled).
3. Click **Browse**.
4. Search **RSS Dashboard** and click **Install**.
5. Enable the plugin in Community plugins list.

### Compatibility

| Your Obsidian version | RSS Dashboard version you get |
| --------------------- | ----------------------------- |
| 1.13.4 or later       | 3.0 and later                 |
| 1.8.7 to 1.13.3       | 2.9, the last 2.x line        |

Obsidian picks the right version when you install or update from Community plugins. To move from 2.9 to 3.0, update Obsidian first.

For BRAT beta testing or manual installation, see [Installation Methods](docs/user/get-started/Install.md).

## Getting Started

1. Open RSS Dashboard from the ribbon or command palette. On a phone with Obsidian 1.16.2 or later, you can [add a button to the bottom bar](docs/user/get-started/Add-your-first-feed.md#open-the-dashboard-on-a-phone).
2. Click **+** to add your first feed. Try a familiar URL (e.g., a news site or YouTube channel).
3. Click an article to read in the built-in reader.
4. Optionally save articles to your vault.

For detailed workflows, see [Getting Started Guide](docs/user/get-started/Add-your-first-feed.md).

## Keyboard shortcuts

Press `?` while the dashboard or reader has focus, run **Show keyboard shortcuts** from the command palette, or use **Settings → RSS Dashboard → General → Keyboard shortcuts → View** to open the shortcut reference. See the [keyboard shortcuts guide](docs/user/reference/Keyboard-shortcuts.md) for the full list.

## Documentation

Complete guides, workflows, and reference: [Read the Docs](docs/)

## Roadmap

Feature direction and what's being explored: [Public Roadmap](docs/planning/public-roadmap.md)

## Support & Community

- ♿ [Accessibility](ACCESSIBILITY.md)
- 💬 [Discord Community](https://discord.gg/9bu7V9BBbs)
- 🐛 [GitHub Issues](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues)
- ❓ [Troubleshooting](docs/user/help/Troubleshooting-and-FAQ.md)

## Contributing

Want to help? [See CONTRIBUTING.md](CONTRIBUTING.md)

## Support Development

If you find this plugin useful:

- [Buy me a coffee](https://www.buymeacoffee.com/amatya_aditya)
- [Ko-fi](https://ko-fi.com/Y8Y41FV4WI)

## License

MIT. See [LICENSE](LICENSE) for details.

The production bundle includes third-party code with its own license terms. See
[THIRD-PARTY.md](THIRD-PARTY.md) for the bundled dependencies and their notices.
