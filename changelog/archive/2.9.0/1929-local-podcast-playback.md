---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1929
---

- A podcast download that finishes while the episode plays now hands playback over to the stored audio without losing the place: the listener keeps playing from the same second, the paused stay paused, and the time label, scrubber and chapter line never flash back to the start while the local copy opens. A stored copy that disappears — deleted, renamed or moved out of the podcast folder, or dropped by a sync — sends playback back to the publisher from the position it had reached instead of stopping, and a stored copy that will not open does the same rather than leaving a silent player. A download that fails or is canceled leaves the stream alone, and the switch itself announces nothing and writes no playback-progress record. The fixture vault's podcast now streams real audio from the fixture server, so the switch can be checked mid-episode. [GH Issue #1929](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1929)
