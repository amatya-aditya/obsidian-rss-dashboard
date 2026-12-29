import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showOnLockScreen } from "../../../src/utils/lock-screen";
import { queueItem } from "../services/playback-queue-fixtures";

describe("showOnLockScreen", () => {
  const session: { metadata: MediaMetadataInit | null } = { metadata: null };
  const audio = () => document.createElement("audio");

  beforeEach(() => {
    session.metadata = null;
    vi.stubGlobal(
      "MediaMetadata",
      class {
        constructor(init: MediaMetadataInit) {
          Object.assign(this, init);
        }
      },
    );
    Object.defineProperty(navigator, "mediaSession", {
      value: session,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaSession");
  });

  it("names the item, its feed and its cover", () => {
    const cover = "https://show.example/cover.jpg";
    showOnLockScreen(
      audio(),
      queueItem({ title: "Episode", feedTitle: "Show", coverImage: cover }),
    );
    expect(session.metadata).toEqual({
      title: "Episode",
      artist: "Show",
      artwork: [{ src: cover }],
    });
  });

  it("leaves out a cover that is not a web address", () => {
    showOnLockScreen(audio(), queueItem({ coverImage: "cover.jpg" }));
    expect(session.metadata?.artwork).toEqual([]);
  });

  it("takes away only its own name", () => {
    const clearFirst = showOnLockScreen(audio(), queueItem({ title: "A" }));
    const clearSecond = showOnLockScreen(audio(), queueItem({ title: "B" }));
    clearFirst();
    expect(session.metadata?.title).toBe("B");
    clearSecond();
    expect(session.metadata).toBeNull();
  });

  it("does nothing where the web view cannot name media", () => {
    Reflect.deleteProperty(navigator, "mediaSession");
    expect(() => showOnLockScreen(audio(), queueItem({}))()).not.toThrow();
  });
});
