import { setIcon } from "obsidian";

/** Persistent status for a v2 vault whose files are still arriving. */
export function renderStagedStorageRecoveryStatus(
  parent: HTMLElement,
  options: {
    issues?: readonly string[];
    onRetry: () => void;
  },
): HTMLElement | null {
  const issues = options.issues ?? [];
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
  status
    .createEl("button", { text: "Retry validation" })
    .addEventListener("click", options.onRetry);
  return status;
}
