/** Feeds that are added together, into a folder with the name of the pack. */
export interface StarterPack {
  name: string;
  /** Titles from `discover-feeds.json`, spelled the same. */
  feeds: string[];
}

export const STARTER_PACKS: StarterPack[] = [
  {
    name: "Science starter",
    feeds: [
      "Quanta Magazine",
      "Nautilus",
      "Scientific American",
      "NASA Breaking News",
      "Veritasium (YouTube)",
    ],
  },
  {
    name: "Tech daily",
    feeds: [
      "Ars Technica",
      "The Verge",
      "Hacker News (Y Combinator)",
      "WIRED",
      "MIT Technology Review",
    ],
  },
  {
    name: "World news",
    feeds: [
      "BBC News - World",
      "The Guardian - World News",
      "Al Jazeera English - News",
      "NPR News",
      "Foreign Affairs",
    ],
  },
  {
    name: "Big ideas",
    feeds: [
      "Aeon - A World of Ideas",
      "The Marginalian",
      "Noema Magazine",
      "Philosophy Now",
      "Wait But Why",
    ],
  },
  {
    name: "Podcast favorites",
    feeds: [
      "Radiolab",
      "99% Invisible",
      "Freakonomics Radio",
      "Hidden Brain",
      "Planet Money",
    ],
  },
  {
    name: "Just for fun",
    feeds: [
      "xkcd",
      "SMBC",
      "Atlas Obscura",
      "Futility Closet",
      "McSweeney's Internet Tendency",
    ],
  },
];
