import { afterEach, describe, expect, it, vi } from "vitest";
import { ReaderView } from "../../../src/views/reader-view";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

class MockLeaf {
  app: unknown;
  view: unknown;

  constructor(app: unknown) {
    this.app = app;
  }
}

function createEnv() {
  let activeView: unknown = null;
  const activeLeafCallbacks: ((leaf: unknown) => void)[] = [];
  const maybeShowStorageDeprecationPrompt = vi.fn();
  const plugin = {
    saveSettings: vi.fn(async () => {}),
    maybeShowStorageDeprecationPrompt,
  };
  const app = {
    workspace: {
      on: vi.fn((name: string, callback: (leaf: unknown) => void) => {
        if (name === "active-leaf-change") activeLeafCallbacks.push(callback);
        return {};
      }),
      getActiveViewOfType: vi.fn(() => activeView),
      getLeavesOfType: vi.fn(() => []),
      setActiveLeaf: vi.fn(),
      revealLeaf: vi.fn(),
    },
    plugins: { plugins: { "rss-dashboard": plugin } },
    vault: { getAbstractFileByPath: vi.fn() },
  };
  const leaf = new MockLeaf(app);
  const view = new ReaderView(
    leaf as never,
    { ...DEFAULT_SETTINGS, useWebViewer: false },
    { saveArticle: vi.fn() } as never,
    vi.fn(),
    vi.fn(),
  );
  (view as unknown as { contentEl: HTMLElement }).contentEl = createDiv();

  return {
    app,
    leaf,
    view,
    maybeShowStorageDeprecationPrompt,
    setActiveView: (next: unknown) => {
      activeView = next;
    },
    activateLeaf: (target: unknown) => {
      for (const callback of activeLeafCallbacks) callback(target);
    },
  };
}

describe("ReaderView storage deprecation prompt trigger", () => {
  afterEach(() => {
    document.body.empty();
    vi.clearAllMocks();
  });

  it("does not prompt automatically when the Reader opens in the foreground", async () => {
    const env = createEnv();
    env.setActiveView(env.view);

    await env.view.onOpen();

    expect(env.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();
  });

  it("does not prompt when a restored background Reader becomes active", async () => {
    const env = createEnv();

    await env.view.onOpen();
    expect(env.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();

    env.setActiveView(env.view);
    env.activateLeaf(env.leaf);
    expect(env.maybeShowStorageDeprecationPrompt).not.toHaveBeenCalled();
  });
});
