import { setIcon } from "obsidian";

/** The plugin, as far as the recovery status needs it. */
export interface StorageRecoveryHost {
  stagedArrivalRecoveryIssues?: readonly string[];
  retryStagedStorageRecovery?(): Promise<void>;
  /** Set when `user-state.json` is missing or damaged (#2268). */
  userStateRecovery?: { hasCopy: boolean } | null;
  restoreUserState?(source: "copy"): Promise<void>;
  startWithEmptyUserState?(): Promise<void>;
}

/** Persistent status for a v2 vault whose files are missing or damaged. */
export function renderStagedStorageRecoveryStatus(
  parent: HTMLElement,
  host: StorageRecoveryHost,
): HTMLElement | null {
  const issues = host.stagedArrivalRecoveryIssues ?? [];
  if (issues.length === 0) return null;
  const status = parent.createDiv({
    cls: "rss-staged-storage-recovery-status",
    attr: { role: "alert", "aria-label": "Storage recovery status" },
  });
  const heading = status.createDiv({
    cls: "rss-staged-storage-recovery-status-heading",
  });
  const icon = heading.createSpan({
    cls: "rss-staged-storage-recovery-status-icon",
    attr: { "aria-hidden": "true" },
  });
  setIcon(icon, "alert-triangle");
  heading.createEl("strong", { text: "Storage recovery in progress" });
  status.createEl("p", {
    text: "This vault is read-only while shard storage v2 files arrive. Changes are not being saved. Restore the listed files from a trusted device, then retry or wait for automatic revalidation.",
  });
  const list = status.createEl("ul");
  for (const issue of issues) list.createEl("li", { text: issue });
  const marks = host.userStateRecovery;
  if (marks) {
    status.createEl("p", {
      text: marks.hasCopy
        ? "Read, starred, saved and tag marks are stored in user-state.json. If that file is not still syncing, you can restore an older copy from this device."
        : "Read, starred, saved and tag marks are stored in user-state.json. If you cannot get that file back, you can start with empty marks.",
    });
  }
  const actions = status.createDiv({
    cls: "rss-staged-storage-recovery-status-actions",
  });
  let isRunning = false;
  const run = async (action: () => Promise<void> | undefined) => {
    if (isRunning) return;
    isRunning = true;
    try {
      await action();
    } finally {
      isRunning = false;
    }
  };
  const addAction = (text: string, action: () => Promise<void> | undefined) =>
    actions
      .createEl("button", { text })
      .addEventListener("click", () => void run(action));
  addAction("Retry validation", () => host.retryStagedStorageRecovery?.());
  if (marks?.hasCopy) {
    addAction("Restore older copy", () => host.restoreUserState?.("copy"));
  }
  if (marks) {
    addAction("Start with empty marks", () => host.startWithEmptyUserState?.());
  }
  return status;
}
