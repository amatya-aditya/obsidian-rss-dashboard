import type { FeedItem } from "../types/types";

/** What an open player holds, and how far it is. */
export interface NowPlaying {
  item: FeedItem;
  /** The last position the player reported, or null before the first one. */
  position: number | null;
  isPlaying: boolean;
  /** Plays or pauses. Absent for a player that takes no commands (Twitch). */
  toggle?: () => void;
  /** Brings the player to the front. */
  show?: () => void;
}

/** What the open players hold, for the queue page (#2318). */
export class NowPlayingPlayers {
  private readonly listeners = new Set<() => void>();
  /** The player that was opened or started last stands last. */
  private readonly players = new Map<object, NowPlaying>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The one that plays; when none does, the one that was used last. */
  current(): NowPlaying | null {
    const latest = [...this.players.values()].reverse();
    return latest.find(({ isPlaying }) => isPlaying) ?? latest[0] ?? null;
  }

  positionOf(player: object): number | null {
    return this.players.get(player)?.position ?? null;
  }

  /** A player opened an item, or drew the one it has again. */
  open(
    player: object,
    item: FeedItem,
    toggle?: () => void,
    show?: () => void,
  ): void {
    const before = this.players.get(player);
    const position = before?.item.guid === item.guid ? before.position : null;
    this.players.delete(player);
    this.players.set(player, {
      item,
      position,
      isPlaying: false,
      toggle,
      show,
    });
    this.notify();
  }

  close(player: object): void {
    if (this.players.delete(player)) this.notify();
  }

  /** The first report after a pause also pauses any other player (#2330). */
  played(player: object, position: number): void {
    const state = this.players.get(player);
    if (!state) return;
    if (!state.isPlaying) {
      this.players.delete(player);
      this.players.set(player, state);
      state.isPlaying = true;
      for (const other of [...this.players.values()]) {
        if (other !== state && other.isPlaying) other.toggle?.();
      }
    }
    state.position = position;
    this.notify();
  }

  paused(player: object): void {
    const state = this.players.get(player);
    if (!state?.isPlaying) return;
    state.isPlaying = false;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
