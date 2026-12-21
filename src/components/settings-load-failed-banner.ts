import { setIcon } from "obsidian";
import type { SettingsLoadIssue } from "../types/types";

/**
 * Lasting explanation for a settings load that failed, which blocks every
 * write and otherwise leaves an empty dashboard (#2042). It ignores the filter
 * status-bar preference and yields to a more specific alert, so the user never
 * sees two explanations for one cause. It never suggests Repair: nothing is
 * damaged by this banner's causes that Repair could fix.
 */
export function renderSettingsLoadFailedBanner(
  parent: HTMLElement,
  options: {
    issue: SettingsLoadIssue | null;
    moreSpecificAlertShown: boolean;
  },
): HTMLElement | null {
  const { issue } = options;
  if (!issue || options.moreSpecificAlertShown) return null;
  const banner = parent.createDiv({
    cls: "rss-settings-load-failed-banner",
    attr: { role: "alert" },
  });
  setIcon(banner.createSpan(), "alert-triangle");
  banner.createSpan({ text: describeIssue(issue) });
  return banner;
}

function describeIssue(issue: SettingsLoadIssue): string {
  switch (issue.reason) {
    case "absent":
      return `Settings were not found in "${issue.folder}". If a sync is still running, wait for it to finish, then reload the plugin. Nothing is being saved or overwritten in the meantime.`;
    case "unreadable":
      return `Settings in "${issue.folder}" could not be read and may be damaged. Nothing is being saved or overwritten. Check that folder, named in Settings > Storage, or restore a backup, then reload the plugin.`;
    case "error":
      return "Settings could not be read. Nothing is being saved or overwritten. Check the folder named in Settings > Storage or restore a backup, then reload the plugin.";
  }
}
