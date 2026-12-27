import { type App, Notice, Setting } from "obsidian";
import { canAutoQueue } from "../services/playback-queue-service";
import type { Feed, RssDashboardSettings } from "../types/types";
import { AccessibleModal } from "../utils/accessible-modal";

type Answer = "yes" | "no" | "never";

interface QueueQuestionPlugin {
  app: App;
  settings: RssDashboardSettings;
  saveSettings(): Promise<void>;
}

function describeItems(feeds: readonly Feed[]): string {
  if (feeds.every((feed) => feed.mediaType === "video")) return "videos";
  if (feeds.every((feed) => feed.mediaType === "podcast")) return "episodes";
  return "episodes and videos";
}

function describeFeeds(feeds: readonly Feed[], addedCount: number): string {
  const [first] = feeds;
  if (addedCount === 1 && first) {
    const kind = first.mediaType === "video" ? "video" : "podcast";
    return `"${first.title}" is a ${kind} feed.`;
  }
  return feeds.length === 1
    ? `1 of the ${addedCount} feeds you added is a podcast or video feed.`
    : `${feeds.length} of the ${addedCount} feeds you added are podcasts or videos.`;
}

export class QueueQuestionModal extends AccessibleModal {
  private answer: Answer = "no";

  constructor(
    app: App,
    private readonly feeds: readonly Feed[],
    private readonly addedCount: number,
    private readonly onAnswer: (answer: Answer) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    const items = describeItems(this.feeds);
    contentEl.createEl("h2", { text: `Add new ${items} to your queue?` });
    contentEl.createEl("p", {
      text: `${describeFeeds(this.feeds, this.addedCount)} New ${items} can go to the end of your queue by themselves. You can change this for each feed under Edit feed.`,
    });
    const choose = (answer: Answer) => () => {
      this.answer = answer;
      this.close();
    };
    new Setting(contentEl)
      .setClass("rss-dashboard-queue-question-buttons")
      .addButton((button) =>
        button.setButtonText("Never show again").onClick(choose("never")),
      )
      .addButton((button) => {
        button.setButtonText("No").onClick(choose("no"));
        // Obsidian focuses the first button when the window has opened, and
        // Enter there would end the question for good.
        window.requestAnimationFrame(() => button.buttonEl.focus());
      })
      .addButton((button) =>
        button.setButtonText("Yes").setCta().onClick(choose("yes")),
      );
  }

  onClose(): void {
    this.contentEl.empty();
    this.onAnswer(this.answer);
  }
}

async function applyAnswer(
  plugin: QueueQuestionPlugin,
  urls: ReadonlySet<string>,
  answer: Answer,
): Promise<void> {
  if (answer === "no") return;
  if (answer === "never") {
    plugin.settings.media.askAboutAutoQueue = false;
  } else {
    // Looked up again: the first fetch may have replaced a feed object.
    for (const feed of plugin.settings.feeds) {
      if (!urls.has(feed.url)) continue;
      feed.autoQueue = { position: "end", since: Date.now() };
    }
  }
  await plugin.saveSettings();
  new Notice(
    answer === "yes"
      ? "New items will go to the end of your queue."
      : "You can turn this question back on in Settings > Media.",
  );
}

/** Asks one question about the podcast and video feeds among the added ones. */
export function askAboutAutoQueue(
  plugin: QueueQuestionPlugin,
  addedUrls: readonly string[],
): void {
  if (plugin.settings.media.askAboutAutoQueue === false) return;
  const added = new Set(addedUrls);
  const feeds = plugin.settings.feeds.filter(
    (feed) => added.has(feed.url) && !feed.autoQueue && canAutoQueue(feed),
  );
  if (feeds.length === 0) return;
  const urls = new Set(feeds.map((feed) => feed.url));
  new QueueQuestionModal(
    plugin.app,
    feeds,
    added.size,
    (answer) => void applyAnswer(plugin, urls, answer),
  ).open();
}
