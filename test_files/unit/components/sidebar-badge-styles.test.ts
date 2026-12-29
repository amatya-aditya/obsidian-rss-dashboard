import { describe, expect, it } from "vitest";
import { applyUnreadBadgeStyles } from "../../../src/components/sidebar-badge-styles";
import { DEFAULT_SETTINGS } from "../../../src/types/types";

describe("unread badge styles", () => {
  it("adds nothing for the default chip", () => {
    const container = document.createElement("div");
    applyUnreadBadgeStyles(container, DEFAULT_SETTINGS.display);
    expect(container.className).toBe("");
  });

  it("marks each count separately and clears a choice turned off", () => {
    const container = document.createElement("div");
    applyUnreadBadgeStyles(container, {
      ...DEFAULT_SETTINGS.display,
      feedUnreadBadgeStyle: { background: false, italic: true },
      folderUnreadBadgeStyle: { bold: true, underline: true },
    });
    expect([...container.classList].sort()).toEqual([
      "rss-dashboard-badge-feed-italic",
      "rss-dashboard-badge-feed-plain",
      "rss-dashboard-badge-folder-bold",
      "rss-dashboard-badge-folder-underline",
    ]);

    applyUnreadBadgeStyles(container, DEFAULT_SETTINGS.display);
    expect(container.className).toBe("");
  });
});
