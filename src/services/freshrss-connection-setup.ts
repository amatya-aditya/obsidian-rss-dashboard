import { normalizePath, requestUrl, type App } from "obsidian";
import type {
  FreshRssConnectionStatus,
  FreshRssSettings,
  RssDashboardSettings,
} from "../types/types";
import {
  ensureMetadataFolderExists,
  getMetadataPath,
} from "./metadata-location";
import { testFreshRssConnection } from "./freshrss-connection-manager";
import {
  canonicalizeFreshRssEndpoint,
  FreshRssConnectionService,
} from "./freshrss-connection-service";
import { FreshRssConnectionScopeRepository } from "./freshrss-connection-scope-repository";

export class FreshRssConnectionSetup {
  private generation = 0;
  private activationTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly app: App,
    private readonly getSettings: () => RssDashboardSettings,
    private readonly saveSettings: () => Promise<void>,
  ) {}

  public async saveConfiguration(
    endpoint: string,
    credentialReference: string,
  ): Promise<void> {
    const normalizedEndpoint = endpoint.trim()
      ? canonicalizeFreshRssEndpoint(endpoint)
      : "";
    const settings = this.getSettings();
    const previous = settings.freshRss;
    settings.freshRss = {
      endpoint: normalizedEndpoint,
      credentialReference,
      status:
        previous?.endpoint === normalizedEndpoint &&
        previous.credentialReference === credentialReference
          ? previous.status
          : credentialReference
            ? "test-required"
            : "credentials-unconfigured",
    };
    this.generation += 1;
    await this.saveSettings();
  }

  public async testConnection(): Promise<FreshRssConnectionStatus> {
    const pluginSettings = this.getSettings();
    const settings: FreshRssSettings = pluginSettings.freshRss ?? {
      endpoint: "",
      credentialReference: "",
      status: "credentials-unconfigured",
    };
    pluginSettings.freshRss ??= settings;
    const generation = ++this.generation;
    const metadataPath = getMetadataPath(pluginSettings);
    const storageMode = pluginSettings.storageMode;
    const metadataStorageMode = pluginSettings.metadataStorageMode;
    const metadataStorageFolder = pluginSettings.metadataStorageFolder;
    const metadataStorageSchemaVersion =
      pluginSettings.metadataStorageSchemaVersion;
    const isStorageReady =
      storageMode === "vault-shards-v2" &&
      metadataStorageMode === "vault-location" &&
      metadataStorageSchemaVersion >= 2 &&
      Boolean(metadataPath);
    const isCurrent = () => {
      const current = this.getSettings();
      return (
        generation === this.generation &&
        current === pluginSettings &&
        current.freshRss === settings &&
        current.storageMode === storageMode &&
        current.metadataStorageMode === metadataStorageMode &&
        current.metadataStorageFolder === metadataStorageFolder &&
        current.metadataStorageSchemaVersion === metadataStorageSchemaVersion &&
        getMetadataPath(current) === metadataPath
      );
    };
    if (!isStorageReady || !metadataPath) {
      if (isCurrent()) {
        settings.status = "storage-migration-required";
        await this.saveSettings();
      }
      return settings.status;
    }

    const sidecarPath = normalizePath(`${metadataPath}/freshrss-state.json`);
    return testFreshRssConnection({
      settings,
      secretStorage: this.app.secretStorage,
      connectionService: new FreshRssConnectionService({
        request: async (request) => {
          const response = await requestUrl({ ...request, throw: false });
          return { status: response.status, text: response.text };
        },
      }),
      getScopeRepository: () =>
        this.createQueuedScopeRepository(sidecarPath, metadataPath, generation),
      ensureSidecarFolder: () =>
        ensureMetadataFolderExists(this.app, pluginSettings),
      saveSettings: this.saveSettings,
      isCurrent,
    });
  }

  private createQueuedScopeRepository(
    sidecarPath: string,
    metadataPath: string,
    generation: number,
  ): Pick<FreshRssConnectionScopeRepository, "activate"> {
    const repository = new FreshRssConnectionScopeRepository(
      this.app.vault.adapter,
      {
        sidecarPath,
        createQuarantinePath: () =>
          normalizePath(
            `${metadataPath}/freshrss-state.quarantine-${Date.now()}-${generation}.json`,
          ),
      },
    );
    return {
      activate: (scope, isCurrent) => {
        const activation = this.activationTail.then(() =>
          repository.activate(scope, isCurrent),
        );
        this.activationTail = activation.then(
          () => undefined,
          () => undefined,
        );
        return activation;
      },
    };
  }
}
