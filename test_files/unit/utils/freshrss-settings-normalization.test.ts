import { describe, expect, it } from "vitest";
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
      stateSyncMode: "two-way",
    });
  });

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
      stateSyncMode: "two-way",
    });
  });

  it("preserves Receive-only while normalizing configured FreshRSS settings", () => {
    const settings = loadAndNormalizeSettings({
      freshRss: {
        endpoint: "https://reader.example.test/api/greader.php",
        credentialReference: "my-secret",
        status: "connected",
        stateSyncMode: "receive-only",
      },
    });

    expect(settings.freshRss?.stateSyncMode).toBe("receive-only");
  });
});
