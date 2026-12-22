# ADR 0047: Add Safe Regex Search to Existing Search Surfaces

## Status

accepted

## Date

2026-12-07

## Context and problem

Issue [#1359](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1359) proposes regular-expression matching for article search. Since that proposal, [#1785](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1785) added the all-article search scope, and its implementation in [PR #1899](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1899) established shared query parsing. The issue's confirmed scope also includes the separate Sidebar search for feeds, folders, and tags.

Regex syntax and case behavior differ between products and engines. This decision needs to preserve existing plain-search behavior, keep the two result domains distinct, and prevent malformed or slow expressions from disrupting the UI.

## Decision

RSS Dashboard will add slash-delimited, JavaScript-flavored regex expressions to its existing search surfaces. A complete `/pattern/flags` expression is regex; escaped slashes belong to the pattern. In Sidebar search, a regex can follow an existing qualifier such as `tag:`. Incomplete slash text and ordinary URLs remain literal plain searches. Empty patterns, malformed expressions, and flags outside the supported allowlist are rejected with accessible feedback.

Regex matches the existing targets independently: article titles in Dashboard article search; feed names, folder names and paths, tag names, and article tags that surface matching feeds in Sidebar search. Sidebar regex evaluates a tag's full name. Existing plain-search semantics stay unchanged, including case-insensitive matching and literal `*`; the inaccurate sidebar hint that describes `*` as a wildcard will be corrected.

Regex is case-sensitive by default. Support `i`, `m`, `s`, and `u`; reject `g` and `y` because their stateful matching can produce inconsistent results when reused. Sanitization validates and bounds input without escaping or rewriting the regex pattern. Only whitespace outside the expression is trimmed, and a tested pattern-length limit is enforced.

Dashboard article search continues to apply on Search or Enter. Sidebar search continues to update live after its existing debounce and minimum-length rules. Compile and evaluate regex in a terminable worker with a time limit. Cancel stale work; on invalid input or timeout, keep the last complete results and report the state accessibly rather than displaying partial matches.

### Amendment, 2026-12-22

[#1927](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1927) changed two details of Dashboard article search:

- Enter is the only way to submit a search. There is no Search button.
- A **Match case** toggle in the search field makes plain text case-sensitive. It
  is off by default, so plain searches still ignore case. It does not apply to a
  regex, whose own flags decide case.

Sidebar search and the regex rules above are unchanged.

## Consequences

### Benefits

- Obsidian users can use a familiar slash-delimited syntax and combine regex with sidebar qualifiers.
- Plain queries keep their existing matching behavior.
- Invalid patterns and expensive matches have clear recovery behavior, including a way to stop long-running work.
- Both search surfaces retain separate result domains while sharing the query-matching contract.

### Trade-offs

- The worker and timeout path add implementation and test complexity.
- Regex follows JavaScript semantics, which are not interchangeable with every regex dialect. The help text must name the flavor and explain the supported flags.
- A pattern-length limit is an additional constraint users may encounter; the limit should be selected and verified during implementation.

### Existing users and data

- Search queries are transient UI state. No stored data, settings, or migrations change.
- Plain search results remain compatible. Regex is activated only by a complete slash-delimited expression.

## Considered options

### Article-title regex only

This is narrower, but does not satisfy the confirmed issue scope to support the Sidebar search domain as well.

### Separate Regex toggle

Some community plugins use a toggle. RSS Dashboard instead adopts Obsidian's documented slash-delimited Search convention, which also composes naturally with `tag:` and other Sidebar qualifiers. [Obsidian Search help](https://obsidian.md/help/Plugins/Search)

### Synchronous matching on the UI thread

This is simpler, but a pathological backtracking pattern can take a long time to match. A worker can be terminated at the time limit, preserving a responsive UI. [OWASP ReDoS guidance](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS)

## Historical precedent

Obsidian Search documents slash-delimited JavaScript regex and supports combining a regex with a search operator. FreshRSS also uses slash delimiters and documents `i` and `m`, while warning that advanced regex behavior can depend on its database engine. These precedents inform the syntax, but RSS Dashboard explicitly follows JavaScript semantics. [Obsidian Search help](https://obsidian.md/help/Plugins/Search) · [FreshRSS regex syntax](https://freshrss.github.io/FreshRSS/en/users/10_filter.html#regex)

## Related

- [GitHub Issue #1359](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1359)
- [GitHub Issue #1927](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1927)
- [PR #1899 — Add all-article dashboard search](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1899)
- [ADR index](README.md)
- Near-term follow-up: an interactive “Explain search” view showing query interpretation, sidebar scope, and a match count against current local data.
