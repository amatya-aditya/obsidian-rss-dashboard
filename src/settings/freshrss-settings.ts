import { Notice, SecretComponent } from "obsidian";
import type {
  App,
  ButtonComponent,
  Setting,
  SettingDefinitionPage,
} from "obsidian";
import { canonicalizeFreshRssEndpoint } from "../services/freshrss-connection-service";
import { copyTextToClipboard } from "../utils/export-utils";
import {
  createTwoWayRow,
  type FreshRssTwoWaySettingsOwner,
} from "./freshrss-two-way-settings";
import type {
  FreshRssConnectionStatus,
  FreshRssSettings,
} from "../types/types";

interface FreshRssSettingsOwner extends FreshRssTwoWaySettingsOwner {
  app: App;
  settings: FreshRssTwoWaySettingsOwner["settings"];
  isStorageWriteBlocked: boolean;
  isReadOnlyStorage: boolean;
  isMultiFeedRefreshActive: boolean;
  saveFreshRssConfiguration(endpoint: string, reference: string): Promise<void>;
  testFreshRssConnection(): Promise<FreshRssConnectionStatus>;
}

const CONNECTION_MESSAGES: Record<FreshRssConnectionStatus, string> = {
  "storage-migration-required":
    "Upgrade to Shard v2 with vault-location metadata before connecting.",
  "credentials-unconfigured":
    "Select a SecretStorage reference, then test the connection.",
  "secret-unavailable":
    "The selected secret is unavailable. Select a valid SecretStorage reference.",
  "secret-read-error":
    "The selected secret could not be read. Re-select the reference and try again.",
  "test-required": "Test the connection to use this configuration.",
  "credentials-rejected":
    "FreshRSS rejected the credentials. Check the secret and test again.",
  "secret-invalid":
    "The selected secret must be a JSON object with username and apiPassword fields.",
  "server-unavailable":
    "FreshRSS could not be reached. Check the endpoint and server, then test again.",
  "storage-failed":
    "FreshRSS accepted the connection, but the vault could not save it. Check vault storage and test again.",
  connected: "Connected. Use dashboard refresh to pull articles.",
};

const REFRESH_RUNNING_MESSAGE =
  "Wait for the current refresh to finish, then test the connection.";
const UNSAVED_MESSAGE =
  "Changes are not saved. Test the connection to apply them.";
const READ_ONLY_STORAGE_MESSAGE =
  "This vault's storage is read-only. Migrate to shard storage v2 in Storage settings to change the connection.";
const FILES_ARRIVING_MESSAGE =
  "This vault is read-only while shard storage v2 files arrive. Change the connection after they arrive.";
const INVALID_ENDPOINT_MESSAGE =
  "Enter a valid FreshRSS API endpoint, then test again.";
const SAVE_FAILED_MESSAGE =
  "The connection settings could not be saved. Check vault storage and test again.";

const GUIDE_URL =
  "https://github.com/amatya-aditya/obsidian-rss-dashboard/blob/master/docs/user/freshrss-guide.md";
const GUIDE_DESCRIPTION =
  "How to prepare your server, create the secret and connect.";
const GUIDE_ROW = {
  name: "FreshRSS setup guide",
  desc: GUIDE_DESCRIPTION,
  render: renderGuideLink,
};

const SECRET_ROW_DESCRIPTION =
  "Link an Obsidian secret that holds your username and API password. Copy the template, paste it into the Secret field and fill in both values.";
/** Always the empty form; stored credentials never reach the clipboard. */
const CREDENTIALS_TEMPLATE = '{ "username": "", "apiPassword": "" }';

async function copyCredentialsTemplate(): Promise<void> {
  const result = await copyTextToClipboard(CREDENTIALS_TEMPLATE);
  new Notice(
    result === "copied"
      ? "Template copied. Paste it into the Secret field and fill in both values."
      : "The template could not be copied. The setup guide shows it.",
  );
}

function renderGuideLink(setting: Setting): void {
  setting.setName("FreshRSS setup guide").setDesc(GUIDE_DESCRIPTION);
  setting.controlEl.createEl("a", {
    text: "Open the guide",
    href: GUIDE_URL,
  });
}

function formatPullTime(value?: number): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Date(value).toLocaleString()
    : "none recorded";
}

