---
type: fix
issue: https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1949
---

- The podcast player now says when an episode's audio will not play, instead of leaving a player that looks idle: `Could not play this episode's audio.` appears under the transport controls and is announced once to screen readers, and it clears as soon as a source plays or you move to another episode. This covers a publisher stream that fails or has no network, a stored copy that will not open with no publisher left to fall back to, and a play that the browser refuses. [GH Issue #1949](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/1949)
