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
  "What's new in v{version}?": "What's new in v{version}?",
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
  "The built-in template. It is used when neither the feed nor the global default saved template sets one.":
    "The built-in template. It is used when neither the feed nor the global default saved template sets one.",
  "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.":
    "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.",
  "RSS content": "RSS content",
  "Fetched content": "Fetched content",
  "Save path": "Save path",
  "Default folder to save articles. Leave it blank to save to the vault root.":
    "Default folder to save articles. Leave it blank to save to the vault root.",
  "Clear folder": "Clear folder",
  "Add saved tag": "Add saved tag",
  "Automatically add the saved tag to saved articles":
    "Automatically add the saved tag to saved articles",
  "Default save version": "Default save version",
  "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.":
    "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.",
  "Fetch timeout": "Fetch timeout",
  "Timeout in seconds for fetching full article content (prevents hanging)":
    "Timeout in seconds for fetching full article content (prevents hanging)",
  "{value} seconds": "{value} seconds",
  "Default template": "Default template",
  "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.":
    "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.",
  "Default article template": "Default article template",
  "Use as default": "Use as default",
  "Save as template": "Save as template",
  Reset: "Reset",
  Clear: "Clear",
  "Default saves use: the template above":
    "Default saves use: the template above",
  "Default saves use: {name}": "Default saves use: {name}",
  "Reset template?": "Reset template?",
  "This replaces the default article template with the built-in template. Saved templates are not changed.":
    "This replaces the default article template with the built-in template. Saved templates are not changed.",
  "Template reset to default": "Template reset to default",
  "Clear template?": "Clear template?",
  "This replaces the default article template with a minimal {{content}} template. Saved templates are not changed.":
    "This replaces the default article template with a minimal {{content}} template. Saved templates are not changed.",
  "Template cleared": "Template cleared",
  "Template variables": "Template variables",
  'Template "{name}" saved': 'Template "{name}" saved',
  "Saved templates": "Saved templates",
  "No saved templates yet. Save the current template using the button above.":
    "No saved templates yet. Save the current template using the button above.",
  "Global default": "Global default",
  Edit: "Edit",
  'Template "{name}" updated': 'Template "{name}" updated',
  "Delete this template": "Delete this template",
  "Delete this template?": "Delete this template?",
  '"{name}" will be removed. Feeds using it fall back to the global default.':
    '"{name}" will be removed. Feeds using it fall back to the global default.',
  Delete: "Delete",
  'Template "{name}" deleted': 'Template "{name}" deleted',
  "Enable word highlighting": "Enable word highlighting",
  "Highlight specified words in article titles, summaries, and content":
    "Highlight specified words in article titles, summaries, and content",
  "Highlight locations": "Highlight locations",
  "Choose where to apply highlights:": "Choose where to apply highlights:",
  "Highlight in titles": "Highlight in titles",
  "Apply highlights to article titles in the list/card view":
    "Apply highlights to article titles in the list/card view",
  "Highlight in summaries": "Highlight in summaries",
  "Apply highlights to article summaries in card view and feed view":
    "Apply highlights to article summaries in card view and feed view",
  "Highlight in content": "Highlight in content",
  "Apply highlights to article content in reader view":
    "Apply highlights to article content in reader view",
  "Please enter a word to highlight": "Please enter a word to highlight",
  "This word is already in the list": "This word is already in the list",
  'Deleted highlight word "{word}". Refresh the dashboard to apply highlight changes.':
    'Deleted highlight word "{word}". Refresh the dashboard to apply highlight changes.',
  "Whole word": "Whole word",
  "Partial match": "Partial match",
  Enabled: "Enabled",
  Disabled: "Disabled",
  "Case sensitive": "Case sensitive",
  Partial: "Partial",
  "Toggle whole-word matching": "Toggle whole-word matching",
  "Case: on": "Case: on",
  "Case: off": "Case: off",
  "Toggle case sensitivity": "Toggle case sensitivity",
  'Edit "{word}"': 'Edit "{word}"',
  'Delete "{word}"': 'Delete "{word}"',
  "Highlight words": "Highlight words",
  "Words and phrases to highlight in articles:":
    "Words and phrases to highlight in articles:",
  "No highlight words configured. Add words below to highlight them in articles.":
    "No highlight words configured. Add words below to highlight them in articles.",
  "Add new word": "Add new word",
  "Word or phrase": "Word or phrase",
  "Enter word to highlight": "Enter word to highlight",
  "Whole word only": "Whole word only",
  "Only highlight complete words (not partial matches)":
    "Only highlight complete words (not partial matches)",
  "Only match this word/phrase with exact letter case":
    "Only match this word/phrase with exact letter case",
  "Highlight color": "Highlight color",
  "Add word": "Add word",
} as const;
