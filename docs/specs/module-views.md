---
id: module-views
type: submodule-design
status: draft
title: Package — views and media players
parent: architecture
---

# Package — views and media players

## Responsibility

Host the plugin's screens as Obsidian `ItemView`s, and run the reader's media
players.

- `RssDashboardView` — dashboard shell, sidebar host, article list, filters,
  and the inline reader.
- `ReaderView` — the dedicated reader: article content, save, tags, and the
  podcast and video players it owns.
- `DiscoverView`, `KagiSmallwebView` — feed discovery and small-web browsing.
- `PodcastPlayer`, `VideoPlayer`, `renderEpisodeDetails` — plain classes
  mounted inside the reader, torn down with `destroy()`; they are not views.

## Boundary

May import components, modals, services, utils, and types. Three views
(`dashboard-view`, `discover-view`, `kagi-smallweb-view`) are on the `main.ts`
importer ratchet, all type-only; new views must not join them. The reader takes
settings and the article saver as getters rather than holding them, so a synced
settings reload is visible without a rebuild.

## Invariants

- **The plugin never caches a view.** Each leaf gets a fresh instance from the
  `registerView` factory.
- **The one sanctioned view cycle is `dashboard-view ↔ reader-view`**; a new
  view-level cycle is an architecture exception.
- Players are owned by the reader and destroyed with it; nothing else keeps a
  player reference.
- Reader chrome that mutates article state goes through the same services the
  dashboard uses, so the two surfaces cannot disagree about read, star, or tag
  state.
- **An in-place re-render keeps the article list scrolled where the reader
  left it.** Entering or leaving selection mode, removing a tag from selected
  articles, undo, and a full `refresh()` put the article that was at the top of
  the viewport back at the same offset — or the nearest surviving article when
  it was removed — and fall back to the pixel scroll position when no old row
  remains. On a full `refresh()` a selected article's own positioning
  overrides it, and nothing is restored when no article list is rendered. Navigation, filter and page
  changes still show the top of the new list.
- All DOM access uses `activeDocument` / `activeWindow` so popout windows keep
  working.
- **A player that cannot play says so.** `PodcastPlayer` has one failure block
  (`podcast-player-error`) and one polite status region: a failure with no source
  left to try writes one sentence into both, and the sentence is taken back when
  a source reports metadata, starts playing, or the episode changes. A fallback
  that works, an ordinary source switch, and a source that is merely slow write
  nothing — the message only ever means playback stopped. The missing-audio cause
  (a feed with no audio URL) uses the same block but is not announced, because it
  is a permanent state the listener met on load rather than a change.

## Known gaps

`dashboard-view.ts` (~5,200 lines) and `reader-view.ts` (~3,300 lines) are the
largest production files. They are measured by the function-length and
complexity rules, not a file line cap.
