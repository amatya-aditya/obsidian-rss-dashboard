---
id: ui-design
type: architecture-design
status: active
title: UI design spec — surfaces, controls, and visual rules
parent: architecture
owner: maintainers
last_reviewed: 2026-12-14
obsidian_reference: "1.13.7 desktop"
min_app_version: "1.13.4"
related:
  - docs/adr/0014-obsidian-test-stub-fidelity.md
  - docs/development/compliance-patterns.md
  - docs/development/test_coverage/testing-guide.md
  - docs/development/fixture-vault.md
---

# RSS Dashboard Design Spec

## Update History

- 2026-12-22: **Revealing Controls Without Moving Hit Targets** now covers the sidebar's **Search settings** toggle, which shares its saved state with the article menu's (#2090)
- 2026-12-22: **Revealing Controls Without Moving Hit Targets** now reveals the article menu's search options with the **Search settings** disclosure toggle, saved as a preference, instead of on field focus; the **Search** and **Explain search** buttons are gone and Enter submits (#1927)
- 2026-12-14: Raise the recorded minimum app version to Obsidian 1.13.4 for the 3.0 line; 2.9 and earlier retain 1.8.7 (#403)
- 2026-12-12: Record **Revealing Controls Without Moving Hit Targets**: the article menu's search options appear when the field is focused and stay until the menu closes, an accepted search closes the menu onto its own button, a background refresh no longer closes it, and the keyboard-shortcuts reference lives in Settings and the palette command only (#1977)
- 2026-12-09: A free-text field that shares its row with a button (the Media **Podcast audio folder** and its **Choose folder**) takes the row's spare control width and wraps the button beneath it once the two cannot share a line, so the field shows its whole default folder path at the widths the settings layout supports (#1937)
- 2026-11-19: Calibrate the reviewed settings rows to a 400px settings-pane breakpoint (about a 665px settings window, matching where core stacks its own rows), so the two-column layout holds at tablet widths on mouse and touch alike and stacked rows come from pane width instead of the touch query; size the control column by the text it holds and let the name/help column flex, so no dropdown or button clips its value; keep core's row background on touch instead of an invisible group card, and open **Template variables** by default (#1819)
- 2026-11-16: Set the default settings-row layout to stack at tablet widths, require full-width free-text fields and trailing-edge clear buttons, and document compact numeric/color-value exceptions (#1813)
- 2026-11-16: Clarify Android SVG sizing and paint-layer coverage for plugin-owned icon controls, including custom native-button resets, and require device evidence for the reported form factor
- 2026-10-28: Add **Dropdown Controls**: every dropdown trigger and select shows Obsidian's up/down chevron (`chevrons-up-down`) at its right edge, and every native color picker shows the same hover and focus ring. Settings color rows put the picker right after the row name with no hex readout; Tag appearance defaults are a draft, previewed in their own card, until the user applies them; Tag shape previews are drawn in the applied default colors, and Add new tag shows a live preview chip; native color pickers get a Randomize dice button that rolls any color
- 2026-10-26: Define shared article action icon hover previews and semantic colors across Dashboard and Reader surfaces, with responsive borders on Dashboard controls only
- 2026-10-20: Folder fields use Obsidian's `AbstractInputSuggest` list, styled only through `.rss-folder-suggest-container`, replacing the hand-built dropdown (#1377)
- 2026-10-13: Add **Input Clear Buttons**: every free-text input gets Obsidian's own circle-x clear button through `addInputClearButton`, replacing the plain Lucide `x` buttons; record Obsidian's clear button as a core surface
- 2026-10-12: Pin the keyboard shortcut help rows to the text baseline with the key flush right, remove the native close button so only the header one shows, and stack the help header on mobile (#1013)
- 2026-10-10: Record the native Reader icon-button pattern verified on desktop and Android (#801), with the scoped Reader button reset and the Android Shift+Tab unknown
- 2026-10-10: Align the Reader toolbar tags button with its siblings on the verified scoped-reset path (#979)
- 2026-09-27: Fact-check against the code: stylesheet ownership after the CSS split, Tier 1 navigation (Home, Kagi Small Web, back to Discover), breakpoints, token snapshot, destructive tokens, and the Obsidian 1.13 modal close button. Add metadata, **Testing UI Changes**, and **Open Questions**
- 2026-05-31: Replace !important icon rendering workaround with contain/will-change pattern; add §Android WebView SVG Rendering
- 2026-04-25: Add branding guidance for logo typography and asset storage
- 2026-03-17: Standardize icon rendering using clickable-icon pattern for Android compatibility
- 2026-03-04: Update iPhone modal headroom fix and sync docs
- 2026-03-04: Fix mobile sidebar header top insets for iOS and Android
- 2026-03-04: Initial draft

## Purpose

This document defines the UI design rules for the plugin so visual changes are consistent, intentional, and reviewable.

## Scope

- Dashboard sidebar and header controls
- Discover sidebar controls
- RSS Dashboard settings tabs and settings dialogs
- Modal/mobile navigation surfaces
- Branding guidance for logo typography and logo asset organization
- Common CTA, neutral, destructive, and icon-button patterns
- Discover cards and filter control surfaces
- Typography and hierarchy for interactive controls
- Breakpoint behavior

## Source of Truth Files

Styles live in `src/styles/`, one file per surface, imported in order by
`src/styles/index.css`. The files this spec governs most directly:

- `src/styles/layout.css`: dashboard shell and Tier 1 navigation buttons
- `src/styles/sidebar.css`: dashboard sidebar, feed and folder rows, toolbar icons
- `src/styles/modals.css`: shared modal shell, mobile modal headers and insets, shared primary and danger buttons
- Per-modal files: `add-feed-modal.css`, `edit-feed-modal.css`, `feed-manager-modal.css`, `feed-preview-modal.css`, `import-opml-modal.css`, `import-starred-modal.css`
- `src/styles/controls.css`, `controls-dropdown.css`, `controls-filter-bar.css`: shared controls
- `src/styles/discover.css`: Discover cards
- `src/styles/discover-sidebar.css`, `discover-sidebar-nav.css`, `discover-sidebar-filters.css`: Discover sidebar, secondary tabs, and filters
- `src/styles/kagi-smallweb.css`: Kagi Small Web view
- `src/styles/reader.css`: Reader, including the format menu and status banners
- `src/styles/settings.css`, `settings-keyword-filters.css`, `settings-icon-proxy.css`, and `tag-color-palette.css`: settings rows and their specialized control groups
- `src/styles/input-clear-button.css`: shared clear-button placement and sizing

Breakpoint values come from `src/utils/platform-utils.ts` (see
**Responsive Intent by Breakpoint**).

If this spec conflicts with existing CSS, update CSS to match this spec unless there is a documented exception.

## Design Principles

1. Clear hierarchy: global navigation must read as primary; section navigation must read as secondary.
2. Low visual noise: avoid unnecessary dark strips, heavy fills, and duplicate dividers.
3. Theme-native color usage: prefer Obsidian variables over hardcoded values.
4. Compact touch-safe layout: maintain tap targets without bloating vertical rhythm.
5. Accessibility first: preserve visible focus states and readable contrast in dark/light themes.

## Branding

### Brand Typography

- The logo wordmark uses `JetBrains Mono`.
- Preserve the exact capitalization and spacing used in the approved logo source files.
- Treat `JetBrains Mono` as a branding asset choice for the logo, not as the default UI typeface for the plugin interface.

### Logo Asset Storage

- Store official logo files in `assets/branding/`.
- Use this directory for source and exported logo assets such as SVG, PNG, monochrome variants, and platform-specific marks.
- Keep non-branding screenshots, mockups, and exploratory images outside `assets/branding/` so the folder stays clean and predictable for contributors.

## Component Inventory

Use this format when adding or updating governed surfaces:

- Purpose
- Canonical selector / owner
- Visual hierarchy role
- States
- Breakpoint notes

Current governed surfaces:

- Dashboard primary navigation
  - Canonical selector / owner: `.rss-dashboard-nav-button` in `src/styles/layout.css` (overridden for modals in `src/styles/modals.css`); used by `src/components/discover-sidebar.ts` and `src/views/kagi-smallweb-view.ts`
  - Purpose: switching between the Dashboard, Discover, and Kagi Small Web views
  - Visual hierarchy role: Tier 1 primary navigation
- Discover secondary navigation
  - Canonical selector / owner: `.rss-discover-sidebar-nav button` in `src/styles/discover-sidebar-nav.css` and `src/components/discover-sidebar.ts`
  - Purpose: local content-mode switching inside Discover
  - Visual hierarchy role: Tier 2 secondary navigation
- Mobile modal headers and close affordances
  - Canonical selector / owner: `.modal.rss-mobile-navigation-modal .rss-dashboard-header`, `.modal.rss-mobile-discover-filters-modal .rss-discover-header`, `.rss-dashboard-header-close-button` in `src/styles/modals.css`
  - Purpose: mobile-specific top bar layout, safe-area ownership, dismiss action
  - Visual hierarchy role: structural shell controls
- Folder suggestion list
  - Canonical selector / owner: `.rss-folder-suggest-container` in `src/styles/modals.css`, added to the container of `FolderSuggest` and `VaultFolderSuggest` in `src/components/folder-suggest.ts`
  - Purpose: type-ahead folder choices under a Folder field (Add Feed, Edit Feed, Import Starred, Custom Save, storage and article-saving settings)
  - Visual hierarchy role: transient overlay owned by Obsidian
  - Breakpoint notes: Obsidian mounts the list under `<body>`, opens it below the input, and flips it above when there is no room, on desktop and phone. The plugin adds only left-aligned (`text-align: start`) rows and the tint on the `Add "<name>"` row; it adds no global `.suggestion-container` rule and no keyboard shim
- Keyboard shortcut help rows
  - Canonical selector / owner: `.rss-shortcut-row`, `.rss-shortcut-key-container` and the `.rss-shortcut-help-modal .rss-dashboard-header` override in `src/styles/modals.css`
  - Purpose: a shortcut description with its key pinned to the row's right edge, staying flush when the description wraps
  - Visual hierarchy role: reference metadata
  - Breakpoint notes: row alignment is width-independent; the help header stacks to two rows at the mobile tier (see **Responsive Intent by Breakpoint**)
- Accent CTA buttons
  - Canonical selector / owner: `.rss-dashboard-primary-button` in `src/styles/modals.css` (with import-modal variants in `import-opml-modal.css` and `import-starred-modal.css`), `.rss-discover-ok-button` in `src/styles/discover-sidebar-filters.css`
  - Purpose: confirm, save, proceed, or commit actions
  - Visual hierarchy role: primary action
- Neutral buttons
  - Canonical selector / owner: `.rss-discover-card-add-btn`, `.rss-discover-card-preview-btn` and other neutral action buttons in `src/styles/discover.css`
  - Purpose: secondary actions that should not visually outrank primary CTAs
  - Visual hierarchy role: supporting action
- Destructive buttons
  - Canonical selector / owner: `.rss-dashboard-danger-button` in `src/styles/modals.css` (plus the import modals), `.rss-clear-filter-button` in `src/styles/discover-sidebar-filters.css`, `.rss-discover-card-remove-btn` in `src/styles/discover.css`
  - Purpose: delete, clear, cancel-destructive, or unfollow/remove actions
  - Visual hierarchy role: destructive action
- Clickable-icon controls
  - Canonical selector / owner: `.clickable-icon` pattern with component scope in `src/styles/modals.css`, `src/styles/sidebar.css`, and component/view owners
  - Purpose: icon-only actions with keyboard parity
  - Visual hierarchy role: compact utility action
- Dropdown controls and color pickers
  - Canonical selector / owner: `.rss-dashboard-tag-color-palette-control` (Palette select and Color trigger) in `src/styles/tag-color-palette.css` and `src/components/tag-color-palette-control.ts`; `.rss-dashboard-tag-multi-select-trigger` in `src/styles/settings.css`
  - Purpose: choose one value from a list, or pick a color, without leaving the row
  - Visual hierarchy role: form control
  - States: default, hover, focus-visible, open; see **Dropdown Controls**
- Article action buttons
  - Canonical selector / owner: Dashboard `.rss-dashboard-save-toggle`, `.rss-dashboard-read-toggle`, `.rss-dashboard-star-toggle`, and `.rss-dashboard-tags-toggle` in `src/styles/articles.css`; Reader `.rss-reader-action-button` in `src/styles/reader.css`
  - Purpose: read, save, star, and manage tags for an article
  - Visual hierarchy role: compact article utility actions
  - States: shared inactive, hover, focus-visible, and action-specific selected-state treatment across Dashboard card, feed, list, and Reader presentations; see **Article Action Button States**
  - Breakpoint notes: Dashboard Card, Feed, and List actions share a subtle border at tablet and mobile tiers; Reader toolbar actions stay borderless
- Discover cards
  - Canonical selector / owner: `.rss-discover-card` family in `src/styles/discover.css`
  - Purpose: feed and Smallweb result presentation with metadata and actions
  - Visual hierarchy role: content container
- Discover filter controls
  - Canonical selector / owner: `.rss-discover-filter-header` and `.rss-discover-filter-controls` in `src/styles/discover-sidebar-filters.css`
  - Purpose: search, sort, filter, and bulk action grouping
  - Visual hierarchy role: supportive control surface
- Reader restricted banner
  - Canonical selector / owner: `.rss-reader-inline-banner.rss-reader-paywall-banner` in `src/styles/reader.css`
  - Purpose: explain restricted or paywalled article text and provide a plain source-verification link
  - Visual hierarchy role: supportive status surface

Reader restricted banner styling note:

- Keep this surface as a simple colored status banner.
- Do not use interactive accent treatments (accent stripes, accent-pill links, or accent hover states) for this banner.

## Navigation Hierarchy

### Tier 1: Primary Tabs

Tier 1 navigation moves between the plugin's views:

- In Discover's header: **Home** (back to the Dashboard) and **Kagi** (Kagi Small Web).
- In the Kagi Small Web view: **← Discover**.

The Dashboard itself reaches Discover through the **Discover** icon in the
sidebar toolbar (`src/components/sidebar.ts`), whose position users can change
in settings. That icon follows the clickable-icon pattern, not the Tier 1
button style.

Visual rules:

- Filled active state
- Higher emphasis than all secondary controls
- Font size is one step above secondary tabs at same breakpoint

Canonical selector:

- `.rss-dashboard-nav-button`

### Tier 2: Secondary Tabs

Secondary tabs are `Types`, `Categories`, `Tags` in Discover.

Visual rules:

- Tab semantics, not button semantics
- Inactive: text-only, no fill
- Active: accent text + underline indicator
- Hover: color emphasis only (no full fill)
- Must appear lower priority than Tier 1

Canonical selector:

- `.rss-discover-sidebar-nav button`

## Tab Component Specs

### Primary Navigation Buttons (Tier 1)

- Display: centered inline-flex
- Active treatment: filled accent background
- Typography:
  - Weight: semibold
  - Line-height: tight (around `1.1`)
- Shape:
  - Rounded rectangle (not capsule)
- Size contract:
  - Keep visibly larger than secondary tabs at each breakpoint

### Secondary Tabs (Types/Categories/Tags)

- Display: centered inline-flex
- Base surface: transparent
- Border: no box border, bottom indicator only for active state
- Typography:
  - Weight: medium inactive, semibold active
  - Line-height: compact (`1.0`)
- Size contract:
  - At least one scale step smaller than primary tabs

## Responsive Intent by Breakpoint

- Desktop: `> 1200px`
- Tablet and below: `<= 1200px` (`TABLET_LAYOUT_MAX_WIDTH` in `src/utils/platform-utils.ts`)
- Mobile: `<= 768px` (`PHONE_MAX_WIDTH`)

These tiers use the width of the window showing the view, not the device. At
tablet width and below, the dashboard sidebar becomes a drawer
(`shouldUseMobileSidebarLayout`), including in a narrow desktop window.

Some components also use their own breakpoints (`600px`, `400px`,
`1024px`, `1600px`) and a touch query, `(hover: none) and (pointer: coarse)`.
New rules should use the three tiers above unless a component has a documented
reason to differ.

Rules:

1. Preserve the same hierarchy model at all breakpoints.
2. Modal overrides must not invert hierarchy.
3. Discover secondary tabs must keep tab semantics in both sidebar and modal.
4. Any breakpoint-specific overrides for nav controls must be declared in one place per component and referenced here.
5. Mobile sidebar modal header top spacing must be status-bar aware and may include platform-scoped overrides.
6. The keyboard shortcut help header is a single row above the mobile tier and stacks to two rows at the mobile tier (`<= 768px`); that override lives with the rest of the shortcut-help rules in `src/styles/modals.css`.
7. Settings pages are native Obsidian pages, so Obsidian lays out their rows and decides when a row stacks. Plugin CSS must not restack native rows by window width or touch query. Custom sections marked `rss-dashboard-settings-reviewed` may adapt their own contents when the section is `400px` wide or narrower, on mouse and touch alike. Intentional exceptions must be documented.

### Desktop Intent

- Keep sidebar-based layout for Discover filters and preserve simultaneous visibility of navigation + content.
- Tier 1 and Tier 2 controls should read as distinct by both scale and fill treatment, not only position.
- Card grids may expand horizontally, but card action rows must remain stable and legible.

### Tablet Intent

- Sidebar filters may collapse out of the main layout and be replaced by mobile/modal filter affordances.
- Hierarchy must remain unchanged when controls stack or wrap.
- Wrapped control groups are acceptable, but nav labels and key CTA labels should remain single-line.

### Mobile Intent

- Discover filters and some navigation affordances may move into modal shells.
- Header spacing must be safe-area aware and platform-scoped where needed.
- Primary nav and close affordances must remain easy to hit without oversized vertical chrome.
- Content cards may stack to a single column, but card actions and labels should remain readable without text truncation regressions beyond existing intentional ellipsis patterns.

### Settings Rows and Inputs

Settings layout responds to the available settings pane width. Use the primary
input mode to select touch cards. Reviewed rows keep the label beside their
control until the pane is narrower than `400px`, which is about a `665px`
settings window matching where core's own rows stack; below that they stack
above their control on every input mode. The pane is core's setting-group
column, so it saturates near `688px` and the rule never fires on a wider
window. The control column is sized by the text it holds, core's own model: a
dropdown or button never shrinks below its label, the name/help column flexes to
the remaining width, and a row wraps its control to a second line only when the
two cannot share one. Do not cap the control with a percentage `max-width` or a
percentage `min-width` on the dropdown - both resolve against the very column
that is shrinking and clip the value.

- Keep number, hex and duration fields compact, and free-text fields full
  width; the content-sized rule applies to dropdowns and buttons. A free-text
  field that shares its control with a button grows into whatever width the
  button leaves and keeps a basis wider than the paths its row ships with; once
  the two cannot share a line the button wraps beneath it and the field holds
  the control's whole width. A text input scrolls its tail away instead of
  ellipsizing, so its width is the only thing that shows the value.

- Group related settings by purpose and keep each row on core's own
  `setting-item` background on every device, so the grouping matches the rest of
  the Settings window on that device. Do not paint a group card with
  `--background-secondary`: mobile sets `--settings-background` to the same
  token, so the card and the page were indistinguishable and the grouping
  vanished on phones. The purpose wrappers still group the rows and carry the
  section headings. General, Display, Sidebar, Media, Article saving,
  Highlights, Import/Export, and Tags use this layout. Touch adds roomier
  targets only. Keep the existing Storage, Rules,
  and About presentation. Keep Storage action placement and its full-width
  Feed storage folder and Metadata data.json location fields.
- The settings page list runs General, Storage, Display, Sidebar, Media,
  Article saving, Rules, Highlights, Import/Export, Tags, FreshRSS, About.
  Pages carry no description. Each shows a muted 18px icon before its name. A
  page definition has no icon option, so `src/settings/page-icons.ts` puts the
  icon in the page's description and `src/styles/settings.css` places it; the
  icon is hidden everywhere but the list, and from assistive technology.
- Every color picker on the Tags, Highlights, and Sidebar pages is one circle,
  22px on desktop and 28px on mobile, set through Obsidian's swatch variables.
  Without that a phone draws a full-width bar.
- Position simple switches at the trailing edge beside the label and help. Let
  descriptions wrap with a clear gap to the switch. Keep ordinary text inputs,
  folder paths, and template editors full width where the layout calls for it.
  Numeric and hex fields stay compact and legible.
- Give sliders a wide row below the label and help. Show the value and units and
  keep any existing exact numeric field beside the slider when space permits.
  Cards per row shows **Auto** at zero and keeps numeric entry. Each slider has
  one accessible reset that names the setting and default, stays visible when
  disabled, and uses the slider's existing save path. **No cache size limit**
  disables Image cache limit, its numeric field, and its reset.
- Stack long dropdowns or actions below their description when needed. Related
  buttons may share a row and wrap as a group. Match keyboard order to visual
  order and label icon-only buttons for assistive technology.
- Keep the unread badge switch beside its description, with the compact color
  swatch and editable hex field together beneath it. Both color controls stay
  usable while the badge is off. Keep Sidebar icon reordering, arrows, and
  visibility controls usable at narrower widths.
- Keep the Article saving Markdown editor and save path full width and the
  template actions wrapped on phones. Keep **Template variables** expanded by
  default, so a first-time reader meets the variable reference without guessing
  that the summary opens; it stays collapsible for readers who want it out of
  the way. Apply the shared destructive
  treatment to the template **Clear**, Highlights and Tags **Delete**, Media
  **Clear progress**, and Import/Export **Factory reset** actions.
- Put a highlight's trailing switch beside its text and its color and matching
  controls below. Give **Edit** and **Delete** a dedicated line on phones.
  Keep Import/Export **Copy** paired with **Export**, with **Import** on a
  separate row on phones.
- Keep tag shape and draft appearance previews. Let the palette and color
  selectors wrap without clipping custom colors. Use the existing draft and
  apply scopes. The Background and Text rows share one six-column alignment
  only while the pane can show every value, so they stack below `560px` of pane
  even though the other rows hold their two-column layout down to `400px`; the
  grid needs about `465px` to avoid horizontal scrolling and about `560px`
  before `Purple #8A5CF5` / `Custom #FFFFFF` truncate. In **Auto tagging**, each
  **Add tag** opens the available-tag
  multi-select. Apply shows the selected tags in their actual appearance.
  Keep the add button pinned at the trailing edge and align all six fields in
  one shared desktop control column.
- Position each clear affordance at the logical trailing edge of its field and
  reserve space for text. Scope the settings styles to the plugin's settings
  pane or dialog.

The [2.8 settings prototype](./prototypes/README.md) records the design review,
and the [settings row breakpoint
preview](./prototypes/settings-1819-breakpoint.html) shows the `400px` pane
transition beside the previous `660px` one. Validate the actual settings in
Obsidian in light and dark themes on phone, touch tablet, and narrow
mouse-driven desktop.

### Modal Header Inset Ownership

- Platform marker classes (`.rss-mobile-platform-ios`, `.rss-mobile-platform-android`) live on mobile modal root elements.
- The Android marker is retained as an explicit platform hook. It currently has no built-in CSS rules; Android uses the shared modal styling.
- Mobile sidebar header top-padding tokens and rules are defined in `src/styles/modals.css`, including `.modal.rss-mobile-navigation-modal .rss-dashboard-header` and `.modal.rss-mobile-discover-filters-modal .rss-discover-header`.
- iPhone modal header top spacing must use normalized safe-area tokens (not direct raw `env(safe-area-inset-top)` additions) to avoid duplicate status-bar clearance/headroom.

## Color and Token Usage

Preferred tokens:

- `--color-accent`
- `--interactive-accent`
- `--interactive-accent-hover`
- `--color-green`
- `--color-yellow`
- `--text-normal`
- `--text-muted`
- `--text-on-accent`
- `--background-primary`
- `--background-secondary`
- `--background-modifier-border`

Most-used Obsidian tokens, by `var()` uses in `src/styles/` on 2026-09-27 (count in parentheses):

- `--background-modifier-border` (256): default borders, dividers, and neutral outlines
- `--text-normal` (219): primary body and control text
- `--interactive-accent` (200): primary interactive accent for active states, pills, and CTA surfaces
- `--text-muted` (171): secondary text, helper copy, and subdued icon color
- `--background-modifier-hover` (87): hover fill for neutral controls
- `--background-secondary` (86): raised neutral surfaces such as cards, controls, and grouped rows
- `--background-primary` (75): base app surface and input backgrounds
- `--text-on-accent` (67): high-contrast text/icon color on accent-filled surfaces
- `--text-accent` (46): accent-colored text treatment without a filled background
- `--icon-size` (40): icon dimensions; see **Icon Rendering Standards**
- `--interactive-normal` (25) and `--interactive-hover` (18): Obsidian's neutral button fill and its hover
- `--color-accent` (20): theme accent used by Tier 1 navigation and some legacy high-emphasis surfaces

Destructive and error states use `--text-error` and `--background-modifier-error`.

Accent button pairing rule:

- When a button or tab uses `background: var(--color-accent)` or `background: var(--interactive-accent)`, pair it with `color: var(--text-on-accent)` unless there is a documented accessibility exception.
- Example patterns in the codebase include `src/styles/layout.css` primary nav buttons and Discover accent buttons in `src/styles/discover.css`.

## Token Mapping

| Token                          | Intended purpose                                             | Common usage examples                                                      | Avoid / non-goals                                                                   |
| ------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `--interactive-accent`         | Default interactive accent fill and emphasis color           | Primary CTA states, pills, active controls, focus-adjacent emphasis        | Do not use as a neutral hover replacement for every control                         |
| `--color-green`                | Semantic green state color                                   | Read article action state                                                  | Do not substitute a hard-coded green or vary it by presentation                     |
| `--color-yellow`               | Semantic yellow state color                                  | Starred article action state                                               | Do not substitute a different favorite color in Reader or Dashboard                 |
| `--color-accent`               | Theme accent for high-emphasis nav or legacy accent surfaces | Primary nav active fills, accent-forward tabs, established legacy surfaces | Do not introduce for new generic buttons when `--interactive-accent` fits           |
| `--text-on-accent`             | Contrast-safe text/icon color on accent surfaces             | Text and icons on `--interactive-accent` or `--color-accent` backgrounds   | Do not use on neutral or transparent surfaces                                       |
| `--text-normal`                | Primary readable text color                                  | Headers, labels, body copy, neutral button text                            | Do not use to imply inactive or disabled states                                     |
| `--text-muted`                 | Secondary or lower-emphasis text/icon color                  | Metadata, helper text, inactive icons, secondary labels                    | Do not use when the control needs primary emphasis                                  |
| `--text-accent`                | Accent-colored text without filled background                | Links, active text-only treatments, underline-tab text emphasis            | Do not substitute for filled CTA styling                                            |
| `--background-primary`         | Base app and input background                                | Primary panes, inputs, modal bodies                                        | Do not use when a raised neutral surface is intended                                |
| `--background-secondary`       | Raised neutral control/card background                       | Cards, grouped controls, secondary surfaces                                | Do not use to indicate active selection by itself                                   |
| `--background-modifier-border` | Neutral border and divider token                             | Dividers, outlines, subtle separators, skeleton fills                      | Do not use as a focus ring substitute                                               |
| `--background-modifier-hover`  | Neutral hover surface treatment                              | Hover fill for neutral buttons and selectable rows                         | Do not use for selected-state persistence                                           |
| `--interactive-accent-hover`   | Hover-state accent variant where needed                      | Accent CTA hover or stronger accent affordance                             | Do not add unless the component already distinguishes accent hover from accent rest |

### Token Precedence

1. Use `--interactive-accent` for standard interactive controls and active UI states.
2. Use `--color-accent` for higher-emphasis nav or legacy accent surfaces that intentionally match theme accent styling.
3. Use `--text-on-accent` as the default text/icon pairing for either accent fill.
4. Prefer `--text-accent` for text-only emphasis and link-like affordances.
5. Prefer neutral background and border tokens before introducing custom fills.

For article action buttons, the action-specific state mapping below takes
precedence over the generic active-control color rule.

Rules:

1. Use tokens before introducing hardcoded colors.
2. Hardcoded color values require a comment explaining why token usage is insufficient.
3. Keep active vs hover distinctions consistent across components.

## Interaction State Matrix

| Control type            | Default                                           | Hover                                                                           | Active / selected                                                                                          | Focus-visible                                                  | Disabled                                             | Loading                                                                    |
| ----------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Primary nav buttons     | Neutral or subdued fill with semibold label       | May increase fill or border emphasis without outranking active peer             | Filled accent surface with `--text-on-accent`                                                              | Visible outline using accent-compatible token                  | Reduced emphasis, no fake active fill                | Preserve width; spinner/icon swaps must not shift layout noticeably        |
| Secondary tabs          | Transparent, text-first tab styling               | Text emphasis only, no full fill                                                | Accent text plus underline indicator                                                                       | Visible outline that does not erase underline semantics        | Reduced contrast but still readable                  | Rare; avoid unless content mode switch truly waits on async state          |
| Neutral buttons         | Neutral fill, border, `--text-normal`             | `--background-modifier-hover` and optional accent border                        | May use subtle pressed or selected styling, but should not mimic CTA fill                                  | Visible outline                                                | Opacity and cursor changes without disappearing text | Preserve button label and width while showing progress if async            |
| Accent buttons          | Accent fill plus `--text-on-accent`               | Hover brightness or accent-hover refinement                                     | Same family as hover; active state may darken slightly                                                     | Accent-compatible outline with clear separation from fill edge | Lower emphasis but keep contrast legible             | Spinner allowed; keep text readable or reserve width                       |
| Destructive buttons     | Distinct destructive treatment with readable text | Stronger destructive hover, no ambiguity with neutral controls                  | Persistent destructive emphasis only when the state is truly destructive/armed                             | Visible outline maintained on destructive fills                | Lower emphasis, no misleading active danger state    | Preserve destructive intent while preventing duplicate actions             |
| Clickable-icon controls | Compact hit area with scoped icon rendering       | Background or icon-color emphasis only                                          | Optional selected state if the icon represents a toggle                                                    | Required keyboard-visible outline                              | Reduced opacity and no pointer affordance            | Avoid swapping icon size; loading may use spin only if motion is necessary |
| Article action buttons  | Inactive: `--text-muted`, no extra opacity        | Inactive previews the action color; selected keeps semantic color and brightens | Save: `--interactive-accent`; Read: `--color-green`; Star: `--color-yellow`; Tags: neutral unless selected | Action-color preview; selected brightens; visible outline      | Honor disabled state without disguising selection    | Keep labels and selected-state colors stable during progress               |

### Article Action Button States

Use the same state and color contract for article action buttons wherever they
appear in Dashboard card, feed, and list presentations or in Reader views:

- **Inactive:** use `--text-muted` for the icon. Do not combine it with a
  reduced `opacity`, which would further lower contrast.
- **Hover and focus:** inactive Save previews `--interactive-accent`, Read
  previews `--color-green`, and Star previews `--color-yellow`; an inactive
  Star shows a filled star instead of its crossed-out idle icon. Tags stays
  neutral and uses `--text-normal`. Apply the same previews on hover-capable
  pointers and keyboard `:focus-visible`, with a smooth transition that
  honors `prefers-reduced-motion`. Selected actions keep their semantic color
  and brighten on hover and focus. Preserve the visible `:focus-visible`
  outline.
- **Selected state:** use the same action-specific token on every surface:
  Save uses `--interactive-accent`, Read uses `--color-green`, and Star uses
  `--color-yellow` with its filled-star indicator. The Reader and Dashboard
  must not define different colors for the same action. Tags remains neutral
  unless it represents a persistent selected state.
- **Responsive border:** Dashboard Card, Feed, and List action buttons use a
  `1px solid var(--background-modifier-border)` border at tablet and mobile
  widths (`<= 1200px`) and remain borderless on desktop. Keep all four
  Dashboard action surfaces consistent, including on coarse-pointer devices.
  Reader toolbar actions remain borderless at every viewport width.
- **Layout ownership:** button size, spacing, placement, and touch-target
  dimensions may vary with the containing view. Keep those differences local
  to the view; do not let them change the shared color and interaction states.

## Typography and Density

### Typography

- Section headers: `font-weight: 600`; use `--text-normal`; visually above control labels but below page titles.
- Primary nav labels: semibold (`600`), tight line-height around `1.1`, one scale step above secondary tabs at the same breakpoint.
- Secondary tab labels: medium inactive / semibold active, compact line-height around `1.0`.
- Standard button labels: medium or semibold depending on emphasis; prefer `13px` to `16px` depending on surface density.
- Helper and meta text: use smaller UI sizes and `--text-muted` unless stronger emphasis is required.

### Density

- Do not rely on dark strips to imply hierarchy.
- Use spacing + typography + state treatment to communicate importance.
- Compact control padding should usually stay within `6px 12px` to `8px 14px` unless a mobile touch target requires more.
- Standard gaps inside grouped controls should generally stay in the `6px` to `12px` range.
- Avoid large top/bottom padding around tab rows unless required for touch targets.
- Keep section dividers subtle and singular.

## Shape, Border, and Elevation

- Rounded rectangles are the default control shape; avoid capsule styling unless a surface already establishes it.
- Standard control and card radii should generally stay in the `4px` to `8px` range.
- Default border weight is `1px` using `--background-modifier-border`.
- Underlines or inset accents are preferred over filled surfaces for subordinate navigation such as secondary tabs.
- Filled accent surfaces are preferred for primary actions and active Tier 1 navigation.
- Shadows are optional and should be reserved for overlays, popups, menus, or hover-elevated cards where separation from the background is necessary.
- Do not stack heavy border + shadow + saturated fill on the same control unless there is a clear hierarchy reason.

## Accessibility

This section gives implementation guidance within the project-wide [Accessibility scope and support](../../ACCESSIBILITY.md).

Minimum expectations:

1. `:focus-visible` outlines on keyboard-focusable nav controls ([WCAG 2.4.7 Focus Visible, AA](https://www.w3.org/TR/WCAG22/#focus-visible)).
2. Active/inactive states remain distinguishable without relying on color alone ([WCAG 1.4.1 Use of Color, A](https://www.w3.org/TR/WCAG22/#use-of-color)).
3. Text remains single-line for nav labels (`white-space: nowrap`).
4. Interaction targets remain usable on touch screens.
5. Accent-filled controls must preserve readable contrast in both dark and light themes ([WCAG 1.4.3 Contrast (Minimum), AA](https://www.w3.org/TR/WCAG22/#contrast-minimum); [1.4.11 Non-text Contrast, AA](https://www.w3.org/TR/WCAG22/#non-text-contrast)).
6. Icon-only controls must maintain keyboard parity with standard buttons ([WCAG 2.1.1 Keyboard, A](https://www.w3.org/TR/WCAG22/#keyboard)).
7. New motion on interactive surfaces should respect reduced-motion expectations where animation meaningfully affects perception. This is a project expectation beyond the WCAG 2.2 AA reference; see [2.3.3 Animation from Interactions, AAA](https://www.w3.org/TR/WCAG22/#animation-from-interactions).

### Explicit Accessibility Expectations

- The RSS Dashboard hit-area target is `32 by 32 CSS pixels`, with `40 by 40 CSS pixels` preferred for mobile modal controls and icon buttons. This is a project design baseline; WCAG 2.2 AA [2.5.8 Target Size (Minimum)](https://www.w3.org/TR/WCAG22/#target-size-minimum) sets a `24 by 24 CSS pixel` minimum where applicable, with exceptions.
- Focus-visible styling must remain visible against both neutral and accent-filled surfaces ([WCAG 2.4.7 Focus Visible, AA](https://www.w3.org/TR/WCAG22/#focus-visible)).
- Do not communicate active, destructive, or disabled state with color alone when another signal is feasible ([WCAG 1.4.1 Use of Color, A](https://www.w3.org/TR/WCAG22/#use-of-color)).
- Interactive controls must expose an appropriate name, role, and state, using native semantics where available ([WCAG 4.1.2 Name, Role, Value, A](https://www.w3.org/TR/WCAG22/#name-role-value)). Clickable icons must support `Enter` and `Space` activation ([WCAG 2.1.1 Keyboard, A](https://www.w3.org/TR/WCAG22/#keyboard)).
- If a loading state removes text or swaps icons, the control should retain a stable footprint and accessible labeling.
- New non-essential animations should be short, restrained, and disable gracefully under reduced-motion preferences.

## Implementation Constraints

1. CSS-only visual spec unless behavior changes are needed.
2. Preserve existing class names where possible.
3. Avoid duplicate competing rules across `layout.css`, `discover.css`, and `modals.css`.
4. For new nav variants, document selector ownership in this file.

## Review Checklist for UI PRs

1. Does the change preserve Tier 1 vs Tier 2 hierarchy?
2. Are all breakpoints consistent?
3. Are modal overrides aligned with non-modal behavior?
4. Are only tokenized colors used (or justified exceptions documented)?
5. Are focus-visible and contrast preserved?
6. Are control states defined and consistent for the affected surface?
7. Is the change reflected in this spec if behavior or styling conventions changed?

## Icon Rendering Standards

To ensure cross-platform compatibility (especially Android WebView) and accessibility, all interactive icons follow one pattern: a native `<button type="button">` with an accessible name and explicit SVG sizing. Obsidian's `clickable-icon` class is the default for that button; a surface may replace it with a plugin-scoped button reset, the route the Reader toolbar verifies in **Verified Native-Button Pattern** below.

### Critical: CSS Scoping (Do Not Break Obsidian Core) @design-spec

Obsidian loads plugin styles globally. Any unscoped rule that targets Obsidian core classes can create vault-wide UI failures (ex: Properties showing type-mismatch errors everywhere).

Rules:

- Never ship global selectors like `.clickable-icon`, `.suggestion-container`, `.hidden`, `.status-bar-item`, or `.setting-item` without an `rss-` scope.
- All icon visibility / sizing fixes must be component-scoped, e.g. `.rss-dashboard-modal .clickable-icon svg`, not `.clickable-icon svg`.
- For Obsidian `AbstractInputSuggest` dropdowns, add a plugin-specific class to the suggest container and style that class (do not style `.suggestion-container` globally).
- Keep the CSS collision guardrail passing: `npm run check:css-scope` (runs in `npm run build:validated`).

### Implementation Structure

Use native buttons for icon actions. Migrate existing controls by surface; do
not add new `div[role="button"]` icon actions while legacy controls remain.
Native buttons supply focus, button semantics, Enter/Space activation, and
disabled behavior without custom ARIA or keyboard code.

```typescript
const iconButton = container.createEl("button", {
  cls: "clickable-icon",
  attr: {
    type: "button",
    "aria-label": "Desired Action",
  },
});
setIcon(iconButton, "lucide-icon-name");
```

Keep existing `div[role="button"]` controls only until their surface is
migrated. Preserve their accessible names and custom keyboard behavior until
then. When native button defaults conflict with the icon design, neutralize
them with a scoped selector that includes the plugin surface and button class;
never use `!important`.

### Verified Native-Button Pattern (#801)

The [#801](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/801)
styling spike verified a native icon button under plugin-scoped styling. The
Reader toolbar (`src/views/reader-view.ts`) and the inline reader toolbar are
the working example: each action is a native `<button type="button">` with an
accessible name, built by `createIconButton` (`src/utils/icon-button.ts`), and
each toolbar is one roving Tab stop (`src/utils/roving-toolbar.ts`).

Verified:

- **Desktop** (Windows, Obsidian 1.14.4): accessible names, native Enter/Space
  activation, visible focus, and no host background, shadow, or padding
  leaking into the icon control.
- **Android** (Pixel 10a emulator, API v37.2, 420 DPI; Obsidian 1.14.4; default
  theme; plugin build 401e203): every icon renders with the explicit SVG sizing
  and paint-layer fixes above, and the buttons activate by touch and keyboard.
  That record is evidence for the tested build and device. The current Reader
  toolbar stylesheet uses its scoped button reset but has no local direct-child
  SVG sizing or paint-layer rule; verify the current build again before using
  Reader as a source example for the Android CSS pattern.

Known unknown: Shift+Tab reverses the tab target on desktop but not on the
Android emulator. That is a host/WebView difference, not plugin logic — the
roving toolbar leaves Tab and Shift+Tab to the browser — and is not fixed here.

The Reader toolbar reaches the icon look through a scoped button reset in
`src/styles/reader.css` rather than `clickable-icon` on every button. All six
toolbar buttons — including the tags button, which no longer carries the
dashboard-card class or `clickable-icon` — use that single reset
([#979](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/979)).

### Keyboard Interactivity

Native icon buttons use their built-in Enter and Space activation. Do not add
`role`, `tabindex`, or a `keydown` handler to reproduce button behavior.
Legacy `div[role="button"]` controls keep their keyboard handler until they
are migrated.

### Revealing Controls Without Moving Hit Targets

A control that appears on focus is a hit-testing hazard: browsers resolve a click
from where the press started and where the release ended, so a control that
enters or leaves the layout in between sends the click to whatever now occupies
that spot. The dashboard article menu's regex help line and **Search in:** row
broke a click this way (#1931), and hiding them again without a rule would break
it again (#1977).

- **Reveal on an explicit toggle, never on focus.** The optional rows sit under
  a state class on the area that owns them (`has-search-options` on
  `.rss-dashboard-article-search-area`), set only by the **Search settings**
  disclosure toggle and saved as `display.showSearchOptions` (#1927). Sidebar
  search has the same toggle and shares that state: a press on either updates
  both in place (#2090). Focus and
  blur never add or remove rows: `focusout` is the gesture that fires between a
  press and its release.
- **Reserving the space is the alternative, not the default.** Keeping the rows
  laid out but invisible removes the hazard too, at the cost of a menu that stays
  as tall as its expanded state. Prefer a toggle when the height matters, as on a
  phone; the collapse state is pinned in
  `test_files/unit/styles/article-search-menu.test.ts`.
- **A dismissed surface lands focus on its trigger.** A search the view accepts
  closes the menu and puts focus back on the menu button; a query it rejects
  leaves the menu open with its message, which is the only place that message
  exists.
- **A background re-render does not close an open surface.** A menu rebuilt by a
  render (a feed refresh, for example) is reopened afterwards without moving
  focus, so a phone keyboard is never raised by a render nobody asked for.
- **One home per reference.** The keyboard-shortcuts reference is reached from
  Settings → General → **Keyboard shortcuts** and the always-available
  `show-keyboard-shortcuts` command; a menu row duplicating it was removed.
- **What the toggle costs.** Collapsed rows are out of the Tab order and the
  accessibility tree, so **Search in:** is reachable only after **Search
  settings** is opened; its `aria-expanded` state says so. The Query breakdown is
  removed while hidden, so the field's `aria-describedby` names it only while it
  is shown. Say so when a surface's reveal hides a control rather than
  decoration.

### Styling Guidelines

- **Sizing**: Use the `--icon-size` CSS variable to control the SVG dimensions.
- **Stroke Weights**: Preserve Lucide's default `stroke-width: 2` unless a specific variation is required.
- **Android Visibility**: Use contain: layout style on the container and explicit pixel dimensions on > svg to prevent Android WebView rendering drops. See §Android WebView SVG Rendering: Avoiding !important."

### Input Clear Buttons

Every free-text input has a clear button inside it, at its end: Obsidian's
own control, not a Lucide `x`. Obsidian draws it the same way on desktop,
iPhone, and Android (Android checked by hand, 2026-10-13): a filled circle
with the x cut out, in `--text-muted`, turning `--text-normal` on hover, shown
only while the input holds text. The plugin positions the button at the
wrapper's logical trailing edge so it stays aligned on Android tablets as well
as phones and desktop.

- **Build it with `addInputClearButton`** (`src/utils/input-clear-button.ts`).
  It puts the input in a `.rss-input-clear` container (wrapping it, or using
  a `container` you pass) and appends
  `<button type="button" class="search-input-clear-button" aria-label="Clear">`.
  Obsidian's app.css styles that class, so the icon, size (13px desktop,
  16px or text-scaled on mobile), and color follow Obsidian and its themes.
  `src/styles/input-clear-button.css` positions the button at the wrapper's
  logical trailing edge and resets the native button pill.
  The button also carries `rss-input-clear-button` so that reset outranks
  host button rules, including Obsidian's phone rule that stretches buttons
  in modal setting rows to the full width (Settings is a modal on phones).
  Check a new surface in phone emulation (`app.emulateMobile(true)`).
- **Never add a separate clear control** next to an input, such as a
  `Setting.addExtraButton` with the `x` icon: it wraps below the input on a
  phone.
- **Hidden while empty, by CSS**, the way Obsidian does it: the button hides
  while the input shows its placeholder, so values set by code update it too.
  The helper gives an input with no placeholder a blank one.
- **Clearing** empties the input, keeps focus in it (a phone keeps its
  keyboard), then dispatches `input` and `change` so a `TextComponent`'s
  `onChange` or a commit-on-change listener sees the empty value. Pass
  `onClear` to run your own handler instead.
- **Layout.** A created wrapper is `inline-flex`, as wide as its input. Pass
  `fill: true` for an input that spans its row. Sizing that sat on the input
  (`flex`, `max-width`) moves to the wrapper. In RSS Dashboard settings, free
  text fields fill the control row at tablet width and below; see **Settings
  Rows and Inputs**. Numeric and color-value fields remain compact.
- **Which inputs.** Free-text inputs: search, filters, names, titles, URLs,
  folder paths, patterns, keywords. Not number inputs or text fields that
  hold a number (clearing would save 0 or an invalid value), color, file,
  range, or checkbox inputs, textareas, or a disabled or read-only input (the
  button hides there).

Obsidian's own `SearchComponent` builds the same parts, verified in the
1.8.7 and 1.14.4 app bundles: `div.search-input-container` holding
`input[type=search]` and `div.search-input-clear-button`. The test stub models
it (`SearchComponent`, `Setting.addSearch`), and the stub drift check pins both
class names. Our button is a native `<button>` rather than Obsidian's `div`,
following **Implementation Structure** above.

### Dropdown Controls

Every control that opens a list of choices carries Obsidian's up/down chevron
at its right edge, the way Obsidian's own dropdowns do (checked in 1.8.7 and
1.14.4). This holds for native `<select>` elements and for plugin-built
triggers such as the tag Color button or the tag multi-select button.

- **Icon.** Use the Lucide `chevrons-up-down` icon through `setIcon`, in a
  `<span aria-hidden="true">` inside the control. Do not use `chevron-down`,
  `chevron-right`, or a caret glyph for a dropdown. Those mean expand or
  collapse (a disclosure triangle), not "pick one".
- **Placement.** Right edge, vertically centered, `--text-muted`, sized with
  `--icon-s`. Reserve room for it with right padding on the control, and let
  the label ellipsize before it ever overlaps the icon.
- **Obsidian dropdowns need nothing.** `Setting.addDropdown` already draws the
  chevron; do not add a second one.
- **Native `<select>` styled by the plugin.** A plugin rule that sets the
  `background` shorthand wipes Obsidian's arrow, which is how a styled select
  ends up with none. Reset it explicitly (`appearance: none`), wrap it in a
  positioned container, and draw the chevron over its right edge with
  `pointer-events: none` so clicks still reach the select. The shared
  Palette select in `tag-color-palette-control.ts` is the reference.
- **Name and state.** The chevron is decoration. Give the control its
  accessible name with `aria-label`, and keep `aria-haspopup` and
  `aria-expanded` on button triggers.
- **Captions.** A caption above a dropdown ("Palette", "Color") repeats what
  the row's own label already says. Leave it off when the row has a label or
  heading; the control still needs its `aria-label`. The shared palette control
  takes `showFieldLabels: false` for this.

Existing triggers that still show `chevron-down` (the dashboard's themed
selectors in `src/components/themed-select-popup.ts`) predate this rule. Move
them to `chevrons-up-down` when the surface is next touched; do not copy them.

#### Native color pickers

Every native `input[type="color"]` the plugin draws shows the same soft
accent ring (`color-mix` of `--interactive-accent` at 35%, 3px) on hover and
on keyboard `:focus-visible`. That covers the settings Background and Text
rows, the Add/edit tag modal, the sidebar add-tag picker, and the Import
Starred picker (whose input is transparent, so the ring sits on its wrapper).
A new color picker joins the group in `src/styles/tag-color-palette.css`
instead of inventing its own hover. The ring is a static `box-shadow` with no
transition, so it needs nothing under `prefers-reduced-motion`.

#### Randomize buttons

A native color picker for a tag background or text color has a dice icon button
beside it (`dices`, label and hover text "Randomize", `addRandomizeColorButton`
in `src/components/tag-color-randomize-button.ts`). In settings rows it sits
right after the picker; in the Add/edit tag modal it sits before "Use default".

- **Any color.** A roll is a uniformly random color, with no readability
  guard, so it can be hard to read against the paired color. (Import Starred's
  randomizer is separate and keeps its own lightness band.)
- **Same as picking.** The button sets the picker and fires `input` then
  `change`, so everything listening reacts as it would to a hand-picked color:
  the settings draft and Preview update (nothing saves until Apply), and in the
  modal it switches Use default off.

### Android WebView SVG Rendering: Avoiding `!important`

**This section supersedes the `!important` guidance previously listed under Styling Guidelines.** The prior pattern worked but conflicted with the v2.3.0 remediation goal of eliminating `!important` from the codebase. The approach below solves the same Android WebView failures without it.

**Coverage:** Give a direct-child SVG explicit pixel dimensions when its icon
control is a flex container. Add `contain: layout style` to the wrapper and
`will-change: transform` to the SVG when the icon or an ancestor participates
in opacity/transform transitions, or when WebView has shown a paint-layer
drop. These rules apply whether the control uses Obsidian's `clickable-icon`
class or a plugin-scoped native-button reset. `clickable-icon` is the default
button class, not a prerequisite for the Android fix. A visual reset does not
provide the SVG sizing or paint-layer rules.

#### Why WebView Fails

Android WebView has two distinct SVG-in-icon failure modes:

1. **SVG sizing collapse.** Lucide icons are injected as inline `<svg>` elements with `width` and `height` set to `100%`. WebView does not reliably resolve percentage-based SVG intrinsic sizing when the parent is a flex container without explicit pixel dimensions on the SVG element itself. The icon collapses to 0×0 or an unintended fallback size.

2. **Paint-layer drop.** On certain WebView builds, SVG children of `.clickable-icon` elements can be dropped from the paint layer during layout recalculation when ancestor elements have active `transform` or `opacity` transitions. The prior workaround patched this with `visibility: visible !important`.

#### The Fix: Target SVG Directly, Isolate the Paint Layer

The fix addresses both failure modes at source rather than overriding them with `!important`:

- Set explicit pixel dimensions on the `> svg` element, not only on the `.clickable-icon` container. This is where WebView actually fails to resolve sizing.
- Use `contain: layout style` on the container to isolate the subtree's paint layer.
- Use `will-change: transform` on `> svg` to force compositing, which prevents the paint-drop bug.
- Use the direct child combinator (`> svg`) rather than the descendant combinator (`svg`) to avoid matching nested `<svg>` elements inside compound Lucide icons.

```css
/*
 * Android WebView Icon Rendering Fix
 * Scoped to the component and its own icon control to avoid Obsidian core collisions.
 *
 * Problem: WebView fails to resolve % SVG sizing inside flex containers,
 * and drops SVG children from the paint layer during layout recalculation
 * when transforms/opacity transitions are active on ancestor elements.
 *
 * Fix: explicit pixel dimensions on > svg; contain + will-change resolve
 * the paint-drop bug at source rather than patching with visibility.
 *
 * Ref: design-spec §Icon Rendering Standards
 */
.your-component-scope .your-icon-control {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  contain: layout style;
  width: var(--icon-size, 20px);
  height: var(--icon-size, 20px);
}

.your-component-scope .your-icon-control > svg {
  display: block;
  width: var(--icon-size, 20px);
  height: var(--icon-size, 20px);
  overflow: visible;
  will-change: transform;
}

.your-component-scope .your-icon-control > svg * {
  pointer-events: none;
}
```

#### Constructing Sufficient Specificity

The source stylesheet permits no `!important` declarations. When a core rule
wins the cascade, combine an existing plugin root with the component and its
state or direct child instead of creating an exception:

```css
.rss-dashboard-container
  .your-component-scope.is-compact
  > .clickable-icon
  > svg {
  width: var(--icon-size, 20px);
}
```

Prefer local wrapper or state ownership over IDs, duplicated classes, or an
unscoped `body` prefix. If a core property is itself important, redesign the
plugin-owned wrapper or style a different local property rather than entering
a specificity escalation that requires the same declaration.

## Obsidian Core Surfaces and Version Differences

Plugin styles and code sometimes touch Obsidian's own elements. Obsidian's DOM
changes between versions, and the plugin supports everything from
`minAppVersion` (1.13.4 on the 3.0 line; 2.9 and earlier supported 1.8.7) to
the current release, so target both shapes.

- **Modal close button.** In Obsidian 1.13.7 and 1.14.4 it's
  `.modal-header-button.mod-raised.clickable-icon`, a direct child of
  `modalEl`, and the title sits in `.modal-header`. Obsidian 1.8.7, the floor
  for 2.9 and earlier, still renders `.modal-close-button` (observed on 1.8.7,
  2026-10-13). When a modal replaces the native close button, use
  `removeNativeModalCloseButton` in `src/utils/modal-close-button.ts`, which
  handles both. CSS that styles or hides the native button must list both
  selectors.
- **Input clear button.** `.search-input-clear-button` and its circle-x mask,
  the `--search-clear-button-color` and `--search-clear-button-size` tokens,
  and the hide-while-placeholder rule are the same in 1.8.7 and 1.14.4. Only
  the mobile size differs: 16px in 1.8.7, `max(16px, 16px × text scale)` in
  1.14.4. See **Input Clear Buttons**.
- **Checking a version difference.** `test_files/stubs/obsidian.contract.test.ts`
  records the Obsidian behavior the test stub models, with the version it was
  observed on. Check it before styling or querying a core element, and add an
  expectation when you rely on a new one (ADR 0014).

## Testing UI Changes

Unit tests run in jsdom against `test_files/stubs/obsidian.ts`, which models
Obsidian 1.14.4 desktop (ADR 0014). It's accurate for structure and behavior,
but jsdom doesn't lay out or paint anything. Split checks accordingly:

- **Test in unit tests:** element structure and classes, `aria-label`, native
  `button` tag and `type`, and which icon was set. For native icon buttons,
  assert that custom `role`, `tabindex`, and keyboard handlers are absent, and
  exercise the action through a click event. jsdom does not synthesize the
  browser's Enter/Space activation for buttons, so keyboard activation needs a
  manual browser check. The stub's `setIcon` models Obsidian: it writes
  `<svg class="svg-icon lucide-<id>">` into the element, so assert on the
  rendered `svg.svg-icon.lucide-<id>` rather than SVG geometry. The
  `lucideIconId` helper in `test_files/unit/test-icon-helpers.ts` reads the id;
  an aliased name resolves to a different id (`setIcon(el, "trash")` renders
  `lucide-trash-2`). `setTooltip` stores its text in `aria-label`, as Obsidian
  does. Use `activeDocument` and the element's own window so tests also cover
  popouts.
- **Check by hand:** layout, breakpoints, colors in light and dark themes,
  focus rings, and Android and iOS icon rendering. Use the fixture vault
  (`npm run fixture:vault`, see `docs/development/fixture-vault.md`) at
  desktop width, at tablet width (a window of 1200px or less), and with
  `app.emulateMobile(true)`. Test real devices for the Android WebView SVG
  fixes. For an Android rendering investigation, inspect the button box and
  its direct-child SVG separately so a missing paint layer is not mistaken for
  a hidden control. Verify the affected control on an Android tablet when the
  report is tablet-specific; phone or iOS evidence does not substitute for
  that check. Record the device, Obsidian version, surface, and plugin build.
  For a broader icon pass, audit each distinct component-owned icon styling
  path and its shared callers; repeated `setIcon` call sites using the same
  owner stylesheet do not need separate CSS audits. Unit tests can pin those
  CSS and DOM contracts, but cannot certify WebView painting.

See `docs/development/test_coverage/testing-guide.md` for the testing rules.

## Open Questions

Found in the 2026-09-27 review, each with its own issue.

- **Icon button element: decided; migration is in progress ([#502](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/502)).** Follow
  the accessibility guidelines: use a native `<button type="button">` with an
  `aria-label`, not a `div` with `role="button"`, and style it with Obsidian's
  `clickable-icon` class or a plugin-scoped button reset. The `div` rule dates from 2.3.0-alpha.3 (commit
  `8b0c7d5d`), which blamed the element type for broken icons on Android. The
  Android bug was later fixed in CSS (**Android WebView SVG Rendering**), and
  that fix targets the icon SVG rather than its wrapper. Existing controls are
  migrating surface by surface. Check native button styling on desktop and
  Android as each surface is migrated; the scoped button reset in
  `src/styles/controls.css` removes browser/Obsidian padding, border, shadow,
  and font defaults for the migrated header and sidebar toolbar controls. The
  Reader toolbar spike ([#801](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/801))
  verified the same pattern on desktop and Android; see
  **Verified Native-Button Pattern** above.

---

## Change Management

When a visual pattern changes:

1. Update this spec in the same PR.
2. Link affected selectors/files in PR notes.
3. Include before/after screenshots for desktop + mobile modal where relevant.

## Known Exceptions / Legacy Patterns

- `--color-accent` remains an approved token for established high-emphasis nav surfaces and a small number of legacy accent-forward controls. Do not treat that as the default accent choice for all new buttons.
- Destructive controls use `--text-error` and `--background-modifier-error` (or `--color-red` with a fallback). The remaining hardcoded reds are `#e74c3c` borders in `src/styles/podcast-themes.css` and the YouTube badge color `--rss-color-youtube-badge: #ff0000` in `src/styles/modals.css`, which is a brand color. New destructive styles use the Obsidian tokens.
- Discover header nav buttons and related accent-forward controls intentionally inherit parts of the primary nav visual language. Reuse this pattern only when the control is acting as high-emphasis navigation, not as a generic action button.
- Transitional legacy patterns may remain in place when replacing them immediately would create broad visual churn, but they should not be copied into new components without documenting the reason.

## Reader Format Control Ownership

- Reader quick-format controls live in `src/utils/reader-format-portal.ts` and `src/styles/reader.css`.
- This surface is a compact quick-actions menu, not a stacked settings form.
- Icon-only quick actions in the reader format menu must use scoped `.rss-reader-format-*` selectors together with the `clickable-icon` pattern.
- Lower-frequency reader format controls belong on the `Display` settings page under the `Reader` section.

## Known Current Conventions (September 2026)

- Tier 1 navigation buttons are implemented in `layout.css` and overridden in `modals.css`.
- Discover secondary tabs are implemented in `discover-sidebar-nav.css`, including modal-specific rules.
- Discover secondary tabs use an underline active state to remain visually subordinate to primary tabs.
