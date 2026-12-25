import { describe, expect, it } from "vitest";
import { mergeImportedSettingsGroups } from "../../../src/utils/settings-group-merge";
import { loadAndNormalizeSettings } from "../../../src/utils/settings-normalization";

describe("FreshRSS settings normalization", () => {
  it("leaves FreshRSS settings absent on vaults that have never configured it", () => {
    expect(loadAndNormalizeSettings({})).not.toHaveProperty("freshRss");
  });

  it("restores only the canonical endpoint, reference and known status", () => {
    const freshRss = {
      endpoint: " https://reader.example.test/api/greader.php/?unused=1#token ",
      credentialReference: "my-secret",
      status: "connected" as const,
      authToken: "discarded",
    };
    expect(loadAndNormalizeSettings({ freshRss }).freshRss).toEqual({
      endpoint: "https://reader.example.test/api/greader.php",
      credentialReference: "my-secret",
      status: "connected",
    });
  });

  it("preserves finite pull timestamps across a load", () => {
    const freshRss = {
      endpoint: "https://reader.example.test/api/greader.php",
      credentialReference: "my-secret",
      status: "connected" as const,
      lastPullAttemptAt: 2000,
      lastSuccessfulPullAt: 1000,
    };
    expect(loadAndNormalizeSettings({ freshRss }).freshRss).toEqual(freshRss);
  });

  it("omits pull timestamps that are not finite numbers", () => {
    const freshRss = {
      endpoint: "https://reader.example.test/api/greader.php",
      credentialReference: "my-secret",
      status: "connected" as const,
      lastPullAttemptAt: "yesterday",
      lastSuccessfulPullAt: Number.NaN,
    };
    const normalized = loadAndNormalizeSettings({
      freshRss: freshRss as never,
    }).freshRss;
    expect(normalized).not.toHaveProperty("lastPullAttemptAt");
    expect(normalized).not.toHaveProperty("lastSuccessfulPullAt");
  });

  it.each(["secret-invalid", "storage-failed"] as const)(
    "restores the %s status",
    (status) => {
      const freshRss = {
        endpoint: "https://reader.example.test/api/greader.php",
        credentialReference: "my-secret",
        status,
      };
      expect(loadAndNormalizeSettings({ freshRss }).freshRss?.status).toBe(
        status,
      );
    },
  );

  it("drops endpoints with embedded credentials and requires a fresh test", () => {
    const freshRss = {
      endpoint: "https://user:placeholder@reader.example.test/api/greader.php",
      credentialReference: "my-secret",
      status: "connected" as const,
    };
    expect(loadAndNormalizeSettings({ freshRss }).freshRss).toEqual({
      endpoint: "",
      credentialReference: "my-secret",
      status: "test-required",
    });
  });
});

describe("two-way FreshRSS setting", () => {
  const freshRssTwoWay = {
    endpoint: "https://reader.example.test/api/greader.php",
    remoteUserId: "reader",
    enabledAt: 1000,
  };

  it("is off unless it was turned on for an account", () => {
    expect(loadAndNormalizeSettings({})).not.toHaveProperty("freshRssTwoWay");
    expect(
      loadAndNormalizeSettings({
        freshRssTwoWay: { ...freshRssTwoWay, remoteUserId: "" },
      }),
    ).not.toHaveProperty("freshRssTwoWay");
    expect(loadAndNormalizeSettings({ freshRssTwoWay }).freshRssTwoWay).toEqual(
      freshRssTwoWay,
    );
  });

  it("is not turned on by an imported settings file", () => {
    const current = loadAndNormalizeSettings({});
    expect(
      mergeImportedSettingsGroups(current, { freshRssTwoWay }),
    ).not.toHaveProperty("freshRssTwoWay");
  });
});
