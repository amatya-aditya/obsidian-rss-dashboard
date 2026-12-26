# ADR 0036: Merge a synced data.json against an ancestor

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Implemented for [#1452](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1452) in
[PR #1463](https://github.com/amatya-aditya/obsidian-rss-dashboard/pull/1463),
merged on 2026-10-21.

Partly superseded for deleted feeds by
[ADR 0060](0060-share-a-record-of-deleted-feeds.md): a delete now beats an edit
of the same feed. [ADR 0062](0062-put-deleted-folders-in-the-record-of-deletes.md)
does the same for folders. The rules here still decide for feeds and folders that
a version before 3.0 deleted, or that an import leaves out.

## Date

2026-10-21

## Context and problem

When two devices share one vault through Obsidian Sync, each keeps its own copy
of `data.json`, which holds the settings, the feed list and the folder
organization. Sync treats a `.json` file in a visible folder as one opaque file:
the device that uploads last replaces the other's file whole. It makes no key
merge and creates no conflict file, even with "Create conflict file" turned on.

The plugin already guards one direction of this. A local save no longer writes
over a synced change it has not loaded (#1431), and when both sides changed the
feeds or folders it merges them per entry (#1449). The other direction is still
open. If device A renames feed X and device B renames feed Y while they are
apart, B's file replaces A's after both resume. By then A has saved, so A's last
written state and A's memory are the same, and the incoming file reads as pure
remote change. A adopts it whole and X is back to its old name, with no message.
The first Real Sync pass reproduced this twice: two different feeds renamed (the
later upload won whole) and one feed renamed on both devices (the later upload
won, though its edit was older). The evidence is in the run 2 section of the
probe ledger on #1430. The losing edit is unrecoverable from the plugin's last
written state, because that state moves forward on every local save.

This is a data-loss path for edits made on two devices while apart, so the way it
is resolved has to be a durable rule that later sync work follows.

## Decision

Keep a device-local **ancestor** of `data.json`: the state this device last knew
to be shared (see [Ancestor](../../CONTEXT.md)). When a delivered `data.json`
would replace the settings in memory, merge it with this device's own edits per
entry, using the ancestor to tell which side changed what, instead of adopting it
whole.

- **What the ancestor holds.** Per-entry content hashes (feed id, folder path,
  settings group), compared with the same normalisation as an own write: key order,
  `_syncNonce` and `_syncPad` are ignored. It holds no feed titles or URLs. It
  lives in Obsidian's device-local storage, keyed by vault, and never in the vault
  or the plugin folder, which can sync.
- **When it advances.** Only when an external `data.json` is loaded, to the state
  that file held. A local save does not advance it, and neither does a delivery
  that changes only a shard. With no ancestor, the delivery wins whole, as before,
  and the ancestor is seeded from it.
- **The merge.** An entry changed on one side only takes that side. If both sides
  edited the same entry, the delivery wins and the discarded local value is logged
  by entry id. If one side edited an entry and the other deleted it, the edit
  wins, logged by id.
- **This device's own earlier values.** Beside the ancestor, the device keeps
  hashes of the last values it wrote for each entry. If both sides seem to have
  changed an entry, but the delivery holds one of those values, the other device
  only received an earlier change made here. This device's newer value then
  stands, without a Notice. The values of an entry are dropped once a delivery
  and the merged result agree on it (#2237).
- **Giving way.** The device counts how often one of its values stood against the
  same delivered value. After five deliveries it takes the delivered value, with
  the usual Notice. Without a limit, two devices that each keep their own value
  overwrite each other for as long as both run, for example when the other
  device sets an entry back to its earlier value. The limit is above one because
  a device can send its old value again before the newer file reaches it.
  Deliveries that arrive while storage is read-only are not counted (#2237).
  A feed or folder deleted here, which the other device keeps because it changed
  or added it, counts too and comes back after the same limit. An entry only this
  device has is not counted, because giving way would delete it (#2239).
- **Order.** When the delivery wins its conflicts, the delivered order of feeds
  and folders is the skeleton, and an entry only this device holds returns beside
  the neighbour it had here. Both devices then settle on one order. A change of
  order alone is not tracked per entry.
- **Feeds deleted here.** The ancestor also keeps the keys of the feeds this
  device deleted, until a delivery no longer lists them. When a delivered file
  still lists one and its shard is gone, the load drops it instead of waiting for
  the shard in read-only mode, and the merge treats the file as if it did not list
  the feed. If the other device changed the feed, it writes the feed and its shard
  again, and the feed then comes back with its articles. A dropped feed also comes
  back when its shard arrives later, because another device then restored it, or
  refreshed it before it saw the delete. Once a delivered file no longer lists the
  feed, both devices agree on the delete, and a later shard is ignored. The
  dropped entry is kept in memory only, since device-local storage holds no feed
  title or URL. A restart between the list and the shard therefore leaves the feed
  deleted (#2244).
- **Bookkeeping.** Settings every device rewrites on its own refresh or launch
  (`lastRefreshTimestamp`, `lastGlobalRefreshCompletedAt`, `lastShownVersion`)
  take the delivered value without a report or a Notice, since no edit was lost.
  The FreshRSS connection holds two such times, `lastPullAttemptAt` and
  `lastSuccessfulPullAt`. The merge compares the connection without them,
  so a pull on one device neither hides nor undoes a connection change made on
  the other (#2271).
- **Reporting.** The merge writes to `storageLog` by entry id and never logs
  values. A same-entry conflict that discards a local value also shows one short
  Notice with no values.
- **Scope.** `data.json` only. Shards, `user-state.json` and the Legacy JSON and
  Shard v1 modes are not covered.

## Consequences

### Benefits

- An edit made on one device survives a save on another, for everything except a
  same-entry conflict.
- No change to the `data.json` format, so devices on different plugin versions
  still read each other's files.
- The ancestor stores hashes, so it stays small however many feeds exist and
  leaks no feed content.

### Trade-offs

- A same-entry conflict still loses one edit. Without a clock shared between
  devices there is no way to pick the newer edit, so the rule is "the delivery
  wins", which matches Sync's own last-uploader result.
- The ancestor cannot tell a deliberate revert from "never saw it". If device B
  sees A's rename and renames the feed back, A keeps its rename. If B deletes a
  feed after seeing A's edit, A's edit resurrects it. The merge errs toward
  keeping data.
- An entry changed twice here and set back to its first state still takes the
  delivered value, because it then looks unchanged.
- A feed or folder added and removed here, or renamed and then removed, between
  two deliveries can come back.
- If one device deletes a feed or folder that the other just added or renamed,
  before the other received any file from it, the two write over each other until
  the limit above is reached. The deleted entry then comes back. Deleting it
  again removes it on both once this device has saved its settings with the
  entry in them, for example at a refresh. Before that save the other device has
  no sign that this one accepted the entry, so it comes back again.
- A delivery that arrives while Obsidian is closed is not recovered, because
  restoring the local value would need a full device-local copy of the last
  written file.
- Two merge rules coexist: the delivery wins for a same-entry conflict here,
  while memory wins in #1431 and #1449 when a local save meets an unseen
  delivery.

### Existing users and data

- No migration. With no ancestor the first delivery after upgrading wins whole,
  as it does today, and seeds the ancestor.

## Considered options

### Option A — A local record of changes saved but not yet seen

Keep a list of this device's saved changes and replay it when a delivery
arrives. Rejected: the plugin cannot know when another device has seen a change,
so it cannot decide when to drop an entry, and a replay can overrule a real edit
made elsewhere.

### Option B — Per-entry modified stamps in `data.json`

Stamp each entry and let the newest stamp win. This would resolve same-entry
conflicts and tell a revert from a missed edit. Not chosen: it changes the
`data.json` format, #1439 ruled that out of scope, and it needs a clock the
devices share. It remains the way to remove the trade-offs above if the format is
ever opened up.

### Option C — Three-way merge against a device-local ancestor (chosen)

Needs no format change, recovers the common case, and fails toward keeping data.

### Option D — Memory wins on a same-entry conflict

Matches #1431 and #1449. Rejected for this path: each device then keeps its own
value against the other's delivery, saves, and uploads, so the two files overwrite
each other indefinitely. One rule that resolves the same way on both devices
converges in one round.

## Historical precedent

- [ADR 0010](0010-hydration-gated-user-state-garbage-collection.md): absence
  alone never authorizes removal, which is why an edit beats a delete here.
- [ADR 0027](0027-merge-imported-settings-one-group-deep.md): the import-side rule
  that a merge keeps what the other side did not change.

## Implementation notes

- The merge belongs where `loadSettings()` would replace memory with the delivered
  file, and it has to include any save still queued. Reuse the per-entry
  machinery in `settings-group-merge.ts`.

## Related

- [ADR 0035 — Test Real Obsidian Sync in the real vault](0035-test-real-obsidian-sync-in-the-real-vault.md)
- [GitHub Issue #1452](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1452)
- [GitHub Issue #1431](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1431)
- [GitHub Issue #1439](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1439)
- [GitHub Issue #1430](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1430)
