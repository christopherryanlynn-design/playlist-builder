// Keeps the class on show, so reloading or closing the page doesn't lose it.
// Pure functions: a class goes in as the page holds it, and comes back the same from plain JSON.

const VERSION = 1;

/** `work` is { result, locked, removed, swapped, ... }. The last swap's list of songs and marks aren't kept, and nor is Undo. */
export function pack({ result, locked, removed, swapped, ...rest }) {
  // A song is in the plan and in several lists, so each is written once and pointed to.
  const songs = [];
  const at = new Map();
  const ref = (t) => {
    if (!t) return undefined;
    if (!at.has(t.uri)) at.set(t.uri, songs.push(t) - 1);
    return at.get(t.uri);
  };
  const refs = (list) => list?.map(ref);
  const { added, choosing, score, ...kept } = result;
  return {
    version: VERSION, songs, ...rest,
    locked: [...locked], removed: [...removed], swapped: [...swapped],
    result: {
      ...kept,
      plan: result.plan.map(refs),
      overflow: refs(result.overflow),
      extras: result.extras.map(({ track, name }) => ({ track: ref(track), name })),
      exit: { ...result.exit, pool: refs(result.exit.pool), song: ref(result.exit.song) },
      extra: { ...result.extra, pool: refs(result.extra.pool) },
      setup: result.setup.map((s) => ({ ...s, pool: refs(s.pool), last: ref(s.last), picks: [...s.picks], order: s.order && [...s.order] })),
    },
  };
}

/** The other way. Null for anything that isn't a class this version kept. */
export function unpack(saved) {
  if (saved?.version !== VERSION) return null;
  const { version, songs, result, locked, removed, swapped, ...rest } = saved;
  const song = (i) => {
    if (i === undefined) return undefined;
    if (!songs[i]) throw new Error('a song is missing');
    return songs[i];
  };
  const list = (refs) => refs?.map(song);
  return {
    ...rest,
    locked: new Set(locked), removed: new Set(removed), swapped: new Map(swapped),
    result: {
      ...result,
      added: new Set(), choosing: null,
      plan: result.plan.map(list),
      overflow: list(result.overflow),
      extras: result.extras.map(({ track, name }) => ({ track: song(track), name })),
      exit: { ...result.exit, pool: list(result.exit.pool), song: song(result.exit.song) },
      extra: { ...result.extra, pool: list(result.extra.pool) },
      setup: result.setup.map((s) => ({ ...s, pool: list(s.pool), last: song(s.last), picks: new Map(s.picks), order: s.order && new Map(s.order) })),
    },
  };
}
