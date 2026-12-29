# RSS Dashboard Testing Guide

## 1. Current Test Status

Run `npm run test:unit -- --coverage` for the current test-file/test-pass
counts and coverage percentages. Coverage is enforced via Vitest thresholds in
`vitest.config.mjs` (currently lines `55`, branches `45`, functions `50`) and
should be treated as a ratcheted floor, not just a report — see the Coverage
Gate section in `CONTRIBUTING.md` for the ratchet rules.

## 2. Test-Driven Development (TDD)

This project relies heavily on **Test-Driven Development (TDD)** to maintain stability, especially when integrating with Obsidian's DOM and managing complex background parsing.

We follow the standard TDD cycle:

1. **Red**: Write a failing test first. If fixing a bug, write a test that reproduces the bug.
2. **Green**: Write the minimum amount of code necessary to make the test pass.
3. **Refactor**: Clean up and optimize the implementation, secure in the knowledge that your tests will catch regressions.

## 3. Test Organization and Structure

Our tests live in the `test_files/unit/` directory. Historically, tests were kept in a flat directory structure. **Moving forward, all tests should be organized into folders mirroring the `src/` directory**.

### Recommended Folder Structure:

- `test_files/unit/services/`: For core business logic (e.g., parsers, state managers, background sync).
- `test_files/unit/views/`: For UI tests and DOM interaction logic (e.g., dashboard, podcast-player, reader-view).
- `test_files/unit/utils/`: For standalone helper functions (e.g., date formatting, validation).
- `test_files/unit/components/`: For reusable isolated UI components and Obsidian modals.

_Note: Grouping tests by feature or module makes it much easier to maintain the suite and understand coverage._

### Characterization tests

A test that pins current behavior before a refactor, bugs included, is named `*.characterization.test.ts` and lives in the same folder as the module's other tests. Mark each pinned bug with `// BUG: pinned, see #<issue>`. CI keeps these files read-only on `refactor/*` pull requests; see **Characterization tests** in the [architecture guardrails](../architecture.md#characterization-tests).

### Sibling callers of a changed shared function

When a shared function's **inputs or resolution order** change, list its callers and add or keep a **stability characterization test for each sibling caller** — a test that pins the caller's observable result across the newly-varied input. Covering the caller you changed is not enough: a fallback or a new source can change what a sibling caller matches or renders. Write it as a normal `*.test.ts` beside the caller's other tests (the CI-locked `*.characterization.test.ts` rules above apply only to `refactor/*` work). The `publisherDescription` fallback added to `getArticlePreviewSummaryText` (#959) was covered for the card blurb, but the keyword filter's feed-only sibling (`getArticleFilterSummaryText`) left its empty-feed case unpinned.

### Shared and isolated test environments

`vitest.config.mjs` sorts every test file into one of two projects by reading its source:

- `shared-environment` runs with `isolate: false`, so files in the same worker reuse one jsdom and module graph. This is several times faster.
- `isolated-environment` gives each file a fresh environment. A file lands here when it uses `vi.mock`, `vi.doMock`, `vi.stubGlobal`, `vi.stubEnv`, `vi.useFakeTimers`, `vi.resetModules`, `vi.importActual`, `vi.spyOn` on a global, `globalThis.`, `(global as`, assigns to `window.<name>`, redefines a property on `window`/`document`/`navigator` (`Object.defineProperty`), patches a `.prototype`, or touches `process.env`, `localStorage`, or `sessionStorage`.

Shared files also run `test_files/unit/vitest.shared-environment.setup.ts`, which detaches any listener a file leaves on `document` or `window` and empties the body when the file ends. Unhandled errors from a stale listener fail the run, so keep that cleanup if you change the setup.

You do not register anything: adding one of those calls moves the file by itself. If a test passes alone but fails in the full run, or the reverse, it probably leaks state; add its path to `ALWAYS_ISOLATED` in `vitest.config.mjs`, then fix the leak and remove the entry.

