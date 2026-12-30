# ADR 0065: Share a Record of Deleted Articles

> **What is an ADR?** An Architecture Decision Record explains an important
> product or technical decision, why it was made, and the alternatives considered.
> See the [ADR index](README.md) to browse all project decisions.

## Status

accepted

Decided for [#2407](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2407).

## Date

2026-12-30

## Context and problem

An article that is only taken out of the feed file comes back as new at the next
refresh, because the feed still lists it. It also comes back from the feed file of
another device. A delete therefore needs a record that outlives the article.

The cleanup of `user-state.json` in
[ADR 0010](0010-hydration-gated-user-state-garbage-collection.md) cannot hold it.
It counts the days since an article left the feed file, and a deleted article has
always left it.

## Decision

`deletedArticles` in `data.json` records the articles that any device deleted or
put back. It is made like the record of deleted feeds in
[ADR 0060](0060-share-a-record-of-deleted-feeds.md).

- **Form.** Two maps, `deleted` and `restored`, go from feed id to time to hashes.
  A hash has 8 characters, and articles deleted together share one time. A delete
  of 1,000 articles takes about 8 KB. The record holds no titles or addresses.
- **Merge.** The later time stands for each article, on every device and in either
  order. A device-local copy is written at once, so neither a crash before the
  save nor a synced file that lacks the delete can lose it.
- **The delete wins** over a star, tag or read change made elsewhere. Every load,
  save and refresh takes deleted articles out of the feeds and the queue.
- **Lifetime.** An entry goes when a successful refresh has not seen the article
  listed for 90 days. A refresh that does list it renews an entry older than 30
  days. A failed refresh changes nothing. An entry that nothing renews goes after
  365 days.
- **Undo** writes a `restored` time and puts the stored articles back. The last
  delete is kept in memory only.
- **Recently deleted.** The text of a deleted article stays for 30 days in a
  database (IndexedDB) of the device that deleted it, and the settings can restore
  it from there. It does not sync, and nothing reads it at the start. The record
  above still decides what stays deleted after those 30 days.
- **Imports.** Restoring a backup puts back the articles in it. Other deletes stand.
- **FreshRSS** gets the article marked as read, and never a delete.

## Consequences

### Benefits

- A delete holds after refreshes and restarts, and on all devices.
- The feed files get smaller, because the text of the article goes.

### Trade-offs

- The settings file grows with the number of deleted articles that feeds still
  list, and changes when an old entry is renewed.
- An article can be restored only on the device that deleted it. Sharing the text
  would add every deleted article to Sync for 30 days, and feeds with the full text have large articles.
- A feed that lists an article again after more than 90 days brings it back.
- Two articles of one feed could share a 48-bit hash. With 10,000 deleted articles
  in a feed, the chance for a new article is about 1 in 28 billion.

### Existing users and data

- No migration. The key is absent until an article is deleted.
- A version without this feature ignores the record. It shows the article until it
  is updated, and cannot bring it back on devices that have the feature.

## Considered options

### Option A — A marker that ends after a fixed 30 days

Rejected: many feeds list an article for longer, so it would come back.

### Option B — Keep the article and mark it as hidden

Rejected: its text would still load at every start and still sync.

### Option C — A field on the article state in `user-state.json`

Rejected: that file drops the state of articles that left the feed file, and its
merge lets a later star or read change win.

## Related decisions

- [ADR 0010](0010-hydration-gated-user-state-garbage-collection.md)
- [ADR 0060](0060-share-a-record-of-deleted-feeds.md)
- [ADR 0061](0061-sync-read-and-starred-with-freshrss-on-request.md)
- [ADR 0063](0063-keep-the-playback-queue-in-the-settings-file.md)
