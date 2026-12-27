---
type: how-to
since: 1.0.0
verified: a39ca281
covers:
  - manifest.json
---

# Install

Install RSS Dashboard from the Community plugins directory. You can also test a beta with BRAT, or copy the files yourself. RSS Dashboard 3.0 needs Obsidian 1.13.4 or later, and works on desktop and mobile.

## Install from Community plugins

1. In Obsidian, open **Settings → Community plugins**.
2. If **Restricted mode** is on, turn it off.
3. Select **Browse** and search for `RSS Dashboard`.
4. Select **Install**, then **Enable**.
5. Select **RSS Dashboard**, the compass icon in the ribbon, to open the dashboard. If your phone shows no ribbon, see [Open the dashboard on a phone](Add-your-first-feed.md#open-the-dashboard-on-a-phone).

> [!WARNING]
> If you already use RSS Dashboard on another device and sync this vault, do not enable the plugin yet. Follow [Sync across devices](../how-to/Sync-across-devices.md) first.

## Test a beta with BRAT

[BRAT](https://community.obsidian.md/plugins/obsidian42-brat) installs a chosen RSS Dashboard release, so you can test a beta before it reaches the Community plugins directory.

Use a test vault, or back up your vault first.

1. Install and enable BRAT from **Settings → Community plugins**.
2. Open the command palette and run **BRAT: Plugins: Add a beta plugin for testing (with or without version)**.
3. Paste the repository address: `https://github.com/amatya-aditya/obsidian-rss-dashboard`
4. Select the version you were asked to test, then add the plugin and wait for BRAT to finish.
5. Open **Settings → Community plugins** and turn on **RSS Dashboard**.
6. Open **Settings → RSS Dashboard → About** and check that the version is the one you selected.

BRAT installs the version you select, which is not always the newest. If a release is missing from the list, close the window and open it again. The [BRAT version selection guide](https://github.com/TfTHacker/obsidian42-brat/blob/main/BRAT-DEVELOPER-GUIDE.md) explains more. When BRAT installs a newer build, reload Obsidian.

Each beta's release page lists what changed and what to test. To send results, see [Report a bug](../help/Report-a-bug.md).

## Install by hand

You need access to the vault's `.obsidian/plugins` folder. The `.obsidian` folder is hidden in most file managers.

1. Open the [Releases page](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases) and download these files from the latest release:
   - `manifest.json`
   - `main.js`
   - `styles.css`
2. In `.obsidian/plugins`, create a folder named `rss-dashboard`.
3. Copy the three files into it:

   ```
   .obsidian/plugins/rss-dashboard/
   ├── main.js
   ├── manifest.json
   └── styles.css
   ```

4. Open **Settings → Community plugins** and turn on **RSS Dashboard**. If it is not in the list, restart Obsidian.

To update later, replace the three files. Keep everything else in the folder, because your feeds and settings can be stored there.

## Related pages

- [Add your first feed](Add-your-first-feed.md)
- [Import starred articles](../how-to/Import-starred-articles.md)
- [Sync across devices](../how-to/Sync-across-devices.md)
- [Storage modes](../concepts/Storage-modes.md)
