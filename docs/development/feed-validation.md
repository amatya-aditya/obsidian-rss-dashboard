# Feed Validation in RSS Dashboard

New feeds are validated through a multi-layered process that ensures technical compatibility and discoverability.

## 1. Direct Feed Entry Validation

When you add a feed URL manually in the **Add Feed** modal:

- **Platform Resolution**: The plugin first checks if the URL is from a supported platform that isn't a direct RSS feed:
  - **YouTube**: Automatically converts channel or video URLs to their respective RSS feed URLs.
  - **Apple Podcasts**: Resolves podcast page URLs to their backend RSS feeds via the iTunes lookup API.
  - **Pocket Casts**: Resolves Pocket Casts web player URLs in this order:
    1.  **iTunes search by slug**: Searches the **iTunes Search API** for the show name in the URL path (e.g. `darknet-diaries`). It accepts a result only if its name matches the slug. No Pocket Casts page is fetched.
    2.  **CORS proxy chain**: Only if the search finds nothing and **Enable CORS proxy** is on. Fetches the page through a sequence of proxies (user-configured → AllOrigins → CodeTabs). If the setting is off, the plugin reports an error instead.
    3.  **RSS link in the page**: Looks for the RSS `<link>` tag in the fetched HTML.
    4.  **iTunes search by title**: If the link is hidden, it extracts the podcast title from `og:title` and searches iTunes for it.

    A `pca.st` short link uses the first step only.

  - **Mastodon**: Automatically auto-discovers and resolves profile URLs to their RSS feeds.
- **Content Validation**: The system fetches the URL content and performs a "smoke test":
  - It checks the first 2048 characters for common feed signatures: `<rss`, `<feed`, `<rdf:rdf`, or specific XML namespaces (`http://purl.org/rss/1.0/`).
  - It verifies that the feed actually contains "items" or "entries" (otherwise it shows a warning about an empty feed).
- **Discovery Logic**: If a regular website URL is provided (e.g., `https://example.com`), the plugin attempts to:
  1.  Look for `<link type="application/rss+xml" ...>` tags in the HTML.
  2.  Search for common feed paths (e.g., `/feed`, `/rss.xml`, `/atom.xml`).
  3.  Follow specialized rules for WordPress, FeedBurner, and arXiv.

## 2. OPML Import Validation

For bulk imports via OPML files:

- **Structure Validation**: Uses a `DOMParser` to ensure the file is valid XML.
- **OPML Compliance**: Specifically looks for the `<opml>` root element and a `<body>` section.
- **Feed Extraction**: Validates that the file contains at least one valid `<outline type="rss" ...>` or similar entry before allowing the import.

## 3. Robust Fetching (Bypassing Restrictions)

To ensure feeds load even when servers have strict cross-origin (CORS) policies:

- **Proxy Fallback**: If a direct fetch fails and **Enable CORS proxy** is on, a feed refresh tries public CORS proxies in sequence: AllOrigins, CodeTabs, Isomorphic-Git, ThingProxy, and RSS2JSON last. On Android it tries only AllOrigins. A refresh does not yet use the proxy selected in settings ([#2112](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2112)).
- **JSON-to-XML Conversion**: RSS2JSON returns the feed as JSON, so the plugin rebuilds a valid RSS XML structure from its response for internal processing.

## 4. Technical Implementation

The following files manage the feed validation and redirection logic:

### Core Services

- [media-service.ts](../../src/services/media-service.ts): Contains platform-specific detection and URL transformation logic (e.g., `isYouTubeFeed`).
- [feed-parser/](../../src/services/feed-parser/): Handles fetching and parsing. [feed-parser.ts](../../src/services/feed-parser.ts) only re-exports it. The main parts are:
  - [feed-validation.ts](../../src/services/feed-parser/feed-validation.ts): signature detection (`isValidFeed`).
  - [feed-fetch.ts](../../src/services/feed-parser/feed-fetch.ts) and [feed-fetch-proxies.ts](../../src/services/feed-parser/feed-fetch-proxies.ts): direct fetch and proxy fallbacks.
  - [podcast-platform-resolver.ts](../../src/services/feed-parser/podcast-platform-resolver.ts): Apple Podcasts and Pocket Casts resolution.
  - [xml-parser/](../../src/services/feed-parser/xml-parser/): low-level XML parsing.
- [opml-manager.ts](../../src/services/opml-manager.ts): Logic for parsing and merging OPML files.

### UI Components

- [feed-manager/](../../src/modals/feed-manager/): Holds the `AddFeedModal` and `EditFeedModal`, which orchestrate the resolution process and display status updates.
- [import-opml-modal.ts](../../src/modals/import-opml-modal.ts): Manages the file selection and preliminary validation of OPML files.
- [feed-preview-modal.ts](../../src/modals/feed-preview-modal.ts): Provides a visual preview of feed content before finalizing additions.

## 5. Implementation Notes

### URL Reassignment in Modals

When implementing platform resolution (YouTube, Podcasts, Mastodon) within the `AddFeedModal` or `EditFeedModal`, it is critical to reassign both the local `feedUrl` (used for the immediate preview fetch) and the shared `url` variable.

Failure to reassign the `url` variable will cause the "Save" button to use the original user-pasted URL instead of the resolved RSS URL, likely leading to parse errors during background refreshes.

## 6. Advanced Podcast Platform Resolution Patterns

When a podcast platform (like Pocket Casts) hides its RSS feeds or uses private APIs, we use the following "Semantic Discovery" pattern:

### Proxy Rotation

Many CORS proxies (like AllOrigins) are unreliable. Once the iTunes slug search has failed, and only if the user allows the CORS proxy, the `resolvePocketCastsUrl` function implements a fallback chain:

- **Prioritize User Settings**: If the user has a custom proxy, try it first.
- **Failover to AllOrigins, then CodeTabs**: If a proxy returns a timeout (522) or error, immediately retry with the next service.

### Metadata-to-Search Fallback

If direct scraping fails because the platform has removed the RSS `<link>` tag:

1.  **Extract Identifying Metadata**: Use flexible regex (accounting for varied attribute order) to pull the `og:title`.
2.  **Safeguard against Generic Titles**: Ignore placeholder titles like "Pocket Casts Plus" to prevent incorrect search matches.
3.  **Cross-Platform Search**: Query a stable, public directory (like the **iTunes Search API**) using the extracted title to find the canonical RSS feed.

This "Search → Scrape → Search" pattern is highly resilient to front-end changes on the source platform.
