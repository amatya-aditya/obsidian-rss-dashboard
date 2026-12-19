import { SecretComponent } from "obsidian";
import type { App, Setting, SettingDefinitionPage } from "obsidian";
import { canonicalizeFreshRssEndpoint } from "../services/freshrss-connection-service";
import type {
  FreshRssConnectionStatus,
  FreshRssSettings,
} from "../types/types";

interface FreshRssSettingsOwner {
  app: App;
  settings: { freshRss?: FreshRssSettings };
  isStagedArrivalReadOnly: boolean;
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
  "server-unavailable":
    "FreshRSS could not be reached. Check the endpoint and server, then test again.",
  connected: "Connected. Use dashboard refresh to pull articles.",
};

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

/** Native settings page: the secret component holds only the reference. */
export function createFreshRssSettingsPage(
  owner: FreshRssSettingsOwner,
): SettingDefinitionPage {
  let endpoint = owner.settings.freshRss?.endpoint ?? "";
  let reference = owner.settings.freshRss?.credentialReference ?? "";
  let revision = 0;
  let busy = false;
  const statusRows = new Set<Setting>();
  let message =
    CONNECTION_MESSAGES[
      owner.settings.freshRss?.status ?? "credentials-unconfigured"
    ];
  const setMessage = (value: string) => {
    message = value;
    for (const row of statusRows) row.setDesc(value);
  };
  const changed = () => {
    revision++;
    setMessage("Changes are not saved. Test the connection to apply them.");
  };
  const testConnection = async () => {
    if (busy || owner.isStagedArrivalReadOnly) return;
    busy = true;
    const testedRevision = revision;
    const testedEndpoint = endpoint;
    const testedReference = reference;
    setMessage("Testing the connection…");
    try {
      const saved = owner.settings.freshRss;
      const normalizedEndpoint = testedEndpoint.trim()
        ? canonicalizeFreshRssEndpoint(testedEndpoint)
        : "";
      if (
        !saved ||
        saved.endpoint !== normalizedEndpoint ||
        saved.credentialReference !== testedReference
      ) {
        await owner.saveFreshRssConfiguration(testedEndpoint, testedReference);
      }
      const result = await owner.testFreshRssConnection();
      if (revision === testedRevision) setMessage(CONNECTION_MESSAGES[result]);
    } catch {
      if (revision === testedRevision)
        setMessage("Check the endpoint and vault storage, then test again.");
    } finally {
      busy = false;
    }
  };
  return {
    type: "page",
    name: "FreshRSS",
    desc: "Configure a one-way FreshRSS connection",
    items: [
      {
        name: "FreshRSS endpoint",
        desc: "Enter your API endpoint. Changes apply when you test the connection.",
        render: (setting) => {
          setting
            .setName("FreshRSS endpoint")
            .setDesc(
              "Enter your API endpoint. Changes apply when you test the connection.",
            );
          setting.addText((text) => {
            text.inputEl.setAttribute("aria-label", "FreshRSS endpoint");
            text
              .setPlaceholder("https://example.com/api/greader.php")
              .setValue(endpoint)
              .setDisabled(owner.isStagedArrivalReadOnly)
              .onChange((value) => {
                endpoint = value;
                changed();
              });
          });
        },
      },
      {
        name: "SecretStorage reference",
        desc: "Link an Obsidian secret containing a JSON object with username and apiPassword fields.",
        render: (setting) => {
          setting
            .setName("SecretStorage reference")
            .setDesc(
              "Link an Obsidian secret containing a JSON object with username and apiPassword fields.",
            );
          if (owner.isStagedArrivalReadOnly) return;
          new SecretComponent(owner.app, setting.controlEl)
            .setValue(reference)
            .onChange((value) => {
              reference = value ?? "";
              changed();
            });
        },
      },
      {
        name: "Test connection",
        desc: "Save the endpoint and reference, then test the FreshRSS connection.",
        render: (setting) => {
          setting.setName("Test connection").setDesc(message);
          setting.descEl.setAttribute("aria-live", "polite");
          statusRows.add(setting);
          setting.addButton((button) =>
            button
              .setButtonText("Test connection")
              .setDisabled(owner.isStagedArrivalReadOnly)
              .onClick(() => {
                void testConnection();
              }),
          );
          return () => {
            statusRows.delete(setting);
          };
        },
      },
      {
        name: "FreshRSS pull status",
        desc: "The most recent FreshRSS pull attempt and successful pull.",
        render: (setting) => {
          setting.setName("FreshRSS pull status");
          let current = "";
          const update = () => {
            const next = describePullStatus(owner.settings.freshRss);
            if (current !== next) {
              current = next;
              setting.setDesc(next);
            }
          };
          update();
          const timer = window.setInterval(() => {
            const ownerWindow = setting.settingEl.ownerDocument.defaultView;
            if (
              !setting.settingEl.isConnected ||
              !ownerWindow ||
              ownerWindow.closed
            ) {
              window.clearInterval(timer);
              return;
            }
            update();
          }, 1000);
          return () => window.clearInterval(timer);
        },
      },
    ],
  };
}
