import { describe, expect, it } from "vitest";
import { renderPluginFolderDataMissingBanner } from "../../../src/components/plugin-folder-data-missing-banner";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

describe("plugin-folder data missing banner", () => {
  it("explains that the data stayed on the first device", () => {
    const parent = createDiv();

    const banner = renderPluginFolderDataMissingBanner(parent, {
      isMissing: true,
    });

    expect(banner?.getAttribute("role")).toBe("status");
    expect(banner?.textContent).toContain("not synced between devices");
    expect(banner?.textContent).toContain("Nothing is saved here");
  });

  it("does not render when the data is present", () => {
    const parent = createDiv();

    expect(
      renderPluginFolderDataMissingBanner(parent, { isMissing: false }),
    ).toBeNull();
    expect(parent.children.length).toBe(0);
  });
});
