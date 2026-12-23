import { afterEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { closeOnAndroidBack } from "../../../src/utils/android-back-guard";

interface StubPopover {
  onHistoryBack(): void;
}
const opened = (): StubPopover[] =>
  (obsidian.PopoverSuggest as unknown as { opened: StubPopover[] }).opened;

const popScope = vi.fn();
const app = { keymap: { popScope } } as unknown as obsidian.App;

describe("closeOnAndroidBack (#2209)", () => {
  afterEach(() => {
    obsidian.Platform.isAndroidApp = false;
  });

  it("closes the panel on Back and leaves nothing open", () => {
    obsidian.Platform.isAndroidApp = true;
    const onBack = vi.fn();
    closeOnAndroidBack(app, onBack);

    opened()[0]?.onHistoryBack();

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(opened()).toHaveLength(0);
  });

  it("leaves the keyboard to whatever had it", () => {
    obsidian.Platform.isAndroidApp = true;
    const release = closeOnAndroidBack(app, vi.fn());

    expect(popScope).toHaveBeenLastCalledWith(
      (opened()[0] as unknown as { scope: unknown }).scope,
    );
    release();
  });

  it("takes no Back press once released", () => {
    obsidian.Platform.isAndroidApp = true;
    closeOnAndroidBack(app, vi.fn())();

    expect(opened()).toHaveLength(0);
  });

  it("does nothing outside the Android app", () => {
    closeOnAndroidBack(app, vi.fn());

    expect(opened()).toHaveLength(0);
  });
});
