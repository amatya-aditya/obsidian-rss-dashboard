# ADR 0058: Publish the User Wiki from the Repository

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided in [#921](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/921)
and its two correction comments, which hold the full specification. The build
script and the publish workflow exist
([#922](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/922)), but
the workflow is switched off until
[#924](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/924), so
nothing publishes the wiki today.

## Date

2026-12-22. Records decisions made on 2026-10-08.

## Context and problem

RSS Dashboard had user guides in `docs/user/` but no published wiki. New users
had no guided path, and several features with confusing rules had no guide at
all. Support questions repeated.

A wiki answers that, but a GitHub Wiki is a separate Git repository. Text edited
there skips review and drifts from the code. An earlier set of wiki pages was
deleted because it only repeated other documents. The project needed a place to
publish guides that did not become a second place to maintain them.

## User stories

1. As a new user, I want one guided path from install to a working dashboard, so
   that I do not have to piece it together from the README and issues.
2. As a user, I want the guide to describe the version I have installed, so that
   I do not look for settings that are not released yet.
3. As a contributor, I want to change a guide in the same pull request as the
   code, so that both are reviewed together.

## Decision

**The repository is the only source.** User guides are Markdown files in
`docs/user/`, in one subfolder per section. Existing links to that folder keep
working. The GitHub Wiki is generated output. Changes reach it only through a
pull request, and direct wiki edits are limited to collaborators and are
overwritten by the next publish.

**The project owns the build step.** A tested script in this repository turns the
source into the flat set of pages that a GitHub Wiki needs. It removes front
matter, rewrites links and image paths, adds an "Edit this page" link to each
page, and fails on duplicate page names. The link opens the page on `dev`, where
pull requests go. The workflow then pushes the result to the wiki repository with
plain Git commands.

**The wiki publishes from `master`.** A release merge, or a manual run, publishes
it. The wiki therefore describes the released plugin, not the work on `dev`.

**Page file names are unique across all folders.** The wiki shows pages by file
name alone, without folders. A file is named as its page title with hyphens, and
the landing page is `Home.md`.

The [wiki style guide](../development/wiki-style-guide.md) holds the writing
rules. A guide is updated in the pull request that changes the behavior it
describes. Today reviewers check this. CI and release checks are accepted work in
[#2125](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2125).

## Consequences

### Benefits

- Guides are reviewed like code, and there is no second copy to reconcile.
- Published pages match the plugin that users have installed.
- Source pages stay readable on GitHub, because they use standard relative links.
- A later move to a site generator stays cheap for the same reason.

### Trade-offs

- A correction to a guide waits for the next release merge or a manual run. A
  manual run publishes what is on `master`, not what is on `dev`.
- The project maintains a build script and its tests.
- Contributors cannot use the wiki's own edit button. Each page links to its
  source file instead.
- Until those checks exist, a guide can still fall behind the code.

### Existing users and data

- No plugin data or settings change.
- Old guide file names that the changelog or the app links to stay in
  `docs/user/` as short pointers to the new pages.

## Considered options

### Edit the GitHub Wiki directly

The least setup. Rejected because edits skip review and nothing ties a page to
the code it describes.

### Use the Action's own preprocessing

No script to maintain. Rejected after a trial on a fork: the released version
showed front matter as page text and broke links and images in subfolder pages.
The fixes existed only on the Action's unreleased branch.

### Upload with a pinned release of the Action

The first plan was `Andrew-Chen-Wang/github-wiki-action` for the upload only.
Rejected in review: it downloads an installer and unlocked packages on each run,
so a pinned commit does not fix the code that receives a token with write access
to this repository. It also force-pushes, which can drop a wiki edit.

### Publish from `dev`

Corrections would appear at once. Rejected because the wiki would describe
features that users do not have yet.

### Obsidian Publish, Quartz or MkDocs

Better navigation and search. Rejected for the first version: Obsidian Publish
is a paid service, and the other two add a site to build and host.

### Repository source, own build script, published from `master` (chosen)

Costs one small script and a delay for corrections, and keeps one reviewed source
that matches the released plugin.

## Related

- [#921 — user wiki specification](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/921) (DEC-017, DEC-019, DEC-027 and DEC-028)
- [#922 — publish pipeline](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/922)
- [#2081 — 3.0 documentation pass](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2081)
- [Wiki style guide](../development/wiki-style-guide.md)
- [Wiki landing page source](../user/start-here/Home.md)
