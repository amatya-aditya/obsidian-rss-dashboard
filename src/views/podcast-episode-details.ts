import { FeedItem } from "../types/types";
import { sanitizeAndAppendHtml } from "../utils/safe-html";
import { itemAuthorText } from "../utils/item-author";
import { isOpenableHttpUrl } from "../utils/url-utils";
import { formatBytes } from "../utils/format-bytes";

interface EpisodeMetaEntry {
  label: string;
  value: string;
  /** What the line shows. Screen readers get both. Default: the value. */
  shows?: "label" | "both";
  /**
   * Anchored value. Must already be an openable http(s) URL: `renderMetaGrid`
   * assigns this straight to an anchor's `href` with no further check, so a
   * feed-controlled value has to be validated where the entry is built.
   */
  href?: string;
}

function stripWhitespace(input: string): string {
  return (input || "").replace(/\s+/g, "");
}

export function selectEpisodeNotesHtml(item: FeedItem): string {
  const content = (item.content || "").trim();
  const description = (item.description || "").trim();
  const itunesSummary = (item.itunes?.summary || "").trim();
  const summary = (item.summary || "").trim();

  if (content) {
    const meaningfullyDifferent =
      content.length > 40 &&
      stripWhitespace(content) !== stripWhitespace(description);
    if (!description || meaningfullyDifferent) {
      return content;
    }
  }

  return description || itunesSummary || summary || "";
}

function buildLeadingMetaEntries(item: FeedItem): EpisodeMetaEntry[] {
  const entries: EpisodeMetaEntry[] = [];

  if (item.pubDate) {
    const d = new Date(item.pubDate);
    entries.push({
      label: "Published",
      value: Number.isNaN(d.getTime())
        ? item.pubDate
        : d.toLocaleDateString(undefined, { dateStyle: "medium" }),
    });
  }

  const duration = (item.duration || item.itunes?.duration || "").trim();
  if (duration) entries.push({ label: "Duration", value: duration });

  const author = itemAuthorText(item).trim();
  if (author) entries.push({ label: "Author", value: author });

  if (item.explicit)
    entries.push({ label: "Explicit", value: "Yes", shows: "label" });

  return entries;
}

function buildTrailingMetaEntries(item: FeedItem): EpisodeMetaEntry[] {
  const entries: EpisodeMetaEntry[] = [];

  if (typeof item.season === "number")
    entries.push({
      label: "Season",
      value: String(item.season),
      shows: "both",
    });
  if (typeof item.episode === "number")
    entries.push({
      label: "Episode",
      value: String(item.episode),
      shows: "both",
    });

  const episodeType = (item.episodeType || "").trim();
  if (episodeType && episodeType.toLowerCase() !== "full")
    entries.push({ label: "Type", value: episodeType });

  const category = (item.category || "").trim();
  if (category) entries.push({ label: "Category", value: category });

  // A feed controls this value, so an anchor is only safe to build from an
  // openable http(s) URL. Any other scheme (javascript:, data:, mailto:, a
  // bare string) leaves the row out rather than rendering a dead "Open
  // episode" label or a followable non-http link.
  const link = (item.link || "").trim();
  if (link && isOpenableHttpUrl(link))
    entries.push({ label: "Link", value: "Open episode", href: link });

  const enclosureLen = (item.enclosure?.length || "").trim();
  if (enclosureLen) {
    const n = Number(enclosureLen);
    const formatted = Number.isFinite(n) ? formatBytes(n) : "";
    entries.push({ label: "Size", value: formatted || enclosureLen });
  }

  return entries;
}

function renderMeta(body: HTMLElement, entries: EpisodeMetaEntry[]): void {
  const meta = body.createDiv({ cls: "podcast-episode-meta" });
  for (const { label, value, shows, href } of entries) {
    const entry = meta.createSpan({ cls: "podcast-episode-meta-entry" });
    entry.createSpan({
      cls: [
        "podcast-episode-meta-label",
        ...(shows ? [] : ["rss-dashboard-visually-hidden"]),
      ],
      text: label,
    });
    entry.appendText(" ");
    const valueEl = entry.createSpan({
      cls: [
        "podcast-episode-meta-value",
        ...(shows === "label" ? ["rss-dashboard-visually-hidden"] : []),
      ],
    });
    if (href) {
      const a = valueEl.createEl("a", { text: value, attr: { href } });
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    } else {
      valueEl.textContent = value;
    }
  }
}

/**
 * Fills the player's About tab. Returns the element with the show notes, or
 * null when the episode has none.
 */
export function renderEpisodeDetails(
  body: HTMLElement,
  item: FeedItem,
): HTMLElement | null {
  const entries = [
    ...buildLeadingMetaEntries(item),
    ...buildTrailingMetaEntries(item),
  ];
  if (entries.length > 0) renderMeta(body, entries);

  const notesHtml = selectEpisodeNotesHtml(item);
  if (!notesHtml.trim()) return null;
  const notesBody = body.createDiv({ cls: "podcast-episode-notes-body" });
  sanitizeAndAppendHtml(notesBody, notesHtml);
  return notesBody;
}
