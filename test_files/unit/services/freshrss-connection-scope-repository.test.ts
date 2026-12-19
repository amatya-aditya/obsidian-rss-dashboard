import { describe, expect, it, vi } from "vitest";
import {
  FreshRssConnectionScopeRepository,
  type FreshRssConnectionScopeStore,
} from "../../../src/services/freshrss-connection-scope-repository";
import type { FreshRssConnectionScope } from "../../../src/services/freshrss-connection-service";

const scope: FreshRssConnectionScope = {
  endpoint: "https://reader.example.test/greader.php",
  remoteUserId: "remote-user",
};

function createStore(initial: string | null = null) {
  let contents = initial;
  const files = new Map<string, string>();
  const store: FreshRssConnectionScopeStore = {
    exists: vi.fn(async () => contents !== null),
    read: vi.fn(async () => {
      if (contents === null) throw new Error("missing file");
      return contents;
    }),
    write: vi.fn(async (path, value) => {
      if (path === "sidecar.json") contents = value;
      else files.set(path, value);
    }),
  };
  return {
    store,
    files,
    getContents: () => contents,
    setContents: (value: string) => {
      contents = value;
    },
  };
}

describe("FreshRSS connection scope repository", () => {
  it("creates a version-2 sidecar without credential or token fields", async () => {
    const { store, getContents } = createStore();
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(repository.activate(scope)).resolves.toEqual({
      outcome: "activated",
    });
    const sidecar = JSON.parse(getContents() ?? "{}") as Record<
      string,
      unknown
    >;
    expect(sidecar).toMatchObject({ version: 2, scope });
    expect(sidecar.continuations).toEqual([]);
    expect(sidecar).not.toHaveProperty("credential");
    expect(sidecar).not.toHaveProperty("authToken");
    expect(sidecar).not.toHaveProperty("writeToken");
  });

  it("preserves an existing sidecar when the validated scope is unchanged", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(repository.activate(scope)).resolves.toEqual({
      outcome: "activated",
    });
    expect(store.write).not.toHaveBeenCalled();
  });

  it("reads a pre-continuation sidecar as having no saved page cursor", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(repository.read(scope)).resolves.toMatchObject({
      continuations: [],
    });
  });

  it.each([
    { headMarkers: [{ remoteSubscriptionId: "feed/6" }] },
    { headMarkers: "article/1" },
    {
      continuations: [
        {
          remoteSubscriptionId: "feed/6",
          cursor: "1",
          stopAtRemoteArticleId: 7,
        },
      ],
    },
  ])("rejects malformed pull progress %j", async (progress) => {
    const { store } = createStore(
      JSON.stringify({
        version: 2,
        scope,
        pendingFacetMutations: [],
        feedBindings: [],
        articleBindings: [],
        checkpoints: [],
        ...progress,
      }),
    );
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(repository.read(scope)).resolves.toBeNull();
  });

  it("quarantines a prior scope before activating a different one", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store, files, getContents } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });
    const nextScope = { ...scope, remoteUserId: "another-user" };

    await expect(repository.activate(nextScope)).resolves.toEqual({
      outcome: "activated",
    });
    expect(files.get("quarantine.json")).toBe(existing);
    expect(JSON.parse(getContents() ?? "{}")).toMatchObject({
      scope: nextScope,
    });
  });

  it("preserves and reports a malformed sidecar instead of overwriting it", async () => {
    const malformed = "not-json";
    const { store, files, getContents } = createStore(malformed);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(repository.activate(scope)).resolves.toEqual({
      outcome: "sidecar-invalid",
    });
    expect(files.get("quarantine.json")).toBe(malformed);
    expect(getContents()).toBe(malformed);
  });

  it("reads and updates sync bindings while preserving unrelated sidecar state", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [{ keep: "pending" }],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
      extensionState: { keep: true },
    });
    const { store, getContents } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });
    const active = await repository.read(scope);

    expect(active).toMatchObject({ scope, extensionState: { keep: true } });
    await repository.write({
      ...active!,
      feedBindings: [{ feedId: "local-feed", remoteSubscriptionId: "feed/6" }],
      articleBindings: [
        {
          feedId: "local-feed",
          guid: "article/42",
          remoteArticleId: "article/42",
        },
      ],
      checkpoints: [{ remoteSubscriptionId: "feed/6", completedAtMs: 123 }],
    });

    expect(JSON.parse(getContents() ?? "{}")).toMatchObject({
      scope,
      pendingFacetMutations: [{ keep: "pending" }],
      feedBindings: [{ feedId: "local-feed", remoteSubscriptionId: "feed/6" }],
      articleBindings: [
        {
          feedId: "local-feed",
          guid: "article/42",
          remoteArticleId: "article/42",
        },
      ],
      checkpoints: [{ remoteSubscriptionId: "feed/6", completedAtMs: 123 }],
      extensionState: { keep: true },
    });
  });

  it("restores prior progress when a sidecar write silently stores invalid data", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store, getContents, setContents } = createStore(existing);
    vi.spyOn(store, "write").mockImplementationOnce(async (path) => {
      if (path === "sidecar.json") setContents("");
    });
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });
    const active = await repository.read(scope);

    await expect(
      repository.write({
        ...active!,
        feedBindings: [
          { feedId: "local-feed", remoteSubscriptionId: "feed/6" },
        ],
        articleBindings: [
          {
            feedId: "local-feed",
            guid: "article/42",
            remoteArticleId: "article/42",
          },
        ],
        checkpoints: [{ remoteSubscriptionId: "feed/6", completedAtMs: 123 }],
      }),
    ).rejects.toThrow("FreshRSS sync sidecar write could not be verified.");

    expect(getContents()).toBe(existing);
    expect(store.write).toHaveBeenCalledTimes(2);
  });

  it("refuses to read a sidecar for another account scope", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });

    await expect(
      repository.read({ ...scope, remoteUserId: "other-user" }),
    ).resolves.toBeNull();
  });

  it("refuses to write when the sidecar has moved to another account scope", async () => {
    const existing = JSON.stringify({
      version: 2,
      scope,
      pendingFacetMutations: [],
      feedBindings: [],
      articleBindings: [],
      checkpoints: [],
    });
    const { store, getContents } = createStore(existing);
    const repository = new FreshRssConnectionScopeRepository(store, {
      sidecarPath: "sidecar.json",
      createQuarantinePath: () => "quarantine.json",
    });
    const nextScope = { ...scope, remoteUserId: "another-user" };

    await expect(
      repository.write({
        version: 2,
        scope: nextScope,
        pendingFacetMutations: [],
        feedBindings: [],
        articleBindings: [],
        checkpoints: [],
      }),
    ).rejects.toThrow("FreshRSS sync sidecar is missing or has changed scope.");
    expect(getContents()).toBe(existing);
  });
});
