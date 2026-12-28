// Every song, artist and playlist name read from Spotify, so they can be left out of what's logged.
// Claude reads the logs and the feedback, and Spotify's terms keep its content out of AI models and lasting stores.

const names = new Map(); // name -> what it's called instead
const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** Remembers names read from Spotify. `kind` is song, artist or playlist. */
export function fromSpotify(kind, ...read) {
  for (const name of read) {
    const text = tidy(name ?? '');
    if (text && !names.has(text)) names.set(text, `[${kind}]`);
  }
}

/** The same words with every one of those names left out. A word that happens to match a short name goes too: better that than a name kept. */
export function withoutNames(text) {
  const said = tidy(text);
  const found = [...names.keys()].filter((name) => said.includes(name)).sort((a, b) => b.length - a.length);
  if (!found.length) return said;
  const any = found.map((name) => name.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')).join('|');
  return said.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'gu'), (name) => names.get(name));
}
