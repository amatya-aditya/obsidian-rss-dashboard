import type { App, Setting, SettingDefinitionItem } from "obsidian";
import type { FreshRssFirstExchangePlan } from "../services/freshrss-article-state-exchange";
import type { FreshRssTwoWayComparison } from "../services/freshrss-connection-setup";
import type { FreshRssSettings, FreshRssTwoWaySettings } from "../types/types";
import { ConfirmActionModal } from "./modals/settings-modals";

type ComparedStates = Extract<
  FreshRssTwoWayComparison,
  { outcome: "compared" }
>;

export interface FreshRssTwoWaySettingsOwner {
  app: App;
  settings: {
    freshRss?: FreshRssSettings;
    freshRssTwoWay?: FreshRssTwoWaySettings;
  };
  isStorageWriteBlocked: boolean;
  isMultiFeedRefreshActive: boolean;
  compareFreshRssTwoWay(): Promise<FreshRssTwoWayComparison>;
  enableFreshRssTwoWay(comparison: ComparedStates): Promise<void>;
  disableFreshRssTwoWay(): Promise<void>;
}

const TWO_WAY_ROW = {
  name: "Sync read and starred articles in both directions",
  desc: "Off: RSS Dashboard only downloads from FreshRSS. On: read and starred articles are also exchanged at each refresh.",
};

const CONNECT_FIRST_MESSAGE =
  "Test the connection first. Then you can sync read and starred articles.";
const PULL_FIRST_MESSAGE =
  "Refresh the dashboard first, so the FreshRSS articles are here to compare. Then turn this on.";
const REFRESH_RUNNING_MESSAGE =
  "Wait for the current refresh to finish, then try again.";
const COMPARING_MESSAGE = "Comparing with FreshRSS…";
const TOO_MANY_MESSAGE =
  "FreshRSS lists more than 100,000 unread or starred articles, which is too many to compare. Two-way sync stays off.";
const COMPARE_FAILED_MESSAGE =
  "The comparison with FreshRSS failed. Nothing was changed. Test the connection, then try again.";
const SAVE_FAILED_MESSAGE =
  "The setting could not be saved. Check vault storage and try again.";

function describeChanges(read: number, starred: number): string {
  if (read === 0 && starred === 0) return "nothing changes";
  const count = (value: number, state: string) =>
    `${value} ${value === 1 ? "article becomes" : "articles become"} ${state}`;
  return [
    ...(read > 0 ? [count(read, "read")] : []),
    ...(starred > 0 ? [count(starred, "starred")] : []),
  ].join(", ");
}

function confirmPlan(app: App, plan: FreshRssFirstExchangePlan) {
  const modal = new ConfirmActionModal(app, {
    title: "Sync in both directions?",
    message:
      "An article that is read or starred on one side becomes so on both. Nothing is sent until you turn this on; the first exchange runs with the next refresh.",
    confirmLabel: "Turn on",
    isDestructive: false,
    renderPreview: (previewEl) => {
      const list = previewEl.createEl("ul");
      list.createEl("li", {
        text: `In FreshRSS: ${describeChanges(plan.serverReadCount, plan.serverStarredCount)}.`,
      });
      list.createEl("li", {
        text: `In this vault: ${describeChanges(plan.localReadCount, plan.localStarredCount)}.`,
      });
    },
  });
  const confirmed = modal.waitForClose();
  modal.open();
  return confirmed;
}

/** Returns a message when two-way sync stays off for a reason the user should know. */
async function turnOn(
  owner: FreshRssTwoWaySettingsOwner,
): Promise<string | null> {
  if (owner.settings.freshRss?.status !== "connected") {
    return CONNECT_FIRST_MESSAGE;
  }
  if (owner.isMultiFeedRefreshActive) return REFRESH_RUNNING_MESSAGE;
  let comparison: FreshRssTwoWayComparison;
  try {
    comparison = await owner.compareFreshRssTwoWay();
  } catch {
    return COMPARE_FAILED_MESSAGE;
  }
  if (comparison.outcome === "not-pulled") return PULL_FIRST_MESSAGE;
  if (comparison.outcome === "too-many") return TOO_MANY_MESSAGE;
  if (comparison.outcome === "not-started") return REFRESH_RUNNING_MESSAGE;
  if (comparison.outcome !== "compared") return COMPARE_FAILED_MESSAGE;
  if (!(await confirmPlan(owner.app, comparison.plan))) return null;
  // A pull that started meanwhile would import without the server's marks.
  if (owner.isMultiFeedRefreshActive) return REFRESH_RUNNING_MESSAGE;
  try {
    await owner.enableFreshRssTwoWay(comparison);
    return null;
  } catch {
    return SAVE_FAILED_MESSAGE;
  }
}

async function turnOff(
  owner: FreshRssTwoWaySettingsOwner,
): Promise<string | null> {
  if (owner.isMultiFeedRefreshActive) return REFRESH_RUNNING_MESSAGE;
  try {
    await owner.disableFreshRssTwoWay();
    return null;
  } catch {
    return SAVE_FAILED_MESSAGE;
  }
}

function renderTwoWayToggle(
  setting: Setting,
  owner: FreshRssTwoWaySettingsOwner,
): void {
  setting.setName(TWO_WAY_ROW.name).setDesc(TWO_WAY_ROW.desc);
  setting.descEl.setAttribute("aria-live", "polite");
  const isOn = () => owner.settings.freshRssTwoWay !== undefined;
  let busy = false;
  setting.addToggle((toggle) => {
    const change = async (wanted: boolean) => {
      // Putting the toggle back also reports a change; it then matches already.
      if (busy || wanted === isOn()) return;
      busy = true;
      toggle.setDisabled(true);
      if (wanted) setting.setDesc(COMPARING_MESSAGE);
      const message = await (wanted ? turnOn(owner) : turnOff(owner));
      setting.setDesc(message ?? TWO_WAY_ROW.desc);
      toggle.setValue(isOn());
      toggle.setDisabled(owner.isStorageWriteBlocked);
      busy = false;
    };
    toggle
      .setValue(isOn())
      .setDisabled(owner.isStorageWriteBlocked)
      .onChange((value) => {
        void change(value);
      });
  });
}

export function createTwoWayRow(
  owner: FreshRssTwoWaySettingsOwner,
): SettingDefinitionItem {
  return {
    ...TWO_WAY_ROW,
    render: (setting) => renderTwoWayToggle(setting, owner),
  };
}
