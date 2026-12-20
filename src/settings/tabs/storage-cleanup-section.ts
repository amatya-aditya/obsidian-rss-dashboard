/** Clean up rows of the storage health report (#319). */
import { Notice, Setting, type App } from "obsidian";
import type {
  CleanupOutcome,
  CleanupPlan,
  CleanupPlanResult,
} from "../../services/storage-cleanup";
import type { StorageHealthReport } from "../../services/storage-health-check";
import { StorageCleanupModal } from "../modals/storage-cleanup-modal";

export interface StorageCleanupApi {
  getBlockReason(): string | null;
  planOrphans(): Promise<CleanupPlanResult>;
  runOrphans(plan: CleanupPlan): Promise<CleanupOutcome>;
  planLegacy(): Promise<CleanupPlanResult>;
  runLegacy(plan: CleanupPlan): Promise<CleanupOutcome>;
}

function count(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

function describeOutcome(outcome: CleanupOutcome): string[] {
  if (outcome.kind === "blocked") {
    return [`Nothing was moved: ${outcome.reason}`];
  }
  const lines = [
    `Moved ${count(outcome.moved.length, "file", "files")} to the trash.`,
  ];
  if (outcome.skipped.length > 0) {
    lines.push(
      `${count(outcome.skipped.length, "file was", "files were")} left alone because ${
        outcome.skipped.length === 1 ? "it" : "they"
      } changed or no longer qualified.`,
    );
  }
  if (outcome.failed.length > 0) {
    lines.push(
      `${count(outcome.failed.length, "file", "files")} could not be moved. Run Clean up again to retry:`,
      ...outcome.failed.map((entry) => `${entry.path}: ${entry.reason}`),
    );
  }
  return lines;
}

interface CleanupPlugin {
  app?: App;
  storageCleanup?: StorageCleanupApi;
}

interface CleanupRow {
  title: string;
  desc: string;
  plan: () => Promise<CleanupPlanResult>;
  execute: (plan: CleanupPlan) => Promise<CleanupOutcome>;
}

export function createCleanupRows(
  containerEl: HTMLElement,
  plugin: CleanupPlugin,
  rerun: () => Promise<void>,
): { render(report: StorageHealthReport): Promise<void> } {
  let cleaning = false;
  let lastOutcome: string[] = [];

  const renderOutcome = (): void => {
    if (lastOutcome.length === 0) return;
    const outcomeEl = containerEl.createDiv(
      "rss-dashboard-storage-cleanup-result",
    );
    for (const line of lastOutcome) outcomeEl.createEl("p", { text: line });
  };

  const confirmAndRun = async (row: CleanupRow, app: App): Promise<void> => {
    const planned = await row.plan();
    if (planned.kind === "blocked") {
      new Notice(planned.reason);
      return;
    }
    const { plan } = planned;
    if (plan.files.length === 0) {
      new Notice(
        plan.skipped.length > 0
          ? `Nothing to move yet: ${count(plan.skipped.length, "file was", "files were")} modified in the last 7 days, or couldn't be read. Try again once they are older than 7 days.`
          : "Nothing to move.",
      );
      return;
    }
    if (!(await new StorageCleanupModal(app, plan).confirm())) return;
    lastOutcome = describeOutcome(await row.execute(plan));
    new Notice(lastOutcome[0] ?? "Cleanup finished.");
    cleaning = false;
    await rerun();
  };

  const addRow = (row: CleanupRow, api: StorageCleanupApi, app: App): void => {
    const blocked = api.getBlockReason();
    new Setting(containerEl)
      .setName(row.title)
      .setDesc(row.desc)
      .addButton((button) => {
        button.setButtonText("Clean up…");
        button.buttonEl.disabled = blocked !== null;
        if (blocked) button.setTooltip(blocked);
        button.onClick(() => {
          if (cleaning) return;
          cleaning = true;
          button.buttonEl.disabled = true;
          void confirmAndRun(row, app)
            .catch((error: unknown) => {
              new Notice(
                `Cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            })
            .finally(() => {
              cleaning = false;
              button.buttonEl.disabled = false;
            });
        });
      });
  };

  return {
    async render(report): Promise<void> {
      renderOutcome();
      const api = plugin.storageCleanup;
      const app = plugin.app;
      if (!api || !app) return;
      if (report.orphans.length > 0) {
        addRow(
          {
            title: "Clean up possible orphan shards",
            desc: "Moves possible orphan shards to the trash after you confirm. Other unrecognized files are never moved, and files changed in the last 7 days are skipped.",
            plan: () => api.planOrphans(),
            execute: (plan) => api.runOrphans(plan),
          },
          api,
          app,
        );
      }
      const legacy = await api.planLegacy();
      if (legacy.kind !== "plan") return;
      const found = legacy.plan.files.length + legacy.plan.skipped.length;
      if (found === 0) return;
      addRow(
        {
          title: "Old default storage folder",
          desc: `Possible recovery copy: ${count(found, "file", "files")} in ${legacy.plan.folder} that this plugin no longer uses. Migration keeps the source data, so check you don't need it first.`,
          plan: () => api.planLegacy(),
          execute: (plan) => api.runLegacy(plan),
        },
        api,
        app,
      );
    },
  };
}
