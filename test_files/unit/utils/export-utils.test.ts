import type { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  exportBlob,
  saveExportToVault,
} from "../../../src/utils/export-utils";

describe("export-utils", () => {
  it("exports via share sheet on mobile when available", async () => {
    const originalCreateObjectURLDesc = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL",
    );
    const createObjectURLMock = vi.fn(() => "blob:mock");
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURLMock,
      configurable: true,
    });

    const shareMock = vi.fn().mockResolvedValue(undefined);
    const originalShareDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "share",
    );
    const originalCanShareDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "canShare",
    );
    Object.defineProperty(navigator, "share", {
      value: shareMock,
      configurable: true,
    });
    Object.defineProperty(navigator, "canShare", {
      value: vi.fn().mockReturnValue(true),
      configurable: true,
    });

    const result = await exportBlob({
      blob: new Blob(["{}"], { type: "application/json" }),
      filename: "data.json",
      isMobile: true,
    });

    expect(result).toBe("shared");
    expect(shareMock).toHaveBeenCalledTimes(1);
    const data = shareMock.mock.calls[0][0] as unknown as { files: File[] };
    expect(Array.isArray(data.files)).toBe(true);
    expect(data.files[0]).toBeInstanceOf(File);
    expect(data.files[0].name).toBe("data.json");
    expect(createObjectURLMock).not.toHaveBeenCalled();

    if (originalCreateObjectURLDesc) {
      Object.defineProperty(
        URL,
        "createObjectURL",
        originalCreateObjectURLDesc,
      );
    } else {
      delete (URL as unknown as Record<string, unknown>)["createObjectURL"];
    }
    if (originalShareDesc) {
      Object.defineProperty(navigator, "share", originalShareDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["share"];
    }
    if (originalCanShareDesc) {
      Object.defineProperty(navigator, "canShare", originalCanShareDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["canShare"];
    }
  });

  it("treats AbortError as a canceled export on mobile", async () => {
    const shareMock = vi
      .fn()
      .mockRejectedValue(new DOMException("Canceled", "AbortError"));
    const originalShareDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "share",
    );
    Object.defineProperty(navigator, "share", {
      value: shareMock,
      configurable: true,
    });

    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);

    const result = await exportBlob({
      blob: new Blob(["{}"], { type: "application/json" }),
      filename: "data.json",
      isMobile: true,
    });

    expect(result).toBe("canceled");
    expect(openSpy).not.toHaveBeenCalled();

    openSpy.mockRestore();
    if (originalShareDesc) {
      Object.defineProperty(navigator, "share", originalShareDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["share"];
    }
  });

  /** Sets navigator properties for one test and returns the undo. */
  function stubNavigator(props: Record<string, unknown>): () => void {
    const undo = Object.entries(props).map(([key, value]) => {
      const original = Object.getOwnPropertyDescriptor(navigator, key);
      Object.defineProperty(navigator, key, { value, configurable: true });
      return () => {
        if (original) Object.defineProperty(navigator, key, original);
        else Reflect.deleteProperty(navigator, key);
      };
    });
    return () => undo.forEach((restore) => restore());
  }

  it("saves the export in the vault on mobile when share is unavailable (#2205)", async () => {
    const restore = stubNavigator({ share: undefined, canShare: undefined });
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => window);
    const blob = new Blob(["<opml/>"], { type: "text/xml" });
    const saveToVault = vi.fn().mockResolvedValue("feeds.opml");

    try {
      const result = await exportBlob({
        blob,
        filename: "feeds.opml",
        isMobile: true,
        saveToVault,
      });

      expect(result).toEqual({ savedPath: "feeds.opml" });
      expect(saveToVault).toHaveBeenCalledWith(blob, "feeds.opml");
      expect(openSpy).not.toHaveBeenCalled();
    } finally {
      openSpy.mockRestore();
      restore();
    }
  });

  it("reports a failed export when the vault save fails", async () => {
    const restore = stubNavigator({ share: undefined, canShare: undefined });

    try {
      const result = await exportBlob({
        blob: new Blob(["{}"]),
        filename: "data.json",
        isMobile: true,
        saveToVault: vi.fn().mockRejectedValue(new Error("disk full")),
      });

      expect(result).toBe("failed");
    } finally {
      restore();
    }
  });

  it("calls canShare on navigator, as browsers require", async () => {
    const restore = stubNavigator({
      share: vi.fn().mockResolvedValue(undefined),
      canShare(this: unknown) {
        if (this !== navigator) throw new TypeError("Illegal invocation");
        return true;
      },
    });
    const saveToVault = vi.fn();

    try {
      const result = await exportBlob({
        blob: new Blob(["{}"]),
        filename: "data.json",
        isMobile: true,
        saveToVault,
      });

      expect(result).toBe("shared");
      expect(saveToVault).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("saves under the free name that Obsidian returns", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const app = {
      fileManager: {
        getAvailablePathForAttachment: vi
          .fn()
          .mockResolvedValue("files/feeds 1.opml"),
      },
      vault: { create },
    } as unknown as App;
    const blob = { text: () => Promise.resolve("<opml/>") } as Blob;

    await expect(saveExportToVault(app, blob, "feeds.opml")).resolves.toBe(
      "files/feeds 1.opml",
    );
    expect(create).toHaveBeenCalledWith("files/feeds 1.opml", "<opml/>");
  });

  it("downloads via anchor on desktop", async () => {
    vi.useFakeTimers();

    const originalCreateObjectURLDesc = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL",
    );
    const originalRevokeObjectURLDesc = Object.getOwnPropertyDescriptor(
      URL,
      "revokeObjectURL",
    );
    const createObjectURLMock = vi.fn(() => "blob:mock");
    const revokeObjectURLMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURLMock,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURLMock,
      configurable: true,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const appendSpy = vi.spyOn(document.body, "appendChild");

    const result = await exportBlob({
      blob: new Blob(["{}"], { type: "application/json" }),
      filename: "data.json",
      isMobile: false,
    });

    expect(result).toBe("downloaded");
    expect(clickSpy).toHaveBeenCalled();

    const appended = appendSpy.mock.calls.find(
      ([node]) => node instanceof HTMLAnchorElement,
    )?.[0] as HTMLAnchorElement | undefined;
    expect(appended).toBeDefined();
    expect(appended?.download).toBe("data.json");
    expect(appended?.href).toBe("blob:mock");

    await vi.advanceTimersByTimeAsync(1000);
    expect(revokeObjectURLMock).toHaveBeenCalledWith("blob:mock");

    vi.useRealTimers();
    appendSpy.mockRestore();
    clickSpy.mockRestore();
    if (originalCreateObjectURLDesc) {
      Object.defineProperty(
        URL,
        "createObjectURL",
        originalCreateObjectURLDesc,
      );
    } else {
      delete (URL as unknown as Record<string, unknown>)["createObjectURL"];
    }
    if (originalRevokeObjectURLDesc) {
      Object.defineProperty(
        URL,
        "revokeObjectURL",
        originalRevokeObjectURLDesc,
      );
    } else {
      delete (URL as unknown as Record<string, unknown>)["revokeObjectURL"];
    }
  });

  it("copies using navigator.clipboard when available", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    const originalClipboardDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const result = await copyTextToClipboard("hello");
    expect(result).toBe("copied");
    expect(writeTextMock).toHaveBeenCalledWith("hello");

    if (originalClipboardDesc) {
      Object.defineProperty(navigator, "clipboard", originalClipboardDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["clipboard"];
    }
  });

  it("returns failed when clipboard API is missing (no execCommand fallback)", async () => {
    const originalClipboardDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    // execCommand fallback is no longer supported
    const result = await copyTextToClipboard("hello");
    expect(result).toBe("failed");

    if (originalClipboardDesc) {
      Object.defineProperty(navigator, "clipboard", originalClipboardDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["clipboard"];
    }
  });

  it("returns failed when both clipboard API and execCommand fail", async () => {
    const originalClipboardDesc = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    const execCommandMock = vi.fn(() => false);
    const originalExecCommandDesc = Object.getOwnPropertyDescriptor(
      document,
      "execCommand",
    );
    Object.defineProperty(document, "execCommand", {
      value: execCommandMock,
      configurable: true,
    });

    const result = await copyTextToClipboard("hello");
    expect(result).toBe("failed");

    if (originalExecCommandDesc) {
      Object.defineProperty(document, "execCommand", originalExecCommandDesc);
    } else {
      delete (document as unknown as Record<string, unknown>)["execCommand"];
    }
    if (originalClipboardDesc) {
      Object.defineProperty(navigator, "clipboard", originalClipboardDesc);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["clipboard"];
    }
  });
});
