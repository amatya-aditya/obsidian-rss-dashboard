---
id: module-composition-root
type: module-design
status: draft
title: Composition root — main.ts
parent: architecture
---

# Composition root — main.ts

## Responsibility

`main.ts` is the only place modules are constructed and wired, and the only
place that talks to Obsidian's plugin lifecycle. It owns the settings object,
builds every service from it, registers views, commands, the ribbon, the
settings tab, and the `obsidian://` protocol handler, and orchestrates startup
and shutdown. Feature logic belongs behind those services
([ADR 0015](../../docs/adr/0015-main-ts-decomposition.md)).

What stays here deliberately: `onload`/`onunload`, view access and activation,
settings-backed service rebuild, startup prompts, saved-article checks,
article-state sync and rollback, playback progress, the storage-migration
facade, and import/export notices. Many of its methods are single-statement
delegates over services; that is the facade the public plugin methods keep.

## Boundary

It may import anything. Nothing may import it: the importer ratchet in
`scripts/check-architecture.mjs` allows only the files listed in
`scripts/architecture-baseline.json` and may only shrink. The settings tab is the
one runtime import; the rest are type-only. New code takes a
narrow structural interface instead — `registerPaletteCommands` over
`PaletteCommandPlugin` is the model.

## Invariants

- Views are created fresh per leaf by the `registerView` factory and never
  cached on the plugin; the reader receives settings and the article saver as
  getters so a synced settings reload cannot leave it stale.
- `onload` waits for the settings, not for the articles, because Obsidian
  waits for `onload`
  ([#2093](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2093)).
  Until `ArticleLoad` finishes, the feeds in memory have no or only some
  articles. New startup work, commands and views that read or change articles
  go through `whenArticlesLoaded`; commands do so by default. An unload before
  that point drops what waits and writes nothing.
- Two timer semantics must not drift: sidebar status redraws coalesce on a
  trailing 250 ms window (only the first request starts the timer); batch
  progress redraws throttle on the leading edge with no trailing redraw. The
  soft refresh timeout is never cleared.
- An allowed runtime cycle is a closed set: `dashboard-view ↔ reader-view` and
  `main ↔ settings-tab`. Everything else fails the gate.
- Cancelling the pending startup refresh delay must not leave automatic
  refresh off for the session: the scheduler is re-armed from the cancel path.
  #450 shipped the opposite bug and this is its regression guard.

## Known gaps

The facade is still one of the largest production files. Decomposition landed as
a sequence of extractions (ADR 0015), so the remaining size is not unfinished
work. `npm run check:architecture` prints the current line counts.
