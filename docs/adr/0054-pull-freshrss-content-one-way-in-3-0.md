# ADR 0054: Pull FreshRSS content one way in 3.0

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-16

## Context and problem

The original FreshRSS request came from readers who already use a server to collect feeds. They want to read those articles and save them to an Obsidian vault while keeping their subscriptions in FreshRSS. An OPML import alone would leave them managing the same feeds in two places. The earlier Core plan also included bidirectional article state, which requires persistent outbound changes, conflict handling, and recovery when server writes fail. [Original FreshRSS request](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/50) · [Earlier port plan](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1079#issuecomment-7716182752)

## Decision

FreshRSS remains a 3.0 release requirement and ships in Core under [ADR 0042](0042-keep-freshrss-in-core.md). The 3.0 integration pulls subscriptions and recent articles from an existing FreshRSS account through RSS Dashboard's normal refresh flow. FreshRSS is the sole fetch source for linked feeds. Locally managed feeds continue to refresh directly. Read and unread status, stars, tags, and saved articles are managed in RSS Dashboard. Bidirectional article state can be considered in a later release.

Keep the initial window of up to 50 recent articles per feed. Surface a partial result when the refresh reaches the window and the server offers a continuation. Show the last successful pull and actionable connection or refresh failures. If the server is temporarily unavailable, linked feeds retain their cached articles.

### Amendment, 2026-12-22

The article window is larger than first decided. One refresh reads up to five
pages of 50 articles for each feed, so the first pull brings in up to 250. When
more articles remain, the plugin saves its place and later refreshes continue
from there. So a busy feed catches up over several refreshes, and the consequence
below about articles left outside the window no longer applies. The transfer is
still one way.

### Amendment, 2026-12-24

One way is now the default, not the only mode. A setting that is off by default
syncs read and starred state in both directions, as decided in
[ADR 0061](0061-sync-read-and-starred-with-freshrss-on-request.md). With the
setting off, this decision holds unchanged.

## Consequences

- Users can keep their existing FreshRSS instance and read or save articles in Obsidian. Existing local feed placement and retention apply, and removal of a subscription in FreshRSS leaves the local feed in place. The separate starred-export import remains available. [Local data behavior](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/221) · [Starred import guide](../user/how-to/Import-starred-articles.md)
- The recent-article window bounds refresh work. A busy feed can publish more than 50 articles between pulls, leaving older items outside the window even when FreshRSS still retains them. Pilot evidence can justify deeper catch-up later. [Inbound port](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/2000)
- The feature uses one direction of data transfer, so Core can defer the outbound mutation queue, state reconciliation, and failed-write recovery.

## Considered options

- **Bidirectional state sync** would let readers switch between apps and carry their reading state with them. It adds persistent writes and reconciliation to the Core release and can be revisited after users try inbound delivery.
- **One-time migration** suits people who want to move their library to RSS Dashboard. People who keep using FreshRSS would still need a way to receive new articles.
- **A dedicated headless collector** could serve RSS Dashboard users who want background collection without an existing aggregator. It would introduce a service to deploy, update, and support. Evidence that users regularly miss articles and would run a collector can inform a later decision.
