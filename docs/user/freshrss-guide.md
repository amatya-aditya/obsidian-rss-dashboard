# FreshRSS Guide

Connect RSS Dashboard to your [FreshRSS](https://freshrss.org/) server to read your server subscriptions in Obsidian.

## What the connection does

The connection is **one-way**: RSS Dashboard downloads subscriptions and articles from FreshRSS and changes nothing there.

- Marking articles read or unread, starring, tagging and saving stay in RSS Dashboard. FreshRSS does not see these changes.
- Changes you make to those states in FreshRSS are not copied into RSS Dashboard.
- Feeds you added directly to RSS Dashboard, and that are not in FreshRSS, keep refreshing from their own websites.

Two-way sync is not available.

To add your existing feeds to FreshRSS, export OPML from RSS Dashboard and import the file in FreshRSS. Folder layout may not carry over exactly.

## Before you start

You need:

- **RSS Dashboard 3.0 or later.**
- **Obsidian 1.13.4 or later.**
- **Shard storage v2** with metadata stored in a vault folder. New vaults start this way. In an existing vault on older storage, migrate first in **Settings → RSS Dashboard**, under the storage settings. See the [Storage & Vault Shards Guide](./storage-vault-shards-guide.md).
- **A FreshRSS server reachable over HTTPS**, with a certificate your device trusts. See [Setting up HTTPS](#setting-up-https).
- **API access in FreshRSS.** Enable API access in the server's authentication settings, then set an **API password** in your FreshRSS profile. The API password is separate from your login password.

## Setting up HTTPS

Skip this if your FreshRSS address already starts with `https://` and opens in a browser without a certificate warning.

RSS Dashboard does not require any particular server software. If your FreshRSS server only offers `http://`, put a reverse proxy in front of it. One option is [Caddy](https://caddyserver.com/docs/automatic-https), which gets and renews certificates for you.

If you have a domain name pointing at your server, and ports 80 and 443 are reachable from the internet, this `Caddyfile` is enough (replace the name, and `8080` with your FreshRSS port):

```
rss.example.com {
    reverse_proxy localhost:8080
}
```

Your endpoint is then `https://rss.example.com/api/greader.php`.

**Private certificates:** for a home network without a public domain, Caddy can issue its own certificate with `tls internal`. You then have to install Caddy's root certificate on every computer that connects. **This does not work on Android**, where Obsidian ignores certificates you add yourself. To use Android, you need a publicly trusted certificate.

## Connect

### 1. Create the secret

Your credentials are kept in Obsidian's secret storage, not in the plugin's data files. Create a secret whose value is a JSON object like this:

```json
{ "username": "your-freshrss-username", "apiPassword": "your-api-password" }
```

You can create it from the **SecretStorage reference** picker in the next step.

### 2. Enter the connection

Open **Settings → RSS Dashboard → FreshRSS**, then:

1. In **FreshRSS endpoint**, enter your API address, for example `https://example.com/api/greader.php`. It must start with `https://` and must not contain a username or password.
2. In **SecretStorage reference**, select the secret.
3. Select **Test connection**. This saves both values. Wait for **Connected**.

Testing the connection does not download anything. Refresh the dashboard to pull your articles.

## Refreshing

A dashboard refresh pulls from FreshRSS first, then refreshes your direct feeds. **Update feed** on a FreshRSS feed also pulls from FreshRSS. Scheduled refreshes include FreshRSS once you have connected.

On each pull:

- A subscription whose address matches one of your feeds is linked to that feed. It keeps its folder.
- Other subscriptions are added to your default RSS folder.
- Each feed imports up to 250 articles. If a feed has more, you see a notice; refresh again to continue.
- Your article retention settings apply to imported articles.

Unsubscribing in FreshRSS does not remove the feed from RSS Dashboard. Its articles stay, but no new ones arrive.

**FreshRSS pull status**, on the same settings page, shows the last attempt and the last successful pull.

If the server cannot be reached, the articles you already have remain readable and direct feeds keep refreshing.

## Using more than one device

Secrets belong to the device and may not sync with your vault. If a device reports that the secret is unavailable, create or select a secret there and test the connection again. See the [Syncing Guide](./syncing.md) before setting up a new device.

## Troubleshooting

| Message                                                                         | What to do                                                               |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Upgrade to Shard v2 with vault-location metadata before connecting.             | Migrate your storage, then test again.                                   |
| This vault's storage is read-only.                                              | Migrate to Shard storage v2 in the storage settings.                     |
| Select a SecretStorage reference, then test the connection.                     | Select your secret and test.                                             |
| The selected secret is unavailable.                                             | Create or select a secret on this device.                                |
| The selected secret must be a JSON object with username and apiPassword fields. | Check the secret's spelling, quotes and field names.                     |
| Enter a valid FreshRSS API endpoint.                                            | Use an `https://` address ending in `/api/greader.php`.                  |
| FreshRSS rejected the credentials.                                              | Check the username and the API password, and that API access is enabled. |
| FreshRSS could not be reached.                                                  | Check the address, the server and the certificate.                       |
| The FreshRSS account changed.                                                   | Test the connection again before refreshing.                             |
| Wait for the current refresh to finish.                                         | Wait, then test again.                                                   |

A **partial pull** notice names what was skipped. If it mentions several matching feeds or articles, remove the local duplicates and refresh again.

## Related

To copy starred articles from FreshRSS without connecting, see [Import Starred Articles](./starred-import-guide.md).