function describePullStatus(settings?: FreshRssSettings): string {
  const attempt = settings?.lastPullAttemptAt;
  const success = settings?.lastSuccessfulPullAt;
  const pending =
    typeof attempt === "number" &&
    Number.isFinite(attempt) &&
    (typeof success !== "number" ||
      !Number.isFinite(success) ||
      attempt > success);
  const guidance = pending
    ? " The latest attempt has no recorded success. If no pull is in progress, refresh again to continue or check the server."
    : "";
  return `Last pull attempt: ${formatPullTime(attempt)}. Last successful pull: ${formatPullTime(success)}. Use dashboard refresh to pull articles.${guidance}`;
}

/** Saves changed settings, then tests; messages never carry exception text. */
async function runConnectionTest(
  owner: FreshRssSettingsOwner,
  endpoint: string,
  reference: string,
): Promise<{ message: string; tested: boolean }> {
  let normalizedEndpoint: string;
  try {
    normalizedEndpoint = endpoint.trim()
      ? canonicalizeFreshRssEndpoint(endpoint)
      : "";
  } catch {
    return { message: INVALID_ENDPOINT_MESSAGE, tested: false };
  }
  const saved = owner.settings.freshRss;
  if (
    !saved ||
    saved.endpoint !== normalizedEndpoint ||
    saved.credentialReference !== reference
  ) {
    try {
      await owner.saveFreshRssConfiguration(endpoint, reference);
    } catch {
      return { message: SAVE_FAILED_MESSAGE, tested: false };
    }
  }
  try {
    const result = await owner.testFreshRssConnection();
    return { message: CONNECTION_MESSAGES[result], tested: true };
  } catch {
    return { message: SAVE_FAILED_MESSAGE, tested: false };
  }
}

/** Such a message needs no override: the row follows later status changes. */
function isSavedStatusMessage(
  owner: FreshRssSettingsOwner,
  message: string,
): boolean {
  const status = owner.settings.freshRss?.status;
  return status !== undefined && CONNECTION_MESSAGES[status] === message;
}

/** Keeps a row's description current while it is on screen. */
function keepDescriptionCurrent(
  setting: Setting,
  describe: () => string,
): () => void {
  const update = () => {
    const next = describe();
    if (setting.descEl.textContent !== next) setting.setDesc(next);
  };
  update();
  const timer = window.setInterval(() => {
    const ownerWindow = setting.settingEl.ownerDocument.defaultView;
    if (!setting.settingEl.isConnected || !ownerWindow || ownerWindow.closed) {
      window.clearInterval(timer);
      return;
    }
    update();
  }, 1000);
  return () => window.clearInterval(timer);
}

function renderPullStatus(
  setting: Setting,
  owner: FreshRssSettingsOwner,
): () => void {
  setting.setName("FreshRSS pull status");
  return keepDescriptionCurrent(setting, () =>
    describePullStatus(owner.settings.freshRss),
  );
}

function renderEndpoint(
  setting: Setting,
  owner: FreshRssSettingsOwner,
  endpoint: string,
  onChange: (value: string) => void,
): void {
  setting
    .setName("FreshRSS endpoint")
    .setDesc(
      "Enter your API endpoint. Changes apply when you test the connection.",
    );
  setting.addText((text) => {
    text.inputEl.setAttribute("aria-label", "FreshRSS endpoint");
    text.inputEl.setAttribute("inputmode", "url");
    text.inputEl.setAttribute("spellcheck", "false");
    text.inputEl.setAttribute("autocapitalize", "off");
    text.inputEl.setAttribute("autocorrect", "off");
    text
      .setPlaceholder("https://example.com/api/greader.php")
      .setValue(endpoint)
      .setDisabled(owner.isStorageWriteBlocked)
      .onChange(onChange);
  });
}

/** The template button sits beside the secret, where its text is pasted. */
function renderSecretReference(
  setting: Setting,
  owner: FreshRssSettingsOwner,
  reference: string,
  onChange: (value: string) => void,
): void {
  setting.setName("SecretStorage reference").setDesc(SECRET_ROW_DESCRIPTION);
  if (owner.isStorageWriteBlocked) return;
  setting.addButton((button) =>
    button.setButtonText("Copy template").onClick(() => {
      void copyCredentialsTemplate();
    }),
  );
  new SecretComponent(owner.app, setting.controlEl)
    .setValue(reference)
    .onChange((value) => onChange(value ?? ""));
}

