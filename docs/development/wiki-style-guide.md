# Wiki style guide

Rules for the user guides in `docs/user/`. The GitHub Wiki is built from that
folder, so every wiki edit is a pull request to this repository. The rules are
adapted from the
[Obsidian Help style guide](https://help.obsidian.md/style-guide). The design
decisions are in
[issue 921](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/921).

## Page types

Each page has one type and one section. Do not mix types: link to the other page
instead.

| Type        | Answers                          | Shape                                         |
| ----------- | -------------------------------- | --------------------------------------------- |
| `tutorial`  | "Show me how to begin"           | One path from start to finish, no options     |
| `how-to`    | "How do I do this task?"         | Numbered steps for one goal                   |
| `concept`   | "How does this behave, and why?" | Explanation, order of evaluation, examples    |
| `reference` | "What is the exact value?"       | Tables and lists, complete within their scope |

`Home`, `Report a bug` and `Contributing` use the closest type.

## Files and front matter

- Put each page in its section folder: `start-here`, `get-started`, `how-to`,
  `concepts`, `reference`, `help` or `contributing`.
- Name the file as the page title with hyphens, for example
  `Filter-articles-by-keyword.md`. The wiki shows the file name as the title.
- File names must be unique across all folders, because the wiki is flat.
- Add the page to [`_Sidebar.md`](../user/_Sidebar.md). The shared footer is
  [`_Footer.md`](../user/_Footer.md).
- The lowercase files directly in `docs/user/` only point to moved guides. The
  changelog or the app links to them. Do not add content there.
- Start every page with this front matter. The wiki build removes it.

```yaml
---
type: how-to
since: 2.8.0
verified: a39ca281
covers:
  - src/services/highlight-service.ts
  - src/hotkeys/
---
```

`since` is the first version that has the feature the page describes. `verified`
is the commit on `dev` at which you checked every behavior claim against the
code. Update it only when you check the whole page again.

`covers` lists the source files that decide what the page says. End a folder
with `/`. For a page with no code behind it, write `covers: none - <reason>`.
`npm run check:docs-coverage` fails in CI when the list is missing or names a
file that does not exist.

## Keep pages current

- **Changelog fragment.** Each fragment has a `docs:` line with the wiki pages
  that the change updates, or `none - <reason>`. See the
  [release notes workflow](release-notes-workflow.md).
- **Generated tables.** The tables between `<!-- generated: … -->` and
  `<!-- end generated -->` in [Settings](../user/reference/Settings.md),
  [Commands](../user/reference/Commands.md) and
  [Template variables](../user/reference/Template-variables.md) come from the
  code, and a unit test fails when they differ. After you change a setting, a
  command or a template variable, run `npm run docs:reference`. It writes the
  rows. For commands and variables, it keeps the other columns, which are
  written by hand, and puts `TODO: describe` in a new row. The test fails until
  you replace that text.
- **Settings paths.** The same test checks that each
  `Settings → RSS Dashboard → …` path in the wiki uses names that the app has.
- **Release gate.** `npm run check:docs-current` lists the pages whose covered
  code changed after their `verified` commit. Check each page, then set
  `verified` to the current commit of `dev`. `npm run check:release-ready`
  fails for a stable version while a page is on the list, and prints the list
  for a beta. `CONTEXT.md` and `docs/SECURITY.md` are on it too.

## Build and publish

`npm run wiki:build` writes the wiki pages to `.wiki-build/`, which Git ignores.
The build fails on a link to a missing page or file, on a relative link that is not
written as `[text](path)`, and on two pages whose names differ only in case. A unit test builds the real pages, so CI finds these errors
in a pull request.

A page directly in `docs/user/` is a pointer from an old guide address. The build
leaves these out of the wiki, so put new pages in a section folder.

The **Publish wiki** workflow uploads the pages from `master`. It is switched off
until the repository variable `WIKI_PUBLISH_ENABLED` is `true`
([#924](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/924)).

## Page body

- Start with an H1 that matches the file name, then one or two sentences that
  say what the reader gets.
- End with a **Related pages** section of two to five links.
- Mark each section about a feature newer than 1.0.0 with `_Added in 2.8.0._`
  on its own line under the heading. Take the version from `docs/releases/` or
  GitHub Releases. If you cannot confirm it, leave the line out.
- The build adds the "Edit this page" link. Do not write one.

## Words

- Write for a person who uses Obsidian and does not read code. Describe exact
  visible behavior: order, limits, defaults, case sensitivity and edge cases. Do
  not name functions, files in `src/` or internal data fields.
- Use the terms in [CONTEXT.md](../../CONTEXT.md).
- Use short sentences, active voice and the present tense. Address the reader as
  "you".
- Use sentence case for headings.
- Put UI labels in **bold**, exactly as the app shows them.
- Write menu paths as **Settings → RSS Dashboard → Rules**.
- Write "select", not "click" or "tap". Write "turn on" and "turn off" for
  toggles.
- Put keys, file names, folder names, URLs and typed values in `code`.
- Do not name or compare other feed readers, except in the migration guides.

## Markdown

- Use relative Markdown links between pages, for example
  `[Tags](../concepts/Tags.md)`. Do not use `[[wikilinks]]`.
- Do not use footnotes. The wiki does not support them.
- Use only these callouts: `NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`. Use
  `WARNING` for behavior that surprises people or can lose data.
- When behavior is a known defect, describe what the app does now and link the
  open issue.

## Screenshots

Use a screenshot only where the interface is not obvious from the text. Text
must make sense without it. Do not use GIFs or video.

Until the release candidate is cut, write a placeholder in this exact form:

```markdown
<!-- screenshot: add-feed-window | The Add feed window with a feed URL entered and a folder selected | desktop, dark theme -->

> **Screenshot placeholder:** The Add feed window with a feed URL entered and a folder selected.
```

The comment holds a unique kebab-case ID, what to show, and the surface. The
visible line repeats what the picture shows and becomes its alt text. To list
every picture that is still needed, run:

```bash
git grep -n "<!-- screenshot:" -- docs/user
```

To replace a placeholder, capture the picture from the
[fixture vault](fixture-vault.md), with no personal data. Save it as
`docs/user/images/<id>.png`, and replace both lines with:

```markdown
![The Add feed window with a feed URL entered and a folder selected](../images/add-feed-window.png)

_Captured in 3.0.0._
```
