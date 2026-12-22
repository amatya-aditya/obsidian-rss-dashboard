/**
 * English source catalog. Every string passed to `t()` has an entry here whose
 * value equals its key. Lint checks these values for sentence case
 * (`obsidianmd/ui/sentence-case-locale-module`), which keeps the coverage that
 * strings lose once they are wrapped in `t()`. `test_files/unit/i18n` keeps
 * this file in step with the `t()` calls in `src/`.
 */
export const en = {
  "Keyword rules": "Keyword rules",
  "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.":
    "Create global include/exclude keyword rules. Rules are case-insensitive, and per-feed settings can optionally override these global rules.",
  "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.":
    "Each rule can search four fields: title (the article title), preview (the preview text the feed supplied, shown on cards and in the feed view, even when summaries are hidden), content (the article body, or the feed description when there is none), and URL (the article link). Partial matches the keyword anywhere in a field. Exact matches it only as a whole word.",
  "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.":
    "The bypass keyword rules option in the dashboard filter menu turns off all keyword rules at once, including per-feed rules, so it also passes every article.",
  "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.":
    "Opening an article can fetch a page description, which changes the preview text shown on its card. Keyword rules ignore that fetched description: the preview scope matches only the text the feed supplied. Opening an article therefore never changes whether a rule includes or excludes it. Rules are re-checked every time the article list is drawn, and immediately after a rule is edited.",
  "Copy build details": "Copy build details",
  "Build details copied": "Build details copied",
  "Could not copy build details": "Could not copy build details",
  "What's new in v{version}?": "What's new in v{version}?",
  About: "About",
  Links: "Links",
  "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.":
    "RSS Dashboard is a free, open-source community plugin for Obsidian that makes it easy to manage your RSS feeds, YouTube subscriptions, and podcasts in one place.",
  "Data is stored locally.": "Data is stored locally.",
  "Content can be saved directly to your vault.":
    "Content can be saved directly to your vault.",
  "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.":
    "No ads, no tracking, no paywalls. The CORS proxy fallback and favicon requests can send feed URLs to third-party services; the security policy lists them.",
  "RSS Dashboard was originally created by {creator}, with active development and support since version 2.2.0 from {maintainer}, alongside many contributions from the community.":
    "RSS Dashboard was originally created by {creator}, with active development and support since version 2.2.0 from {maintainer}, alongside many contributions from the community.",
  "Report issue": "Report issue",
  "Security policy": "Security policy",
  "Support development": "Support development",
  "Other plugins by the author": "Other plugins by the author",
} as const;
