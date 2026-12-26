/**
 * The element that hosts Twitch's player in the Reader.
 *
 * Twitch allows framing only by the hosts named in `parent`, and `app://obsidian.md`
 * matches none of them. Obsidian desktop used to strip that `frame-ancestors`
 * policy from every response and stopped in 1.16, so an iframe stays blank
 * there (#2151). A `<webview>` is a top-level page, which the policy does not
 * cover. Older desktop versions and Android keep the iframe. Obsidian on iOS
 * runs at `capacitor://localhost`, which the policy does not match either, and
 * has no `<webview>`, so no player is mounted there (#2278).
 */
import { Platform, requireApiVersion } from "obsidian";
import { TWITCH_PLAYER_ALLOW } from "./twitch-embed";

const FRAMING_ENFORCED_VERSION = "1.16.0";

/** Keeps Twitch's cookies and volume apart from Obsidian's own session. */
const TWITCH_WEBVIEW_PARTITION = "persist:rss-dashboard-twitch";

/** Chromium's code for a load that another navigation replaced. */
const ERR_ABORTED = -3;

/** The fields read from the webview's `did-fail-load` event. */
interface WebviewLoadFailure extends Event {
  errorCode?: number;
  isMainFrame?: boolean;
}

function usesWebview(): boolean {
  return Platform.isDesktopApp && requireApiVersion(FRAMING_ENFORCED_VERSION);
}

/** Whether Twitch's player can load inside this Obsidian app. */
export function canEmbedTwitchPlayer(): boolean {
  return !Platform.isIosApp;
}

/**
 * Adds the player for `src` to `container` and returns a function that removes
 * it. `src` must come from the builders in `twitch-embed.ts`.
 * `onLoadErrorChange` gets `true` when the page cannot load and `false` when the
 * player is built again; only a webview reports either.
 */
export function mountTwitchPlayer(
  container: HTMLElement,
  src: string,
  onLoadErrorChange: (failed: boolean) => void,
): () => void {
  if (!usesWebview()) {
    const iframe = container.createEl("iframe", {
      attr: {
        src,
        "aria-label": "Twitch player",
        allow: TWITCH_PLAYER_ALLOW,
        allowfullscreen: "true",
      },
    });
    return () => iframe.remove();
  }

  let current: HTMLElement | null = null;

  const mount = (): void => {
    // `createEl` on the container builds the webview in the container's window;
    // one built in another window ignores clicks. Obsidian's types have no
    // `webview` tag name.
    const webview = container.createEl("webview" as "div", {
      cls: "rss-twitch-webview",
      attr: {
        src,
        "aria-label": "Twitch player",
        partition: TWITCH_WEBVIEW_PARTITION,
        // Without this the player's own links, such as the channel name, do
        // nothing. Obsidian opens them outside the player, and only after a
        // click.
        allowpopups: "true",
        allowfullscreen: "true",
      },
    });
    current = webview;
    // Moving the Reader to another window destroys the page behind the
    // webview, so it is built again there.
    webview.addEventListener("destroyed", () => {
      if (current !== webview || !webview.isConnected) return;
      webview.remove();
      onLoadErrorChange(false);
      mount();
    });
    webview.addEventListener("did-fail-load", (event) => {
      const { errorCode, isMainFrame } = event as WebviewLoadFailure;
      if (current !== webview || !isMainFrame || errorCode === ERR_ABORTED) {
        return;
      }
      onLoadErrorChange(true);
    });
  };
  mount();

  return () => {
    const webview = current;
    current = null;
    webview?.remove();
  };
}
