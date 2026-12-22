# ADR 0051: MIME-Aware Podcast Download Paths

## Status

accepted

## Date

2026-12-12

## Context and problem

Issue [#1971](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1971) found that a playable podcast enclosure can use an endpoint URL whose suffix does not describe its audio, such as an `audio/mpeg` enclosure at `episode.php`. The download path used `.php`; the Downloaded podcasts list and retention rule then ignored the file because `.php` is not a recognized audio extension.

ADR 0048 chose a folder-derived inventory with a shared audio-extension list and no file-type probing. ADR 0049 tied playback to the path the plugin derives and recorded that the file layout would not change. The fix needs to use the media type for new files while preserving existing files and keeping unrelated endpoint-suffix files out of the manager.

## Decision

For a new download, keep the URL suffix when it is in the shared list of recognized podcast audio extensions. When it is not, derive the extension from the enclosure MIME type using the supported audio mappings; if neither source supplies a supported type, use `.audio`. Do not inspect or sniff vault file contents.

Keep the previous path derivation available as the legacy path. Playback checks the new path first, then checks the exact legacy path. It does not move or rename an existing file.

The Downloaded podcasts list continues to enumerate only files inside the configured podcast folder. Alongside recognized audio extensions, it includes a non-audio-suffix file only when that exact path either matches a known episode's legacy path or has a device-local successful-download timestamp. A timestamp cannot create a row for a file that is absent. An unmatched non-audio-suffix file without a timestamp remains outside the list.

_Amended for [#2139](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/2139):_ a folder in that path may differ from the vault's folder in upper or lower case, except on desktop Linux, where those are two folders. The file name must still match exactly.

Retention continues to require an existing listed file, a successful-download timestamp, expiry at the configured age, no Keep mark, and no pending deletion. A known legacy path without a timestamp remains visible and manually manageable but cannot be aged automatically.

This decision supersedes ADR 0048's extension-only filter and ADR 0049's unchanged-derived-path rule only for non-audio endpoint suffixes. Their remaining decisions stay in force.

## Consequences

- New downloads from endpoints such as `episode.php` use an audio extension derived from their enclosure MIME type and appear in the manager and retention inventory.
- Existing downloads remain in place. Playback can still find a known episode at its previous path, and the manager can show a known legacy path even without a download-time record.
- A recorded legacy path can be listed after its episode is no longer known. The device-local record is a narrow inclusion signal for this compatibility case; it does not replace the folder as inventory source.
- Arbitrary files with a non-audio suffix remain excluded unless their exact path has the approved legacy evidence described above. A non-audio-suffix file without that evidence is left untouched and is not retention-eligible.
- Retention still ages files from the successful local download time and honors Keep and pending-deletion state.

## Related

- [GitHub Issue #1971 — Show podcast downloads served from non-audio endpoints in Media Settings](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1971)
- [ADR 0048](0048-derive-downloaded-podcasts-from-the-folder.md) — folder-derived inventory
- [ADR 0049](0049-keep-podcast-playback-position-across-a-source-switch.md) — playback source switching
- [ADR 0050](0050-age-podcast-downloads-from-device-local-facts.md) — download time and retention
- [ADR index](README.md)
