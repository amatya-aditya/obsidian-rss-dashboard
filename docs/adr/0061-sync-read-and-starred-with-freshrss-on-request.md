# ADR 0061: Sync read and starred state with FreshRSS on request

> See the [ADR index](README.md) for other project decisions.

## Status

accepted

## Date

2026-12-24

## Context and problem

[ADR 0054](0054-pull-freshrss-content-one-way-in-3-0.md) ships a one-way connection. An article read or starred in Obsidian stays unread and unstarred in FreshRSS and in every other app that uses the server ([#2264](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2264)).

Four facts shape a two-way sync:

- The Google Reader API gives no time of change for a read mark or star, so "newest wins" is not possible.
- `edit-tag` answers `OK` for an article that FreshRSS does not have, so its answer proves nothing.
- A vault can be open on several devices through Obsidian Sync, which carries article state by itself. Two devices that share one list of unsent changes can overwrite it.
- Obsidian can close at any moment, and the server can be unreachable for a long time.

## Decision

Two-way sync covers read and starred state only. It is a setting, off by default, and it belongs to one FreshRSS account.

- **Turning it on** compares both sides, shows the number of articles that change on each, and starts only after the user confirms. An article read or starred on one side becomes so on both. An imported settings file never turns it on.
- **Each device keeps its own list of unsent changes** in the `device-local` folder beside the article-state journal ([ADR 0059](0059-journal-article-state-changes-on-the-device.md)). Only what the user did on that device goes in: not state that arrived through Obsidian Sync or from the server, and not articles an auto-read rule marked. The list is separate from the journal, because the journal drops old records and unsent changes have no time limit.
- **Changes are sent with each refresh**, then confirmed by reading the server's state again. An unconfirmed change stays in the list. A change for an article the server no longer has is dropped and reported.
- **An unsent change wins** over the server. Otherwise a device applies only what changed on the server since that device last looked. A value that merely differs is left alone, because another device can hold a change it has not sent. This is the ancestor idea of [ADR 0036](0036-merge-a-synced-data-json-against-an-ancestor.md).
- **A later change in the vault wins** over an unsent one. When the vault no longer holds the value of an unsent change, another device changed the article later, or the user did while the setting was off. The unsent change is then dropped.
- **An incomplete server list changes nothing** locally.

## Consequences

- With the setting off, no request that changes the server is sent.
- Changes reach the other side at the next refresh, not at once.
- Each refresh reads the full lists of unread and starred article IDs. Above 100,000 entries in one list, states are not synced and a notice says so.
- If a device is lost before it sends a change, the other devices and the server stay different for that article until someone changes it again.
- A change to an article that is not linked to FreshRSS waits 30 days for a link, then is dropped.

## Considered options

- **Applying the server's value to every article without an unsent change** is simpler, but removes a star that another device synced and has not sent yet.
- **Keeping unsent changes in `freshrss-state.json`**, as the October version did, lets one device overwrite another's list, because that file syncs.
- **Sending each change at once** needs a retry list anyway, and one request per click.
- **Including labels and subscriptions** was left out. Labels needed extra checks before, and a subscription change could remove feeds on the server.
