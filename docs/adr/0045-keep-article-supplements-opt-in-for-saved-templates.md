# ADR 0045: Keep Article Supplements Opt-In for Saved Templates

> See the [ADR index](README.md) for how to read and browse project decisions.

## Status

accepted

## Date

2026-11-30

## Context and problem

Fetched article pages can place useful material after the main article text:
source credits, journal references, citations, notes, or appendices. The same
part of a page can also contain recommendations, navigation, newsletter or
social prompts, and generic site boilerplate. Treating everything after the
article as body text would mix those unrelated modules into saved notes, while
always dropping the end matter loses article-associated information.

The extractor already recognizes a bounded set of supplemental section
headings and excludes common page modules. Cross-publisher examples from
ScienceDaily, Nature, and PLOS ONE informed the decision, but those candidate
page patterns do not establish live-extractor coverage. See the evidence
comment on [Issue #1839](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1839#issuecomment-7292618786).

## Decision

Keep positively identified article supplements separate from the main fetched
body. A saved template may opt in to appending those sections after its
rendered template body. Include their headings, text, and links when the bounded
extractor recognizes them; do not append arbitrary page end matter or separate
recommendations, navigation, newsletter, social, or generic footer modules.

The option belongs to each saved template and defaults to off. Saves without
that option enabled keep the existing body-only output, including the default
save path.

## Consequences

### Benefits

- Users can preserve article attribution and references in templates where
  they want them.
- Unrelated page modules do not become part of the saved article body.
- Existing templates and body-only saves retain their current output.

### Trade-offs

- A bounded heading list can miss supplements that use an unrecognized heading
  or page structure.
- Candidate cross-publisher examples are research leads, not a claim that each
  publisher's current live page is covered by the extractor.

### Existing users and data

- Existing templates with no value for the option behave as disabled; no
  migration is required.
- The fetched body and default body-only output remain unchanged.

## Considered options

### Append all page content after the article

This would preserve more material without needing section recognition, but it
would also capture recommendations, navigation, newsletter and social modules,
and site boilerplate. It does not preserve a clean article boundary.

### Put recognized supplements into the main fetched body

This would make the information available to every fetched save, but would
change existing body-only output and remove the user's choice to keep it out.

### Keep supplements separate and append them only for opted-in templates (chosen)

This retains the article-associated sections the extractor can identify while
preserving the current body-only default and avoiding arbitrary page end matter.

## Related

- [GitHub Issue #1839 — Add an opt-in for article references and credits in saved fetched versions](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1839)
- [ADR 0037 — Read Site-Specific Content Only from the Page the Fetch Already Returned](0037-read-site-specific-content-only-from-the-fetched-page.md)
