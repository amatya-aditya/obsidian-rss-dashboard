/** Phone rows that show how to open the dashboard without the ribbon. */
import { Notice, Platform, requireApiVersion, type App } from "obsidian";
import type { SettingDefinition } from "obsidian";
import type { RowBuilders } from "../setting-rows";

/** The first version whose phone settings can put a command on the bottom bar. */
const BOTTOM_BAR_SETTING_VERSION = "1.16.2";

/** Names the vault, so the link does not open whichever vault was used last. */
function dashboardLink(app: App): string {
  return `obsidian://rss-dashboard?vault=${encodeURIComponent(app.vault.getName())}`;
}

async function copyDashboardLink(app: App): Promise<void> {
  try {
    await navigator.clipboard.writeText(dashboardLink(app));
    new Notice("Link copied.");
  } catch {
    new Notice("Could not copy the link.");
  }
}

export function createPhoneAccessRows(
  app: App,
  { custom }: RowBuilders,
): SettingDefinition[] {
  if (!Platform.isPhone) return [];
  const rows: SettingDefinition[] = [];
  if (requireApiVersion(BOTTOM_BAR_SETTING_VERSION)) {
    rows.push(
      custom(
        "Open from the bottom bar",
        "Add a dashboard button to Obsidian's bottom bar. In Obsidian's settings, go to Interface → Controls → Navigation, select Add a command, then choose RSS Dashboard: Open dashboard. This needs Obsidian's Native interface setting to be on.",
        () => {},
      ),
    );
  }
  rows.push(
    custom(
      "Open from the home screen",
      "Copy a link that opens the dashboard in this vault. An app that makes home screen shortcuts, such as Shortcuts on iPhone, can open it from an icon.",
      // Copying changes nothing in the vault, so it works while writes are blocked.
      (setting) => {
        setting.addButton((button) =>
          button
            .setButtonText("Copy link")
            .onClick(() => void copyDashboardLink(app)),
        );
      },
    ),
  );
  return rows;
}
