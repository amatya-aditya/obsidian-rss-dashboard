# Fixture pages and the fixture server

Part of the [Fixture Vault](../fixture-vault.md) guide. Some seeded scenarios
need a page, image, feed, or audio file served from this repository instead of
`example.com`. Each scenario's expected result is in
[seeded-scenarios.md](./seeded-scenarios.md); this page covers the server.

Serve the files in a second terminal before opening such an article:

```sh
npm run fixture:serve
```

The server is dependency-free. It serves the `.html` pages and the `.gif` and
`.png` images directly inside `test_files/fixture-pages/`, plus one synthesized
feed at `/user-agent-feed.xml`, on `127.0.0.1:8787`, the address the seeded
links, counter images, and seeded feed all use. Every request it answers prints
the identity headers that request carried, so you can confirm what the fetch
actually sent. It also appends every line it prints to `fixture-server.log` at
the repository root (gitignored), announced at startup, so a finished session
keeps its requests; `--log <path>` writes elsewhere and `--no-log` keeps the
terminal only. Read that file when a check needs the requests themselves.

If the port is taken, free it, or change `FIXTURE_SERVER_PORT` in
`scripts/generate-fixture-vault.mjs`, regenerate the template, and reset the
vault. With the server stopped an article still opens; its preview stays blank
because the fetch fails, as for any unreachable page, and the seeded User-Agent
feed shows a fetch error.

## Pages and what they back

| File                                                                 | Backs                                                                   |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `empty-description.html`                                             | The fetched-description fallback (#959, #975).                          |
| `counter.gif`, `rss-pixel.png`                                       | The #1169 and #1182 tracking-pixel scenarios; they must genuinely load. |
| `double-encoded-description.html`                                    | The #1505 scenario.                                                     |
| `credit-caption-page.html`, `credit-caption-hero.png`                | The #1305 scenario.                                                     |
| `og-image-hero.html`, `og-image-no-feed-image.html`, `og-image*.png` | The #812 and #1354 page-image scenarios.                                |
| `feed-advertising-page.html`                                         | No article links it: type its address into **Add feed** (#1201).        |

All of them are described with their expected result in the scenario table.

## Podcast audio

The seeded podcast **The Changelog (fixture)** points every episode at
`http://127.0.0.1:8787/podcast-audio.wav`. The server synthesizes ten minutes of a
soft tone rather than committing an audio file, answers `Range` requests so a
media element can seek, and trickles it at about 128 KiB/s. A whole download
takes around a minute, so the transfer lands mid-episode (#1929).

The seeded episode durations match the tone, so the scrubber and saved progress
refer to the audio you hear. Episode 5 carries chapter timestamps in its notes.
With the server stopped the episodes cannot play: the player logs the failed
source and, with nothing to fall back to, says `Could not play this episode's
audio.` under the transport controls and announces it once (#1949). A source that
is merely slow, or a switch that works, says nothing
([ADR 0049](../../adr/0049-keep-podcast-playback-position-across-a-source-switch.md)).

### Large podcast download fixtures

The server generates large audio on demand, so no large WAV is stored. Start
`npm run fixture:serve`, then temporarily set the selected episode's `audioUrl`
in the disposable vault's `rss-dashboard-data/feeds/fx-podcast.json` to:

- `http://127.0.0.1:8787/podcast-audio.wav?sizeMiB=110` for a 110 MiB WAV with a
  declared content length.
- Add `&unknownLength=1` to omit `Content-Length` and exercise byte-based
  progress.

Restart or refresh the disposable vault after editing the seed, and restore the
original `audioUrl` when finished. The response is synthesized in 256 KiB chunks
with a valid WAV header; range requests are supported for playback.

## Checking the outbound User-Agent

The seeded **User-Agent echo (fixture)** feed points at the server's feed
address. Refresh it with the server running and read the terminal or
`fixture-server.log`:

```text
GET /user-agent-feed.xml -> 200 (fixture feed)
  user-agent: Mozilla/5.0 (...) AppleWebKit/537.36 (KHTML, like Gecko) obsidian/<version> Chrome/<n> Electron/<n> Safari/537.36
  sec-ch-ua: (not sent)
  sec-ch-ua-mobile: (not sent)
  sec-ch-ua-platform: (not sent)
```

Do not read the `obsidian/<version>` in that string as the app that is running:
the user agent can lag the archive that loaded (a profile primed to a newer
build still sent the installer's version). Read the running version with
`version` ([cdp-drive.md](./cdp-drive.md#command-cheat-sheet)) or `fixture:doctor`.

A header the request omitted reads `(not sent)` rather than sitting blank, because
telling those apart is the point: most tooling shows an absent header and an
empty one the same way. A user agent that claims `Chrome/…` while all three
`sec-ch-ua` headers read `(not sent)` is the mismatch anti-bot filters answer
with 403 (#1109, #1162).
