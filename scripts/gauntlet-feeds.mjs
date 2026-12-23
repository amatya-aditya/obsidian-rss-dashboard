// The feeds of the release gauntlet (#2138). The vault builder stores these
// articles and the fixture server serves the same ones, so a full refresh needs
// no public website and changes only what the current round adds.
// See docs/development/release-gauntlet.md.
import {
  BASE_MS,
  FIXTURE_SERVER_ORIGIN,
  htmlParagraphs,
  paragraphs,
  rfc822,
} from "./generate-fixture-vault.mjs";

/** The size of the vault in #2093, so its numbers stay comparable. */
export const DEFAULT_FEEDS = 205;
export const DEFAULT_ARTICLES = 40;
/** How many articles each refresh round adds to a feed. */
export const NEW_ARTICLES_PER_ROUND = 2;

/** A feed that no vault starts with, for the task that adds one. */
export const RECENT_FEED_PATH = "/gauntlet/recent.xml";
export const RECENT_FEED_TITLE = "Gauntlet recent feed";
export const RECENT_FEED_ARTICLES = 5;

const FEED_PATH = /^\/gauntlet\/feeds\/(\d+)\.xml$/;
const ARTICLE_PATH = /^\/gauntlet\/articles\/(\d+)-([a-z0-9-]+)$/;
const HOUR_MS = 60 * 60 * 1000;
/** Folders of the fixture settings that carry no automatic tags. */
const FOLDERS = ["News", "Bulk", ""];

/** The feeds, numbered from 1, with addresses on `origin`. */
export function gauntletFeeds(count, origin = FIXTURE_SERVER_ORIGIN) {
  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    return {
      number,
      feedId: `gauntlet-${number}`,
      title: `Gauntlet feed ${String(number).padStart(3, "0")}`,
      url: `${origin}/gauntlet/feeds/${number}.xml`,
      siteUrl: `${origin}/gauntlet/`,
      folder: FOLDERS[index % FOLDERS.length],
      mediaType: "article",
    };
  });
}

function article(feedNumber, key, title, ms, origin) {
  const link = `${origin}/gauntlet/articles/${feedNumber}-${key}`;
  const seed = `gauntlet-${feedNumber}-${key}`;
  return {
    title,
    link,
    guid: link,
    pubDate: rfc822(ms),
    summary: paragraphs(seed, 1)[0],
    content: htmlParagraphs(seed, 3),
  };
}

/**
 * The articles of one feed, newest first. Round 0 is what the vault stores; each
 * later round puts `NEW_ARTICLES_PER_ROUND` newer articles in front of it.
 */
export function gauntletArticles(
  feedNumber,
  {
    articles = DEFAULT_ARTICLES,
    round = 0,
    origin = FIXTURE_SERVER_ORIGIN,
  } = {},
) {
  const added = Array.from(
    { length: round * NEW_ARTICLES_PER_ROUND },
    (_, index) =>
      article(
        feedNumber,
        `new-${index + 1}`,
        `New article ${index + 1} of feed ${feedNumber}`,
        BASE_MS + (index + 1) * HOUR_MS,
        origin,
      ),
  ).reverse();
  const stored = Array.from({ length: articles }, (_, index) =>
    article(
      feedNumber,
      String(index + 1),
      `Article ${index + 1} of feed ${feedNumber}`,
      BASE_MS - (index + 1) * HOUR_MS,
      origin,
    ),
  );
  return [...added, ...stored];
}

function escapeXml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function feedXml(feed, articles) {
  const items = articles.map(
    (entry) => `    <item>
      <title>${escapeXml(entry.title)}</title>
      <link>${entry.link}</link>
      <guid>${entry.guid}</guid>
      <pubDate>${entry.pubDate}</pubDate>
      <description>${escapeXml(entry.content)}</description>
    </item>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${feed.title}</title>
    <link>${feed.siteUrl}</link>
    <description>Served by the fixture server for the release gauntlet.</description>
${items.join("\n")}
  </channel>
</rss>`;
}

/**
 * The articles of the recent feed, one an hour until `now`. A feed that a user
 * adds keeps only 30 days, so the fixed dates of the other feeds do not fit.
 */
export function recentArticles(origin, now = Date.now()) {
  return Array.from({ length: RECENT_FEED_ARTICLES }, (_, index) =>
    article(
      0,
      `recent-${index + 1}`,
      `Recent article ${index + 1}`,
      now - (index + 1) * HOUR_MS,
      origin,
    ),
  );
}

function articleHtml(title, seed) {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>${title}</title></head>
  <body><article><h1>${title}</h1>${htmlParagraphs(seed, 6)}</article></body>
</html>`;
}

/**
 * What the fixture server answers for a gauntlet address, or null when the path
 * is not one. `round` and `articles` say what the feeds hold at this moment.
 */
export function gauntletResponse(requestPath, { origin, round, articles }) {
  const [pathname = ""] = String(requestPath).split(/[?#]/);
  if (pathname === RECENT_FEED_PATH) {
    return {
      contentType: "application/rss+xml; charset=utf-8",
      body: feedXml(
        { title: RECENT_FEED_TITLE, siteUrl: `${origin}/gauntlet/` },
        recentArticles(origin),
      ),
    };
  }
  const feedMatch = FEED_PATH.exec(pathname);
  if (feedMatch) {
    const number = Number(feedMatch[1]);
    if (number < 1) return null;
    const feed = gauntletFeeds(number, origin)[number - 1];
    return {
      contentType: "application/rss+xml; charset=utf-8",
      body: feedXml(
        feed,
        gauntletArticles(number, { articles, round, origin }),
      ),
    };
  }
  const articleMatch = ARTICLE_PATH.exec(pathname);
  if (articleMatch) {
    const [, feedNumber, key] = articleMatch;
    return {
      contentType: "text/html; charset=utf-8",
      body: articleHtml(
        `Article ${key} of feed ${feedNumber}`,
        `gauntlet-${feedNumber}-${key}`,
      ),
    };
  }
  return null;
}
