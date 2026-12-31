import { afterEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import type { Feed, Tag } from "../../../src/types/types";
import {
  addSettingHelp,
  renderFeedWindowTabs,
} from "../../../src/modals/feed-manager/feed-window";
import { renderFeedResultLine } from "../../../src/modals/feed-manager/feed-result-line";
import { renderFeedTagsField } from "../../../src/modals/feed-manager/feed-tags-field";
import { renderKeywordFilterEditor } from "../../../src/components/keyword-filter-editor";

function host(): HTMLElement {
  return document.body.createDiv();
}

function press(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

afterEach(() => {
  document.body.empty();
});

describe("renderFeedWindowTabs()", () => {
  it("shows one panel at a time and moves with the arrow keys", () => {
    const root = host();
    const { panels } = renderFeedWindowTabs(root);
    const [feed, options, rules] = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const shown = () =>
      Object.entries(panels)
        .filter(([, panel]) => !panel.hidden)
        .map(([id]) => id);
    expect(shown()).toEqual(["feed"]);

    options.click();
    expect(shown()).toEqual(["options"]);
    expect(options.getAttribute("aria-selected")).toBe("true");
    expect(feed.tabIndex).toBe(-1);

    press(options, "ArrowRight");
    expect(shown()).toEqual(["rules"]);
    expect(document.activeElement).toBe(rules);
    press(rules, "ArrowRight");
    expect(shown()).toEqual(["feed"]);
    press(feed, "ArrowLeft");
    expect(shown()).toEqual(["rules"]);
    press(rules, "Home");
    expect(shown()).toEqual(["feed"]);
    press(feed, "a");
    expect(shown()).toEqual(["feed"]);
  });

  it("shows the number of rules only when there are some", () => {
    const root = host();
    const tabs = renderFeedWindowTabs(root, "rules");
    const rules = root.querySelector('[aria-selected="true"]');
    tabs.setRuleCount(2);
    expect(rules?.textContent).toBe("Rules2");
    tabs.setRuleCount(0);
    expect(rules?.textContent).toBe("Rules");
  });
});

describe("addSettingHelp()", () => {
  it("opens and closes the description of a setting", () => {
    const setting = new Setting(host()).setName("Timeout").setDesc("How long.");
    addSettingHelp(setting);
    const button = setting.nameEl.querySelector("button") as HTMLButtonElement;
    expect(button.getAttribute("aria-label")).toBe("What Timeout does");
    expect(setting.descEl.hidden).toBe(true);

    button.click();
    expect(setting.descEl.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    button.click();
    expect(setting.descEl.hidden).toBe(true);
  });
});

describe("renderFeedResultLine()", () => {
  it.each([
    ["podcast", "https://example.com/pod.xml", "Podcast, newest episode"],
    ["video", "https://example.com/video.xml", "Video feed, newest video"],
    ["article", "https://example.com/feed.xml", "RSS feed, newest article"],
  ] as const)("describes a stored %s feed", (mediaType, url, expected) => {
    const root = host();
    const day = 86_400_000;
    renderFeedResultLine(root).showFeed({
      url,
      mediaType,
      items: [
        { pubDate: new Date(Date.now() - 5 * day).toISOString() },
        { pubDate: "not a date" },
        { pubDate: new Date(Date.now() - day - 1000).toISOString() },
      ],
    } as unknown as Feed);
    expect(root.textContent).toBe(`${expected} 1 day ago`);
  });
});

describe("renderFeedTagsField()", () => {
  it("removes one of the feed's own tags and keeps the inherited ones", () => {
    const root = host();
    const tags: Tag[] = ["Podcast", "Tech", "News"].map((name) => ({
      name,
      color: "#112233",
    }));
    const setCustomTags = vi.fn();
    renderFeedTagsField(root, {
      availableTags: tags,
      getInheritedTags: () => [tags[0]],
      getCustomTags: () => ["Tech", "News", "Deleted tag"],
      setCustomTags,
    });
    const names = () =>
      Array.from(root.querySelectorAll(".rss-dashboard-tag-badge")).map(
        (chip) => chip.textContent,
      );
    expect(names()).toEqual(["Podcast", "Tech", "News"]);

    root.querySelector<HTMLElement>('[aria-label="Remove Tech"]')?.click();
    expect(names()).toEqual(["Podcast", "News"]);
    expect(setCustomTags).toHaveBeenCalledWith(["News"]);
  });
});

describe("the include rules setting", () => {
  it.each([
    ["AND", "All include rules", "only when every enabled include rule"],
    ["OR", "Any include rule", "when at least one enabled include rule"],
  ] as const)("says what %s does", (includeLogic, choice, help) => {
    const root = host();
    renderKeywordFilterEditor({
      containerEl: root,
      state: { includeLogic, rules: [] },
      onChange: vi.fn(),
    });
    expect(root.textContent).toContain("Show articles that match:");
    expect(root.querySelector('[aria-pressed="true"]')?.textContent).toBe(
      choice,
    );
    expect(root.textContent).toContain(help);
  });
});
