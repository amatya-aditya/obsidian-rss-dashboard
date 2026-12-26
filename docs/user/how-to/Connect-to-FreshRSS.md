---
type: how-to
since: 3.0.0
verified: 9bb49ab4
covers:
  - src/services/freshrss-connection-service.ts
  - src/services/freshrss-connection-setup.ts
  - src/services/freshrss-history-pull.ts
  - src/services/freshrss-normal-refresh.ts
  - src/services/freshrss-sync-client.ts
  - src/services/freshrss-article-state-exchange.ts
  - src/services/freshrss-two-way-sync.ts
  - src/settings/freshrss-settings.ts
  - src/settings/freshrss-two-way-settings.ts
---

# Connect to FreshRSS

Connect RSS Dashboard to your [FreshRSS](https://freshrss.org/) server to read its articles in Obsidian. At first the connection is one-way: RSS Dashboard downloads from FreshRSS and changes nothing there. You can also [sync read and starred articles in both directions](#sync-read-and-starred-articles).

_Added in 3.0.0._

## Connect or move

| Your goal                                                   | Use                                         |
| ----------------------------------------------------------- | ------------------------------------------- |
| Keep FreshRSS running and read its new articles in Obsidian | This page                                   |
| Stop using FreshRSS, or copy your favourites and labels     | [Move from FreshRSS](Move-from-FreshRSS.md) |

> [!TIP]
> The connection does not copy your FreshRSS categories. To keep them as folders, import your FreshRSS feed list first, as described in [Move from FreshRSS](Move-from-FreshRSS.md), and then connect. Matching feeds stay in the folders you imported.

## What the connection does

Unless you turn on two-way sync:

- It downloads your subscriptions and their articles.
- Every article arrives as unread and not starred, whatever its state in FreshRSS. Labels are not copied.
- What you do in RSS Dashboard, such as reading, starring, tagging and saving, stays there. FreshRSS does not see it.
- Later changes to stars, labels and read marks in FreshRSS do not reach RSS Dashboard.
- Feeds that are only in RSS Dashboard keep refreshing from their own websites.

To add feeds from RSS Dashboard to FreshRSS, export OPML from RSS Dashboard and import the file in FreshRSS. Folders may not carry over exactly.

## Before you start

You need:

- **RSS Dashboard 3.0 or later** and **Obsidian 1.13.4 or later**.
- **Shard storage v2** with metadata in a vault folder. New vaults start this way. If your vault uses older storage, go to **Settings → RSS Dashboard → Storage** and select **Migrate**. If your vault already uses Shard storage v2, check that **Metadata data.json location** names a folder. See [Storage modes](../concepts/Storage-modes.md).
- **A FreshRSS server with an `https://` address** and a certificate that your device trusts. See [Set up HTTPS](#set-up-https).
- **API access in FreshRSS.** An administrator turns on **Allow API access** under **Authentication**. Then set an **API password** in your FreshRSS **Profile**. It is separate from your login password. FreshRSS explains both steps in [Mobile access](https://freshrss.github.io/FreshRSS/en/users/06_Mobile_access.html).

## Set up HTTPS

Skip this section if your FreshRSS address starts with `https://` and opens in a browser without a certificate warning.

If your server offers only `http://`, choose one of these ways to add HTTPS:

| Your server                                                             | Use                                               | Computers                              | iPhone and iPad               | Android                       |
| ----------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------- | ----------------------------- | ----------------------------- |
| Has a domain name, and the internet can reach its ports 80 and 443      | [A reverse proxy](#use-a-domain-name)             | Yes                                    | Yes                           | Yes                           |
| Is on your home network only                                            | [Tailscale](#use-tailscale-on-a-home-network)     | Yes, with Tailscale installed          | Yes, with Tailscale installed | Yes, with Tailscale installed |
| Is on your home network, and you connect only from computers you manage | [Your own certificate](#use-your-own-certificate) | After you install the root certificate | Not tested                    | No                            |

### Use a domain name

Put a reverse proxy in front of FreshRSS. RSS Dashboard does not need a particular one. One option is [Caddy](https://caddyserver.com/docs/automatic-https), which gets and renews certificates for you. Replace the name in this `Caddyfile`, and replace `8080` with your FreshRSS port:

```text
rss.example.com {
    reverse_proxy localhost:8080
}
```

Your API address is then `https://rss.example.com/api/greader.php`.

FreshRSS has its own instructions for [Caddy](https://freshrss.github.io/FreshRSS/en/admins/Caddy.html), and for [Traefik, nginx and Apache](https://github.com/FreshRSS/FreshRSS/tree/edge/Docker#run-in-production).

### Use Tailscale on a home network

[Tailscale](https://tailscale.com/) connects your own devices in a private network and can give your server a publicly trusted certificate. You do not open any ports to the internet.

1. Install Tailscale on the server and on each device that runs Obsidian, and sign in with the same account.
2. In the Tailscale admin console, open **DNS** and turn on **MagicDNS** and **HTTPS Certificates**. The names of your devices then appear in a public list of certificates. See [Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https).
3. On the server, run this command. Replace `8080` with your FreshRSS port:

   ```text
   tailscale serve --bg 8080
   ```

4. The command prints an address such as `https://my-server.my-tailnet.ts.net`. Add `/api/greader.php` to it to get your API address.

### Use your own certificate

Caddy can issue its own certificate when you add `tls internal` to the site in the `Caddyfile`. You must then install Caddy's root certificate on every computer that connects.

> [!IMPORTANT]
> A certificate you add yourself does not work on Android, because Obsidian ignores it there. To connect from Android, use one of the other two ways. On an iPhone or iPad, a root certificate that you install must also be [trusted in Settings](https://support.apple.com/en-us/102390). RSS Dashboard has not been tested with one there.

### Check the address

On each device, open your FreshRSS address with `/api/` at the end in a browser, for example `https://rss.example.com/api/`. The page must open without a certificate warning. Select **Check full server configuration**. If it does not show **PASS**, follow [the FreshRSS instructions](https://freshrss.github.io/FreshRSS/en/users/06_Mobile_access.html) first.

## Connect

1. Go to **Settings → RSS Dashboard → FreshRSS**.
2. In **FreshRSS endpoint**, enter your API address, for example `https://example.com/api/greader.php`. It must start with `https://` and must not contain a username or password.
3. Next to **SecretStorage reference**, select **Link...** and [create the secret](#create-the-secret).
4. Select **Test connection**. This also saves the address and the secret you selected.
5. Wait for **Connected. Use dashboard refresh to pull articles.**
6. Open the dashboard and refresh all feeds. The test itself downloads no articles.

### Create the secret

Your username and API password go together in one Obsidian secret.

1. Next to **SecretStorage reference**, select **Copy template**. This copies an empty form for your username and API password.
2. Select **Link...**. If Obsidian already has secrets, then select **Add secret...**.
3. In **ID**, enter a name such as `freshrss`. Use only lowercase letters, numbers and dashes.
4. Paste the template into **Secret**, and select the eye icon to see what you type.
5. Type your username and API password between the empty quotes. The result looks like this:

   ```json
   { "username": "your-freshrss-username", "apiPassword": "your-api-password" }
   ```

6. Select **Save**. If a list of secrets is open, select your new secret and then **Save**.

Fill in the template in the **Secret** field, not in a note. Otherwise your password stays in that note.

If the test says that the secret must be a JSON object, or that FreshRSS rejected the credentials, check these points:

- Keep the braces, the comma and the straight quotes `"`. If you type them on a phone, they may change to curly quotes, which do not work. **Copy template** gives you the right ones.
- Change only the two values. The names `username` and `apiPassword` must stay exactly as they are, with a capital P.
- Use the API password from your FreshRSS **Profile**, not the password you log in with.
- If the API password contains `"` or `\`, put a `\` in front of that character. An API password with only letters and numbers is easier.

To correct a secret later, go to **Settings → Keychain** in Obsidian.

Your API password stays in Obsidian's secret storage. RSS Dashboard's own files hold the server address, your username and the name of the secret, and they can sync with your vault. After you switch accounts, the earlier account's address and username stay in a file named `freshrss-state.quarantine-` followed by a number.

<!-- screenshot: freshrss-connected | The FreshRSS settings page with an endpoint, a selected secret and the Connected message | desktop, dark theme -->

> **Screenshot placeholder:** The FreshRSS settings page with an endpoint, a selected secret and the Connected message.

## How articles arrive

RSS Dashboard pulls from FreshRSS in these cases:

- You refresh all feeds. It pulls from FreshRSS first, then refreshes your other feeds.
- You refresh a linked feed, for example with **Update feed**, or a group of feeds that includes one. The pull covers all your subscriptions, not only that feed.
- The **Auto-refresh interval** in **Settings → RSS Dashboard → General** passes. It is off by default.

On each pull:

- A subscription is linked to a feed you already have if the addresses match. The feed keeps its folder and name. From then on it gets articles only from FreshRSS, and **Exclude from refresh** is on in its settings.
- Any other subscription becomes a new feed in your **Default RSS folder**, which is `RSS` unless you changed it in **Settings → RSS Dashboard → Storage**.
- Each feed receives up to 250 articles, newest first. If FreshRSS has more, a notice tells you to refresh again.
- Your retention limits apply. With the default limits of 50 articles for each feed and 30 days, older articles are removed again unless they are protected. See [How retention works](../concepts/How-retention-works.md).

If you unsubscribe in FreshRSS, the feed and its articles stay in RSS Dashboard, but no new articles arrive.

If you delete a FreshRSS feed only in RSS Dashboard, it comes back at the next refresh. To remove it for good, unsubscribe from it in FreshRSS too.

If the server cannot be reached, you can still read the articles you have, and your other feeds keep refreshing.

**FreshRSS pull status**, on the same settings page, shows the last attempt and the last successful pull.

## Sync read and starred articles

With two-way sync, an article that you read or star in RSS Dashboard is also read or starred in FreshRSS, and the other way round. Marking an article unread or removing a star works too. Tags, labels, saved articles and your list of subscriptions are not included.

1. Connect to FreshRSS and refresh the dashboard at least once.
2. Go to **Settings → RSS Dashboard → FreshRSS** and turn on **Sync read and starred articles in both directions**.
3. RSS Dashboard compares both sides and shows how many articles will change on each. An article that is read or starred on one side becomes so on both. Select **Turn on**, or **Cancel** to change nothing.
4. Refresh the dashboard.

From then on, changes are exchanged at each refresh, not at the moment you make them:

- If you changed an article in RSS Dashboard and it was also changed in FreshRSS before the next refresh, your change in RSS Dashboard wins.
- If the server cannot be reached, your changes wait on this device until a later refresh sends them.
- If you changed the same article on two devices, the later change wins once both devices have synced.
- If FreshRSS no longer has an article that you changed, the change stays in RSS Dashboard only, and a notice says so.
- Articles that a [keyword rule](Filter-articles-by-keyword.md#mark-hidden-articles-as-read) marks as read are not marked as read in FreshRSS.
- New articles arrive with the read mark and star they have in FreshRSS.

If your vault syncs between devices, the setting syncs too. Each device sends only the changes you made on it, so refresh a device before you put it away for a long time.

To stop, turn the setting off. Both sides keep their read marks and stars. Changes that this device has not sent yet are not sent later.

Importing a backup or a settings file never turns the setting on. After you import a backup in a new vault, turn it on again yourself.

## Use more than one device

Secrets belong to one device and may not sync with your vault. If a device reports that the secret is unavailable, select or create the secret there and test the connection again. Before you set up a new device, see [Sync across devices](Sync-across-devices.md).

## Solve connection problems

These messages appear on the FreshRSS settings page.

| Message starts with                                                             | What to do                                                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Upgrade to Shard v2 with vault-location metadata before connecting.             | Migrate your storage or set a metadata folder, then test again.              |
| This vault's storage is read-only.                                              | Migrate to Shard storage v2 in the Storage settings.                         |
| This vault is read-only while shard storage v2 files arrive.                    | Wait until your vault has synced.                                            |
| Select a SecretStorage reference, then test the connection.                     | Select your secret and test.                                                 |
| The selected secret is unavailable.                                             | Create or select the secret on this device.                                  |
| The selected secret could not be read.                                          | Select the secret again and test.                                            |
| The selected secret must be a JSON object with username and apiPassword fields. | Check the quotes, the comma and the field names in the secret.               |
| Enter a valid FreshRSS API endpoint, then test again.                           | Use an `https://` address that ends in `/api/greader.php`.                   |
| FreshRSS rejected the credentials.                                              | Check the username and API password, and that API access is on in FreshRSS.  |
| FreshRSS could not be reached.                                                  | Check the address, the server and the certificate.                           |
| Wait for the current refresh to finish, then test the connection.               | Wait, then test again.                                                       |
| FreshRSS accepted the connection, but the vault could not save it.              | Check that your vault can be written to and has free space, then test again. |

After a refresh, a notice can report one of these results:

- **FreshRSS pull was partial**: the notice names what was skipped. If a subscription or article matched several local ones, remove the duplicates and refresh again.
- **The FreshRSS account changed**: test the connection again before you refresh. After you connect another account, two-way sync is off until you turn it on again.
- **Read and starred articles were not synced**: the server did not answer all requests, or it lists more than 100,000 unread or starred articles. Nothing is lost. Refresh again to retry.

## Related pages

- [Move from FreshRSS](Move-from-FreshRSS.md)
- [How refresh works](../concepts/How-refresh-works.md)
- [Storage modes](../concepts/Storage-modes.md)
- [Sync across devices](Sync-across-devices.md)