The config canonicalises the repository root before it builds the `main` aliases, so a test file resolves to one module graph however vitest is launched (`npx vitest`, `npm run test:unit`, or `node node_modules/vitest/vitest.mjs` as the pre-commit hook runs it). A launch path whose case differs from the on-disk path would otherwise load `main.ts` and its imports a second time; `test_files/unit/main/module-graph-identity.test.ts` pins that (#1319). The canonical root is also what lets `vitest related <relative path>` resolve its arguments to the same ids, so the pre-commit hook still selects the tests a change touches.

## 4. Test Suites Reference

### Core Services

- **Feed Parser (`test_files/unit/services/feed-parser.test.ts`):** Validates RSS/Atom/JSON parsing, encoding detection, and URL conversion.
- **Article Saver (`test_files/unit/services/article-saver.test.ts`):** Validates markdown generation, template variables, and vault persistence.
- **OPML Manager (`test_files/unit/services/opml-manager.test.ts`):** Validates import/export and folder merging.
- **Highlight Service (`test_files/unit/services/highlight-service.test.ts`):** Validates regex generation and DOM-based highlighting.
- **Apple Podcasts Service (`test_files/unit/services/apple-podcasts-service.test.ts`):** Validates URL resolution, cache behavior, guard rails, and error handling for Apple Podcasts lookup.
- **Web Viewer Integration (`test_files/unit/services/web-viewer-integration.test.ts`):** Validates Web Viewer plugin integration, DOM injection, save flows, and helper behavior.

### Views

- **Dashboard View (`test_files/unit/views/dashboard-lifecycle.test.ts`):** Validates main view orchestration, pagination, and multi-filter persistence.
- **Discover page (`test_files/unit/views/discover-page.test.ts`):** Validates topics, search, sorting, adding feeds, and the page of a feed.

### Components

- **Sidebar (`test_files/unit/components/sidebar-core.test.ts`):** Validates sidebar rendering, toolbar actions, and tag filters.
- **Modals:** Extensive coverage for feed management, OPML import, and settings modals in `test_files/unit/modals/`.

## 5. Explaining the Purpose of Each Test

Because this is an open-source project, contributors come with varying levels of familiarity with the codebase. To make tests as readable as possible:

1. **Use descriptive `describe` blocks**: Group related functionality.

   ```ts
   describe("FeedParser - OPML Import", () => { ... })
   ```

2. **Write clear `it` statements explaining behavior, not implementation**:
   - ❌ `it("calls the save function when btn is clicked")`
   - ✅ `it("persists the new feed to settings when the user submits the form")`

3. **Comment complex setups**: If your test requires a lot of setup (mocking Obsidian APIs, polyfills, or complex settings objects), add a one-line comment explaining _why_ the setup is necessary.
   ```ts
   // Polyfill the MediaElement API so the Podcast Player can simulate playback
   installMediaElementPolyfills();
   ```

## 6. Writing Fast Integration Tests

Many of our tests go beyond strict unit testing (testing a pure function) and test the integration of our components with the DOM.
We use `jsdom` alongside custom polyfills (`test_files/unit/test-dom-polyfills.ts`) to simulate the Obsidian environment. This yields high confidence without the massive overhead of end-to-end (E2E) browser tests.

- Always clean up the DOM between tests with `document.body.empty()`.
- Mock file system and external network calls (e.g., using `vi.spyOn(obsidian, "requestUrl")`).

### What the media-element polyfills model

`installMediaElementPolyfills()` imitates the parts of a real audio or video
element that the podcast player depends on, and it is deliberately not a no-op:
`play()` settles `paused` and fires `play`; `pause()` does the same and fires
`pause` **only when the element was playing**; and `load()` empties the element
— `paused` back to true **without a `pause` event**, position back to 0, and
`emptied` — which is what loses a listener's place across a source switch
unless the player re-seeks it, and why the player keeps the play intent itself
rather than reading `paused` back. The `play()`/`pause()`/`load()` shapes were
measured in Chromium, the engine Obsidian ships.

Nothing is fetched, so a source never opens by itself. A test that needs a
switched-in source to become playable calls `signalMediaMetadata()`, and one
that needs it to fail dispatches an `error` event. `HTMLMediaElement` is a gap in
jsdom rather than an Obsidian behaviour, so ADR 0014's contract test, probe
ledger and canary carry no media facts; this section and the polyfill's own
comment are where the modelled behaviour is recorded. Strengthen either when
you find a media behaviour the player relies on and the polyfill does not have.

## 7. Best Practices

1. **Mocking Obsidian APIs**: Use the stubs in `test_files/stubs/obsidian.ts`. If a required API is missing, expand the stub.
2. **Environment**: Ensure `environment: 'jsdom'` is set in the test file or config if testing DOM-reliant code.
3. **Fixtures**: Keep large XML/JSON fixtures in dedicated `fixtures/` files (e.g., `test_files/unit/fixtures/`).
4. **Cleanup**: Always use `document.body.empty()` or `vi.clearAllMocks()` in `afterEach` to ensure test independence.
5. **Descriptive Naming**: Write clear `it` statements explaining _behavior_, not implementation (e.g., `it("persists the new feed...")` not `it("calls the save function...")`).

## 8. Running Tests

- **Run all tests**: `npm run test:unit`
- **Fast local gate** (format, lint, production types, test types only — it runs no part of `check:compliance` and builds no bundle, so it is a per-iteration loop): `npm run check:fast`
- **Is my base current?**: `npm run check:branch-fresh` (fetches `origin/dev`; fails when it moved)
- **Watch mode**: `npx vitest`
- **Coverage report**: `npm run test:unit -- --coverage`
- **Tests affected by a change**: `npx vitest related --run <changed files>`
- **Mutation testing (opt-in)**: `npm run test:mutation`

### Mutation testing (opt-in, not a gate)

`npm run test:mutation` runs StrykerJS over the two highest-risk pipelines to
check that their tests not only execute the code but catch changes to it. It is
an **opt-in, local/release-time command**: it is not part of `npm run test:unit`,
`npm run build:validated`, or any CI gate, and its result never blocks a pull request.

The run is scoped by `stryker.conf.json` (the mutated files) and
`vitest.mutation.config.mjs` (the test files), which reuse this repository's real
`vitest.config.mjs` projects so the `obsidian` stub alias, the jsdom setup, and
the shared/isolated split match a normal test run:

- Mutated: `src/services/feed-refresh-runner.ts`,
  `src/services/feed-refresh-scheduler.ts`,
  `src/services/feed-operation-tracker.ts`, and `src/services/article-saver.ts`.
- Tests: the eight files selected in `vitest.mutation.config.mjs`.

On a 16 GB / 16-core developer machine the full run takes roughly 45 minutes at
`--concurrency 3`; raise or lower `--concurrency` to suit the machine. Treat the
mutation score as a **conservative floor, not a target**: it counts only the
selected test files, so a path another test file covers (the refresh
announcements, an article-saver caller) can still show as a survivor. Use it to
find untested behavior and file follow-ups, not to chase a percentage.

`vitest related` runs every test file whose imports reach the files you name,
including What's New notes and repository scripts. A change to a widely
imported utility can select most of the suite.

The pre-commit hook runs only the tests related to the staged files; GitHub
Actions runs the full suite with coverage for pull requests and pushes to
`dev` or `master`. The pre-push hook skips local checks. See **Git Hooks** in
[CONTRIBUTING.md](../../../CONTRIBUTING.md#git-hooks).

Pull requests also publish the built plugin for manual testing: the `Test`
workflow's `validate` job attaches `main.js`, `styles.css`, and `manifest.json`
as `rss-dashboard-pr<number>-<sha>` (pull requests only, kept 30 days), and the
`PR build comment` workflow links it on the pull request. Download it from the
run's Artifacts section, or `gh run download <run-id>`. See **Manual Testing a
PR Build** in
[CONTRIBUTING.md](../../../CONTRIBUTING.md#manual-testing-a-pr-build) for how to
load it.

## 9. Palette command ids

Command-palette commands are a test contract: a test or an agent runs a command
by id (`app.commands.executeCommandById("rss-dashboard:<id>")`), so an id never
changes once released. The commands live in
`src/commands/palette-commands.ts`; each one calls the same view method its
hotkey calls and sets no default hotkey (suggested bindings are documented, not
shipped). Reader and dashboard commands use `checkCallback`: they are listed
only while that view is open, and `checking=true` never changes anything.

| Group     | Ids                                                                                                                                                                                                                                                                            | Available                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Settings  | `open-settings-general`, `-storage`, `-display`, `-sidebar`, `-media`, `-article-saving`, `-rules`, `-highlights`, `-import-export`, `-tags`, `-about` (one per page in `NATIVE_PAGE_NAMES`)                                                                                   | Always                             |
| Dashboard | `dashboard-focus-search`, `dashboard-clear-filters`, `dashboard-filter-all`, `-unread`, `-read`, `-starred`, `dashboard-view-list`, `-card`, `-feed`, `dashboard-collapse-all-folders`, `dashboard-expand-all-folders`, `dashboard-mark-all-read`, `dashboard-mark-all-unread` | A dashboard view is open           |
| Reader    | `reader-next-article`, `reader-previous-article`, `reader-close`, `reader-toggle-star`, `reader-toggle-read`, `reader-open-tags`, `reader-open-original`                                                                                                                       | A Reader view is open              |
| Readers   | `toggle-reader-auto-scroll`                                                                                                                                                                                                                                                    | A dashboard or Reader view is open |
| Help      | `show-keyboard-shortcuts`                                                                                                                                                                                                                                                      | Always                             |
| Global    | `toggle-youtube-focus-mode`, `toggle-podcast-chapter-markers`                                                                                                                                                                                                                  | Always                             |
| Existing  | `open-dashboard`, `open-discover`, `refresh-feeds`, `toggle-sidebar`, `show-version-in-status-bar`, and the import/export commands in `main.ts`                                                                                                                                | See `registerCommands`             |

`dashboard-mark-all-read` and `dashboard-mark-all-unread` act on the current
filtered view, like the header-menu buttons, with no confirmation. Their Notice
names the view using the article header title, for example `Marked 14 items as
read in All Unread articles`; with nothing to change it is `No unread items in
current view` (or `No read items in current view`).

The version status bar item (Display setting "Show version in status bar") has
`role="status"` and the accessible name `RSS Dashboard version <version>`.
Clicking it runs `open-dashboard` behavior: it reveals the open dashboard
rather than adding another. The item is not a tab stop; the keyboard route to
the same action is the `open-dashboard` command.

## 10. Icon buttons and the Reader toolbar

Icon-only controls are built with `createIconButton()` in
`src/utils/icon-button.ts`: a native `<button type="button">` with a required
accessible name (`label`) and optional `aria-pressed`, `aria-expanded`, and
`aria-haspopup`. It is the only code that writes the `data-rss-action` and
`data-rss-region` hooks. Tests and agents should find a control by role and
name first; use a hook only to tell apart controls that share a name.

The Reader toolbar (`role="toolbar"`, name `Reader actions`, region
`reader-toolbar`) and the dashboard's inline reader toolbar (region
`inline-reader-toolbar`) are one Tab stop each (`attachRovingToolbar` in
`src/utils/roving-toolbar.ts`): Left and Right Arrow, Home, and End move
between the buttons, and Tab leaves the toolbar. Actions: `save`, `read`,
`star`, `tags`, `format`, `menu`. Both are built by `renderReaderToolbar()` in
`src/components/reader-toolbar.ts`. A podcast episode's download action is not a
toolbar control: it is an entry in the `save` button's menu (`podcast-download-menu.ts`),
which reads `Download podcast audio` until the episode is stored locally and
`Delete podcast download` after. The accessible names of `read`, `star`, and
`save` change with the article's state, because the view writes its tooltips to
`aria-label`; look those up by `data-rss-action`.

## 11. Refresh live region and the ready flag

Each dashboard view has one visually hidden status region, class
`rss-dashboard-refresh-announcer`, with `role="status"` and
`aria-live="polite"`, inside its own root (`containerEl`). It is created by
`createLiveRegion()` in `src/utils/live-region.ts` and survives re-renders. A
popout or a second open dashboard has its own region.

Refresh announcements come from `FeedRefreshRunner` through the workspace event
`rss-dashboard:refresh-announcement` (`src/services/refresh-announcements.ts`).
One message per event, never per feed:

| Event                   | Text                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| Run starts              | `Refreshing 3 feeds.` or `Refreshing <feed title>.`                   |
| Run finishes            | `Refresh finished: 4 new articles, 1 feed timed out, 2 feeds failed.` |
| Run finishes, none new  | `Refresh finished: no new articles.`                                  |
| User stops a global run | `Refresh stopped.`                                                    |
| Run throws outright     | `Refresh failed: <message>`                                           |

A background refresh of due feeds (intent `due`) and the interval scheduler's
global refresh (intent `scheduled`, also the startup refresh) are quiet: no
start message, and a finish message only when it found articles or errors. A
manual global refresh (intent `global`) is fully announced. A background feed
import that settles with a failed or timed-out feed reports one message per
batch on the same event and region; a successful import announces nothing (see
`test_files/unit/main/background-import-announcements.test.ts`). To assert in a
test, read the region's text, or observe it with a `MutationObserver` to count
announcements (see `test_files/unit/main/refresh-announcements.test.ts`).

`data-rss-ready` is set on the dashboard view root (`containerEl`) by
`markViewReady()` in `src/utils/view-ready.ts`, the only code that writes it. It
is absent until the first render has finished, present afterwards, and removed
when the view closes, so a reopened dashboard starts absent again. A harness
waits for `.workspace-leaf-content[data-type="rss-dashboard-view"][data-rss-ready]`
(the tab header carries the same `data-type`, so name the content class)
instead of a timeout. It is a convenience signal; it never replaces role and name queries.

## 12. Plugin dialogs

Every plugin modal extends `AccessibleModal` (`src/utils/accessible-modal.ts`), never
Obsidian's bare `Modal`; a unit test fails if a production file does. Obsidian's
`Modal` supplies initial focus and Esc only (checked on 1.14.4). `AccessibleModal`
adds the rest on `containerEl` (the `.modal-container` under `<body>`, which also
holds the portal menus a modal mounts beside `.modal`):

- `role="dialog"` and `aria-modal="true"`.
- The name, from the modal's visible heading through `aria-labelledby` (the modal
  title, else the first heading or `setHeading()` row). A modal with no visible
  heading overrides `getDialogLabel()`, which becomes an `aria-label`. Find a dialog
  by `role=dialog` and its name, for example `Add feed`.
- Tab and Shift+Tab wrap inside the container. The listener is on the container, not
  the document, and ignores a Tab a widget already handled (`defaultPrevented`).
- On close, focus returns to the element that was focused when the modal opened, if
  it is still connected and no other modal holds focus.
