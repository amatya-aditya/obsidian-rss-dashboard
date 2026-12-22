/** The storage recovery notice at the top of the settings root. */
import type { SettingDefinitionGroup } from "obsidian";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import { asContainer } from "./setting-rows";

export interface RecoveryNoticePlugin {
  stagedArrivalRecoveryIssues?: readonly string[];
  retryStagedStorageRecovery(): Promise<void>;
}

/** Empty unless synced storage files are missing or still arriving. */
export function createRecoveryNotice(
  plugin: RecoveryNoticePlugin,
): SettingDefinitionGroup[] {
  const issues = plugin.stagedArrivalRecoveryIssues;
  if (!issues?.length) return [];
  return [
    {
      type: "group",
      items: [
        {
          name: "Storage recovery status",
          searchable: false,
          render: (setting) => {
            const containerEl = asContainer(setting);
            // The surface class is what the notice's own styles are scoped to.
            containerEl.addClass(
              "rss-dashboard-settings-surface",
              "rss-dashboard-settings-recovery-notice",
            );
            renderStagedStorageRecoveryStatus(containerEl, {
              issues,
              onRetry: () => void plugin.retryStagedStorageRecovery(),
            });
          },
        },
      ],
    },
  ];
}