/** Native settings page: the secret component holds only the reference. */
export function createFreshRssSettingsPage(
  owner: FreshRssSettingsOwner,
): SettingDefinitionPage {
  let endpoint = "";
  let reference = "";
  let revision = 0;
  let edited = false;
  let busy = false;
  let notice: string | null = null;
  const statusRows = new Set<Setting>();
  const testButtons = new Set<ButtonComponent>();
  const currentMessage = () => {
    if (owner.isStorageWriteBlocked) {
      return owner.isReadOnlyStorage
        ? READ_ONLY_STORAGE_MESSAGE
        : FILES_ARRIVING_MESSAGE;
    }
    if (notice === REFRESH_RUNNING_MESSAGE && !owner.isMultiFeedRefreshActive) {
      notice = edited ? UNSAVED_MESSAGE : null;
    }
    return (
      notice ??
      CONNECTION_MESSAGES[
        owner.settings.freshRss?.status ?? "credentials-unconfigured"
      ]
    );
  };
  // Unsaved edits win; otherwise rows show what settings hold now.
  const loadFromSettings = () => {
    if (edited) return;
    endpoint = owner.settings.freshRss?.endpoint ?? "";
    reference = owner.settings.freshRss?.credentialReference ?? "";
    if (!busy) notice = null;
  };
  const setMessage = (value: string) => {
    notice = value;
    for (const row of statusRows) row.setDesc(value);
  };
  const setBusy = (value: boolean) => {
    busy = value;
    for (const button of testButtons) {
      button.setDisabled(value || owner.isStorageWriteBlocked);
    }
  };
  const changed = () => {
    revision++;
    edited = true;
    setMessage(UNSAVED_MESSAGE);
  };
  const testConnection = async () => {
    if (busy) return;
    if (owner.isStorageWriteBlocked) {
      for (const row of statusRows) row.setDesc(currentMessage());
      return;
    }
    if (owner.isMultiFeedRefreshActive) {
      setMessage(REFRESH_RUNNING_MESSAGE);
      return;
    }
    setBusy(true);
    const testedRevision = revision;
    const testedEndpoint = endpoint;
    const testedReference = reference;
    setMessage("Testing the connection…");
    try {
      const outcome = await runConnectionTest(
        owner,
        testedEndpoint,
        testedReference,
      );
      if (revision !== testedRevision) return;
      if (outcome.tested) edited = false;
      setMessage(outcome.message);
      if (isSavedStatusMessage(owner, outcome.message)) notice = null;
    } finally {
      setBusy(false);
    }
  };
  return {
    type: "page",
    name: "FreshRSS",
    items: [
      GUIDE_ROW,
      {
        name: "FreshRSS endpoint",
        desc: "Enter your API endpoint. Changes apply when you test the connection.",
        render: (setting) => {
          loadFromSettings();
          renderEndpoint(setting, owner, endpoint, (value) => {
            endpoint = value;
            changed();
          });
        },
      },
      {
        name: "SecretStorage reference",
        desc: SECRET_ROW_DESCRIPTION,
        render: (setting) => {
          loadFromSettings();
          renderSecretReference(setting, owner, reference, (value) => {
            reference = value;
            changed();
          });
        },
      },
      {
        name: "Test connection",
        desc: "Save the endpoint and reference, then test the FreshRSS connection.",
        render: (setting) => {
          loadFromSettings();
          setting.setName("Test connection").setDesc(currentMessage());
          // Controls locked at render stay locked, so their reason stays too.
          const stopUpdating = owner.isStorageWriteBlocked
            ? undefined
            : keepDescriptionCurrent(setting, currentMessage);
          setting.descEl.setAttribute("aria-live", "polite");
          statusRows.add(setting);
          let testButton: ButtonComponent | undefined;
          setting.addButton((button) => {
            testButton = button;
            testButtons.add(button);
            button
              .setButtonText("Test connection")
              .setDisabled(busy || owner.isStorageWriteBlocked)
              .onClick(() => {
                void testConnection();
              });
          });
          return () => {
            stopUpdating?.();
            statusRows.delete(setting);
            if (testButton) testButtons.delete(testButton);
          };
        },
      },
      {
        name: "FreshRSS pull status",
        desc: "The most recent FreshRSS pull attempt and successful pull.",
        render: (setting) => renderPullStatus(setting, owner),
      },
      createTwoWayRow(owner),
    ],
  };
}
