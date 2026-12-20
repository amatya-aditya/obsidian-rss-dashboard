import { describe, expect, it, vi } from "vitest";
import { testFreshRssConnection } from "../../../src/services/freshrss-connection-manager";

describe("FreshRSS connection setup orchestration", () => {
  it("does not request without a resolvable reference and preserves the reference", async () => {
    const settings = {
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "managed-secret-id",
      status: "connected" as const,
    };
    const requestTest = vi.fn();
    const saveSettings = vi.fn().mockResolvedValue(undefined);
    const status = await testFreshRssConnection({
      settings,
      secretStorage: { getSecret: () => null },
      connectionService: { testConnection: requestTest },
      getScopeRepository: () => ({ activate: vi.fn() }),
      ensureSidecarFolder: vi.fn(),
      saveSettings,
    });
    expect(status).toBe("secret-unavailable");
    expect(settings.credentialReference).toBe("managed-secret-id");
    expect(requestTest).not.toHaveBeenCalled();
    expect(saveSettings).toHaveBeenCalledOnce();
  });

  it("reports SecretStorage read errors without making a request", async () => {
    const requestTest = vi.fn();
    const settings = {
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "managed-secret-id",
      status: "connected" as const,
    };
    await expect(
      testFreshRssConnection({
        settings,
        secretStorage: {
          getSecret: () => {
            throw new Error("unavailable");
          },
        },
        connectionService: { testConnection: requestTest },
        getScopeRepository: () => ({ activate: vi.fn() }),
        ensureSidecarFolder: vi.fn(),
        saveSettings: vi.fn().mockResolvedValue(undefined),
      }),
    ).resolves.toBe("secret-read-error");
    expect(requestTest).not.toHaveBeenCalled();
  });

  it("does not activate scope or overwrite status after settings change mid-request", async () => {
    let finishRequest:
      | ((value: {
          outcome: "connected";
          scope: { endpoint: string; remoteUserId: string };
        }) => void)
      | undefined;
    const settings = {
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "managed-secret-id",
      status: "test-required" as const,
    };
    const activate = vi.fn();
    const pending = testFreshRssConnection({
      settings,
      secretStorage: { getSecret: () => '{"username":"u","apiPassword":"p"}' },
      connectionService: {
        testConnection: () =>
          new Promise((resolve) => {
            finishRequest = resolve;
          }),
      },
      getScopeRepository: () => ({ activate }),
      ensureSidecarFolder: vi.fn(),
      saveSettings: vi.fn().mockResolvedValue(undefined),
      isCurrent: () => false,
    });
    finishRequest?.({
      outcome: "connected",
      scope: { endpoint: settings.endpoint, remoteUserId: "remote" },
    });
    await expect(pending).resolves.toBe("test-required");
    expect(activate).not.toHaveBeenCalled();
    expect(settings.status).toBe("test-required");
  });

  describe("local storage failures after successful authentication", () => {
    const scope = {
      endpoint: "https://reader.example.test/greader.php",
      remoteUserId: "user-1",
    };
    function run(overrides: {
      ensureSidecarFolder?: () => Promise<void>;
      activate?: () => Promise<{ outcome: "activated" | "sidecar-invalid" }>;
    }) {
      const settings = {
        endpoint: scope.endpoint,
        credentialReference: "managed-secret-id",
        status: "test-required" as const,
      };
      return testFreshRssConnection({
        settings,
        secretStorage: {
          getSecret: () => '{"username":"u","apiPassword":"p"}',
        },
        connectionService: {
          testConnection: vi
            .fn()
            .mockResolvedValue({ outcome: "connected", scope }),
        },
        getScopeRepository: () => ({
          activate:
            overrides.activate ??
            vi.fn().mockResolvedValue({
              outcome: "activated",
            }),
        }),
        ensureSidecarFolder:
          overrides.ensureSidecarFolder ?? vi.fn().mockResolvedValue(undefined),
        saveSettings: vi.fn().mockResolvedValue(undefined),
      });
    }

    it("reports storage-failed when the sidecar folder cannot be created", async () => {
      await expect(
        run({ ensureSidecarFolder: () => Promise.reject(new Error("disk")) }),
      ).resolves.toBe("storage-failed");
    });

    it("reports storage-failed when scope activation throws", async () => {
      await expect(
        run({ activate: () => Promise.reject(new Error("disk")) }),
      ).resolves.toBe("storage-failed");
    });

    it("reports storage-failed when the sidecar cannot be activated", async () => {
      await expect(
        run({
          activate: () => Promise.resolve({ outcome: "sidecar-invalid" }),
        }),
      ).resolves.toBe("storage-failed");
    });
  });
});
