/** The storage recovery notice at the top of the settings root. */
import type { SettingDefinitionGroup } from "obsidian";
import {
  renderStagedStorageRecoveryStatus,
  type StorageRecoveryHost,
} from "../components/staged-storage-recovery-status";
import { asContainer } from "./setting-rows";

/** Empty unless synced storage files are missing or still arriving. */
export function createRecoveryNotice(
  plugin: StorageRecoveryHost,
): SettingDefinitionGroup[] {
  if (!plugin.stagedArrivalRecoveryIssues?.length) return [];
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
            renderStagedStorageRecoveryStatus(containerEl, plugin);
          },
        },
      ],
    },
  ];
}
