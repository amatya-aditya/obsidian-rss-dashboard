import type { FreshRssConnectionStatus } from "../types/types";
import type { FreshRssConnectionService } from "./freshrss-connection-service";
import type { FreshRssConnectionScopeRepository } from "./freshrss-connection-scope-repository";

export interface FreshRssSecretStorage {
  getSecret(reference: string): string | null;
}

export interface FreshRssConnectionSettings {
  endpoint: string;
  credentialReference: string;
  status: FreshRssConnectionStatus;
}

/**
 * Whether a normal pull may start from this status. After "server-unavailable"
 * the pull re-authenticates and checks the account against the stored scope
 * before it writes anything, so it can verify a recovered server itself.
 */
export function canPullFreshRss(status?: FreshRssConnectionStatus): boolean {
  return status === "connected" || status === "server-unavailable";
}

/** Resolve a user-managed reference and test the account only when explicitly invoked. */
export async function testFreshRssConnection(input: {
  settings: FreshRssConnectionSettings;
  secretStorage: FreshRssSecretStorage;
  connectionService: Pick<FreshRssConnectionService, "testConnection">;
  getScopeRepository(): Pick<FreshRssConnectionScopeRepository, "activate">;
  ensureSidecarFolder(): Promise<void>;
  saveSettings(): Promise<void>;
  isCurrent?(): boolean;
}): Promise<FreshRssConnectionStatus> {
  const endpoint = input.settings.endpoint;
  const credentialReference = input.settings.credentialReference;
  const isCurrent = () =>
    input.settings.endpoint === endpoint &&
    input.settings.credentialReference === credentialReference &&
    (input.isCurrent?.() ?? true);
  const updateStatus = async (status: FreshRssConnectionStatus) => {
    if (!isCurrent()) return input.settings.status;
    input.settings.status = status;
    await input.saveSettings();
    return status;
  };

  if (!input.settings.credentialReference) {
    return updateStatus("credentials-unconfigured");
  }

  let credentialBundle: string | null;
  try {
    credentialBundle = input.secretStorage.getSecret(credentialReference);
  } catch {
    if (!isCurrent()) return input.settings.status;
    return updateStatus("secret-read-error");
  }
  if (!credentialBundle) return updateStatus("secret-unavailable");

  let result: Awaited<
    ReturnType<typeof input.connectionService.testConnection>
  >;
  try {
    result = await input.connectionService.testConnection({
      endpoint,
      credentialBundle,
    });
  } catch {
    if (!isCurrent()) return input.settings.status;
    return updateStatus("server-unavailable");
  }
  if (!isCurrent()) return input.settings.status;
  if (result.outcome !== "connected") return updateStatus(result.outcome);

  let activated: boolean;
  try {
    await input.ensureSidecarFolder();
    if (!isCurrent()) return input.settings.status;
    const activation = await input
      .getScopeRepository()
      .activate(result.scope, isCurrent);
    if (!isCurrent()) return input.settings.status;
    activated = activation.outcome === "activated";
  } catch {
    if (!isCurrent()) return input.settings.status;
    return updateStatus("storage-failed");
  }
  return updateStatus(activated ? "connected" : "storage-failed");
}
