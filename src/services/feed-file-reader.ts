import { Platform } from "obsidian";

/** A local file answers in well under a second, also on a slow tablet. */
const ADDRESS_READ_TIMEOUT_MS = 5000;

interface FileAdapter {
  read: (path: string) => Promise<string>;
  getResourcePath: (path: string) => string;
}

/**
 * Reads the feed files for one load.
 *
 * On phones and tablets, `adapter.read` hands the files over one at a time and
 * slowly: 12.9 s for 203 files on a Galaxy Tab S6 Lite, against 0.7 s through
 * the address that Obsidian also uses for a note's images (#2093). So the
 * mobile app reads by address first. Any problem with that falls back to
 * `adapter.read`, which alone decides whether a file is damaged.
 */
export class FeedFileReader {
  private canReadByAddress = Platform.isMobileApp;

  constructor(private readonly adapter: FileAdapter) {}

  /**
   * Returns the file's text and what `parse` makes of it. Take the file's stamp
   * first: the adapter does that after the writes waiting before it, so a read
   * by address cannot get ahead of them.
   */
  public async read<T>(
    path: string,
    parse: (text: string) => T,
  ): Promise<{ raw: string; parsed: T }> {
    const text = await this.readByAddress(path);
    if (text !== null) {
      try {
        return { raw: text, parsed: parse(text) };
      } catch {
        // Perhaps read in the middle of a write. The adapter waits for that.
      }
    }
    const raw = await this.adapter.read(path);
    return { raw, parsed: parse(raw) };
  }

  private async readByAddress(path: string): Promise<string | null> {
    if (!this.canReadByAddress) return null;
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      ADDRESS_READ_TIMEOUT_MS,
    );
    try {
      // A file on this device, not the network, so `requestUrl` cannot read it.
      const response = await window.fetch(this.adapter.getResourcePath(path), {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      return await response.text();
    } catch {
      // Not possible on this device, so the other files need not try.
      this.canReadByAddress = false;
      return null;
    } finally {
      window.clearTimeout(timeout);
    }
  }
}
