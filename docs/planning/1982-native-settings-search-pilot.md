---
created: 2026-12-14
issues:
  - https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/403
  - https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1071
  - https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1074
  - https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1982
---

# Native Settings search pilot: measured 1.13.4 behavior

## Goal

Record what Obsidian **1.13.4** — the declared 3.0 floor — actually does with a
plugin Settings tab that describes two rows declaratively, so the 3.0 Settings
migration can build on measured behavior instead of assumptions from a newer
host. This document holds the evidence and the limitations the migration has to
carry; the production change remains in the release plan, not here.

## Tested artifact and hosts

| Item             | Value                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Prototype branch | `test/1982-native-settings-search-pilot`, commit `39a5937edd6dc169813eeb195d86a884455e1f5f` (unmerged, pushed for review)                   |
| Plugin build     | `3.0.0-dev`, `manifest.minAppVersion` 1.13.4; fixture `main.js` and `styles.css` matched the repo build (`npm run fixture:doctor --verify`) |
| Fixture vault    | `.fixture-vault`, Shard storage v2, 168 articles (166 with summary/description), Dashboard open, `showSummary: true`, scale 100             |
| Desktop host     | Windows, Obsidian **1.13.4**, disposable `--user-data-dir`, 1439×900 window                                                                 |
| Mobile host      | Android 36 AOSP **emulator** (`FreshRSS_API_36_Light`), Obsidian **1.13.4** APK (`versionCode` 353) — see the deviation below               |

**Desktop host caveat.** The machine's installed Obsidian 1.14.4 shell ignores a
profile app archive older than the shell itself (read from its `app.asar` boot
logic), so priming `obsidian-1.13.4.asar` into a disposable profile is not
enough. The pass used the official 1.13.4 installer's extracted x64 payload
(its `app.asar` and `obsidian.asar` both declare 1.13.4). Auto-update was
disabled in the disposable profile (`obsidian.json` `"updateDisabled": true`).
`scripts/obsidian-profile.mjs` currently primes the newest local or published
archive only; a pinned-version path remains a follow-up if the floor must be
rehearsed repeatedly.

**Mobile deviation.** No physical device was attached, so the mobile evidence
used the AOSP emulator with the 1.13.4 APK. This is recorded as a deviation from
the issue's physical-mobile requirement, not as a passed criterion for it.

## What the prototype declares (the binding under test)

- `RssDashboardSettingTab.getSettingDefinitions()` returns a native `Display`
  page whose `Dashboard` group holds the two pilot rows:
  - **Show summary** — `control: { type: 'toggle', key: 'display.showSummary' }`.
  - **Article title size** — a `render` row around the shared settings slider,
    keeping the percentage readout, exact value and reset button.
- The remaining settings stay in one `searchable: false` **All settings** root
  block whose `render` mounts the legacy imperative surface (tab bar and tab
  content) with host row chrome removed, and the two pilot rows omitted from the
  legacy Display tab so each preference has one editable copy.
- `getControlValue` / `setControlValue` are overridden with dotted keys resolved
  against nested `plugin.settings`. Writes await `plugin.saveSettings()` — the
  settings-store path (`settingsStore` → `feedStorageRepository.persistSettings`),
  not the host default `plugin.settings[key]` + `saveData` — and then re-render
  the active Dashboard for `display.showSummary`.
- Existing settings shortcuts call `activateTab(tab, section)`, which re-renders
  the mounted legacy surface in place. The prototype adds no private Obsidian
  API.

## Results

| Check                                              | Desktop 1.13.4                                     | Mobile 1.13.4 (emulator)            |
| -------------------------------------------------- | -------------------------------------------------- | ----------------------------------- |
| Native search lists both pilot rows                | yes, under `Display / RSS Dashboard`               | yes                                 |
| Selecting a result opens the nested `Display` page | yes                                                | yes                                 |
| Row scrolled into view / flashed                   | yes                                                | yes                                 |
| Row usable without extra navigation                | row focused; one Enter reaches control             | control operable by touch directly  |
| Toggling Show summary changes card/feed summaries  | immediate                                          | immediate                           |
| Article title size changes and reset restores      | immediate; reset returns to 100%                   | immediate; touch drag and reset     |
| Values survive an app restart                      | yes                                                | yes                                 |
| Reopening from native search shows saved values    | yes                                                | yes                                 |
| Existing settings shortcut routes                  | Display → Reader, Tags, Rules, Highlights landed   | not re-driven through the device UI |
| `npm run check:settings-layout`                    | **fails**, 645 `no row or group background` issues | not run (emulator)                  |

### Search landing at the floor

On desktop 1.13.4, the native search box finds **Show summary** and **Article
title size** under `Display / RSS Dashboard`. Selecting either result opens the
**nested declarative `Display` page** (page header and back button present),
scrolls the row into view, flashes it, and focuses the `.setting-item` row.

