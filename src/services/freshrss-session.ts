import {
  authenticateFreshRss,
  identifyFreshRssUser,
  type FreshRssConnectionScope,
  type FreshRssCredentialBundle,
  type FreshRssHttpClient,
} from "./freshrss-connection-service";
import { FreshRssSyncClient } from "./freshrss-sync-client";

export interface FreshRssSessionInput {
  endpoint: string;
  credentials: FreshRssCredentialBundle;
  /** The account the stored state belongs to; another account is refused. */
  scope: FreshRssConnectionScope;
  owner: { signal: AbortSignal; throwIfInactive(): void };
}

export type FreshRssSessionResult =
  | { outcome: "open"; client: FreshRssSyncClient }
  | { outcome: "credentials-rejected" }
  | { outcome: "server-unavailable" }
  | { outcome: "scope-mismatch" };

/** Signs in and checks that the server answers for the expected account. */
export async function openFreshRssSession(
  httpClient: FreshRssHttpClient,
  input: FreshRssSessionInput,
): Promise<FreshRssSessionResult> {
  const { endpoint, owner, scope } = input;
  const authResult = await authenticateFreshRss(
    httpClient,
    endpoint,
    input.credentials,
    owner.signal,
  );
  owner.throwIfInactive();
  if (authResult.outcome !== "authenticated") {
    return { outcome: authResult.outcome };
  }

  const identityResult = await identifyFreshRssUser(
    httpClient,
    endpoint,
    authResult.authToken,
    owner.signal,
  );
  owner.throwIfInactive();
  if (identityResult.outcome !== "identified") {
    return { outcome: identityResult.outcome };
  }
  if (
    scope.endpoint !== endpoint ||
    identityResult.remoteUserId !== scope.remoteUserId
  ) {
    return { outcome: "scope-mismatch" };
  }
  return {
    outcome: "open",
    client: new FreshRssSyncClient(
      httpClient,
      endpoint,
      authResult.authToken,
      owner.signal,
    ),
  };
}
