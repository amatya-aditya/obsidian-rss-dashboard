# Installation Methods

The easiest way to install RSS Dashboard is through the [Community Plugins Directory](../../README.md#installation). For beta testing or manual setup, see the methods below.

## BRAT Beta Testing

[BRAT](https://community.obsidian.md/plugins/obsidian42-brat) installs one specific
RSS Dashboard release, so you can test a beta before it reaches the Community
Plugins directory.

### Before you start

- Use a test vault, or back up a vault you care about.
- Install BRAT from Obsidian's Community plugins browser and enable it.

### Install a beta

1. Open the command palette in Obsidian and run `BRAT: Add a beta plugin for testing`.
2. Paste the repository URL: `https://github.com/amatya-aditya/obsidian-rss-dashboard`
3. Select the release you were asked to test, then click **Add Plugin** and wait for BRAT to finish.
4. Open **Settings** > **Community plugins**, refresh the plugin list if needed, and enable **RSS Dashboard**.
5. Confirm the version under **RSS Dashboard** > **Settings** > **About** before you report anything.
6. Reload Obsidian when BRAT offers a newer build of the same beta.

BRAT installs the release you select, not automatically the newest one. If the
release you need is missing, refresh BRAT's plugin list and select again. See the
[BRAT version selection guide](https://github.com/TfTHacker/obsidian42-brat/blob/main/BRAT-DEVELOPER-GUIDE.md).

### Report what you find

Each prerelease body lists what changed and what to test. When you report a
problem, include your operating system, your Obsidian version, the RSS Dashboard
version from **Settings** > **About**, the steps you took, and a public sample
feed when one reproduces it. Name the surface when it matters — a popout window,
a phone, or a tablet.

## Manual Installation

Install by directly downloading release files and copying them to your plugins directory.

### Prerequisites

- Access to your vault's `.obsidian/plugins` directory

### Steps

1. Download the latest release files from the [Releases page](https://github.com/amatya-aditya/obsidian-rss-dashboard/releases):
   - `manifest.json`
   - `styles.css`
   - `main.js`

2. Create a folder named `rss-dashboard` in your vault's `.obsidian/plugins` directory.

3. Copy the downloaded files into that folder:

   ```
   .obsidian/plugins/rss-dashboard/
   ├── manifest.json
   ├── styles.css
   └── main.js
   ```

4. Open **Settings** > **Community plugins** and enable **RSS Dashboard**.
   - You may need to restart Obsidian before it appears in the plugin list.

## Next Steps

Once installed, see the [Getting Started Guide](./getting-started.md) to add your first feed.