- One Enter on the focused row moves focus to the first focusable control (the
  toggle's label for Show summary; the range input for Article title size).
  Space toggles; Arrow keys move the slider in steps of 5.
- On touch (mobile, and consistent with a 1.14.4 desktop probe) no keyboard
  focus is moved: the page opens, the row is visible, and the control is
  directly operable by tap.
- This refines the earlier wording that "keyboard focus lands on the toggle or
  slider itself": the host focuses the row, and the control is one activation
  away. The measured contract is **row scrolled into view and focused, control
  operable with one Enter/Tab** (desktop) and **row visible, control operable by
  touch without further navigation** (mobile).
- Nested-page navigation for a **search result** works at 1.13.4. Programmatic
  navigation to a declarative page from plugin code has no public API at that
  version; the prototype therefore keeps the existing shortcut routes on the
  legacy root surface instead of adding a private-API dependency.

### Store and view effects

- **Show summary**: off/on reflected immediately in card and feed views (desktop:
  69 summary nodes / 19 cards with summaries ↔ 0; mobile: summaries gone and
  restored on the Dashboard). The value is written to
  `rss-dashboard-data/data.json` through `saveSettings()`.
- **Article title size**: desktop keyboard steps 100 → 120, and the reset button
  (disabled at default) returns the value to 100 with focus back on the slider.
  The Dashboard article list receives
  `--rss-dashboard-article-title-scale: 1.2` (title computed at 19.32px versus
  16.1px at scale 1). Mobile touch dragged the slider to 180% and reset restored
  100%; the dashboard title visibly grew.
- **Restart persistence**: after editing both preferences
  (`showSummary: false`, `articleTitleScale: 135` desktop; `false` / `180`
  mobile), restarting Obsidian on the same profile kept both values, the
  Dashboard effects, and the values shown when reopening each control from
  native search. Defaults were restored afterward.

### Existing settings shortcut routes

On desktop 1.13.4, `plugin.openSettingsToTab(...)` — the method the Dashboard and
Reader shortcut buttons call — landed in the legacy surface as intended:

- `Display` + `Reader` → `Display` tab, `[data-rss-settings-section="reader"]`
  present and scrolled into view.
- `Tags` → `Tags` tab; `Rules` → `Rules` tab; `Highlights` → `Highlights` tab.

The native `Display` page entry and the `All settings` block coexist at the root.
The mobile UI was not driven through these routes; the desktop result covers the
method both buttons call, and this is recorded as desktop-only verification.

### Layout check failure

`npm run check:settings-layout -- --profile <dir> --expect-vault <vault>` on
desktop 1.13.4 exits 1: 45 tab checks produced **645 findings**, all
`no row or group background`, at widths 600/700/850/900/1440 and every reviewed
tab. Two truncation notes only (850px Tags color-palette label, 3px; not
failures).

Reading: the legacy surface mounted inside a declarative `All settings` render
row (host row class stripped, nested inside core `.setting-group > .setting-items`)
loses Obsidian 1.13.4's settings-row background styling. The migration must fix
the mounting structure/styling — or adopt a section-level mount — before this
check can be a 3.0 gate.

## Limitations and follow-ups

- **Coverage is not agreed here.** Which settings must be searchable in 3.0,
  whether rows are declared individually or as searchable section rows, and the
  alias policy belong to the post-pilot coverage agreement. The pilot proves both
  the row-level declarations used here and the section-level model (searchable
  section rows, inactive tabs hidden by CSS, an element hook so search jumps
  switch the active section) are viable on 1.13.4.
- **Settings information architecture.** Search selection reaches nested pages in
  1.13.4, but plugin-initiated navigation to them has no public API at the floor.
  The production migration must choose between keeping an imperative root mount
  for existing routes or accepting a private-API dependency; this pilot did the
  former.
- **Layout styling** as above; the 645 background findings are reproducible from
  the log and are not a test-stub artifact.
- **ADR and vocabulary.** The durable record for binding declarative controls to
  the existing settings store (through `getControlValue` / `setControlValue`),
  and any "searchable setting" vocabulary, wait for the coverage agreement.
- **Mobile**: emulator only; a physical-mobile pass at 1.13.4 remains open.
- **Desktop host provisioning**: pinned-version priming in
  `scripts/obsidian-profile.mjs` is a follow-up if the floor is rehearsed on a
  machine whose installer is newer than the floor.

## Reproduction

```sh
# Desktop floor (requires a genuine 1.13.4 installation, not just an asar in the profile)
npm run fixture:doctor -- --profile <dir> --installer <obsidian-1.13.4>/Obsidian.exe \
  --expect-version 1.13.4 --launch
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> viewport desktop
node scripts/obsidian-cdp.mjs --profile <dir> --expect-vault <vault> open-settings rss-dashboard

# Mobile floor
adb install -r -d Obsidian-1.13.4.apk
# open the fixture vault via "Open folder as vault", trust the author,
# then use Settings search for "Show summary" and "Article title size"
```

Screenshots of each observation (desktop and mobile, including the layout-check
log) were captured during the run and can be attached to the issue on request;
no binary evidence is committed here.
