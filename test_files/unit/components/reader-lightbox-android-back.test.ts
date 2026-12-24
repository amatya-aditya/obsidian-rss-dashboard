import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { ReaderLightbox } from "../../../src/components/reader-lightbox";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

interface StubPopover {
  onHistoryBack(): void;
}
const opened = (): StubPopover[] =>
  (obsidian.PopoverSuggest as unknown as { opened: StubPopover[] }).opened;

const app = { keymap: { popScope: vi.fn() } } as unknown as obsidian.App;

function open(): ReaderLightbox {
  obsidian.Platform.isAndroidApp = true;
  const lightbox = new ReaderLightbox({
    app,
    doc: document,
    source: {
      fullUrl: "https://example.com/a.png",
      altText: "a",
      previewUrl: "",
    },
  });
  lightbox.open();
  return lightbox;
}

describe("the image viewer and the Android Back button (#2246)", () => {
  afterEach(() => {
    obsidian.Platform.isAndroidApp = false;
    document.body.empty();
  });

  it("closes on Back and leaves nothing to take the next press", () => {
    vi.useFakeTimers();
    open();
    expect(opened()).toHaveLength(1);

    opened()[0]?.onHistoryBack();
    vi.runAllTimers();

    expect(opened()).toHaveLength(0);
    expect(
      document.body.querySelector(".rss-reader-lightbox-backdrop"),
    ).toBeNull();
    vi.useRealTimers();
  });

  it("gives Back up when its Close button closes it", () => {
    open();
    expect(opened()).toHaveLength(1);

    document.body
      .querySelector<HTMLButtonElement>("[aria-label='Close lightbox']")
      ?.click();

    expect(opened()).toHaveLength(0);
  });
});
