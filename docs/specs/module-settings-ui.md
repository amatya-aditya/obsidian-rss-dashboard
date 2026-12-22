---
id: module-settings-ui
type: submodule-design
status: draft
title: Package — settings UI
parent: architecture
---

# Package — settings UI

## Responsibility

Render the plugin's settings: one `PluginSettingTab` that declares native pages
found by Settings search (display, general, sidebar, media, article saving,
highlights, rules, tags, storage, import/export, about, in
`*-search-definitions.ts`, and FreshRSS in `freshrss-settings.ts`), with the
storage recovery notice above them when synced files are missing, plus the
shared row helpers, proxy checks, version status bar, and template-variable
help.

Entry points: `RssDashboardSettingTab` and the `create*SettingsPage` functions,
each taking a narrow plugin interface; `tab-names.ts` as the catalog of pages
that have a command (every page but FreshRSS); `settings-ui-compat.ts` for
Obsidian version shims;
`storage-settings-sections` for the Storage page's rows and actions;
`general-settings-sections` and `general-settings-proxy-section` for the General
page's custom rows.

## Boundary

Only `settings-tab.ts` is on the `main.ts` importer ratchet, at runtime: it
passes the plugin to each page. The direction is toward the narrow interface — a
page declares the settings fields and methods it needs, and
`settings-ui-compat` isolates the version-dependent UI calls.

One cross-package edge exists in this direction: `src/utils/domain-icon-helpers.ts`
imports `settings-ui-compat`. It is one of several upward utils edges; see
[the utils spec](./module-utils.md) for where they are recorded.

## Invariants

- **One native-page catalog.** `NATIVE_PAGE_NAMES` in `tab-names.ts` lists the
  native pages in Settings order, except FreshRSS, which has no command; the
  palette puts General and Storage first. Adding a page is an entry there, its
  `*-search-definitions.ts` page in `getSettingDefinitions`, and its command id
  in `EXPECTED_SETTINGS_IDS` (`palette-commands.test.ts`). Counts derive from
  the lists.
- **Obsidian settings conventions**: no top-level plugin heading, section
  headings through `setHeading`, no "settings" in a heading, sentence case.
- **Narrow interfaces over the plugin class** — a page that needs a new plugin
  member widens its own interface, not the ratchet.
- **Storage controls reflect the active mode and write state**; an action that
  cannot run is not offered, or is disabled with a visible reason.
