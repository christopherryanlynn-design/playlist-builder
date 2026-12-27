// Times a playlist played with Spotify's Mix on. Mix cuts a different amount from every song, and
// Spotify doesn't give apps the shortened times, so she types the ones Spotify shows her.
// Pure functions: a track is { uri, durationMs }.

/** A time typed as 2:58 or 258, in ms. 0 when it isn't one. */
export function parsePlayed(text) {
  const [, m, s] = /^(\d{1,2}):?([0-5]\d)$/.exec(text.trim()) ?? [];
  return m === undefined ? 0 : (Number(m) * 60 + Number(s)) * 1000;
}

const ENOUGH = 3; // typed times before the rest are estimated from them

/** What a typed time depends on: a song's cut is set by its transitions, so by the songs either side. */
export const neighbours = (tracks, i) => [tracks[i - 1]?.uri ?? '', tracks[i + 1]?.uri ?? ''];

/**
 * times: { uri: { ms, by: neighbours when it was typed } }. Once a few are typed, the rest are
 * estimated to lose as much as the middle one of those does; until then they count at full length.
 * `endUri` is the last song of class; without it, class ends on the song change nearest `classMs`.
 * Returns { rows: [{ startMs, playedMs, timed, moved, long }], end, totalMs, offMs, cutMs, guessed, untimed, moved, long },
 * where `end` is an index and the counts cover only the songs in class.
 */
export function timeMix(tracks, times, classMs, endUri) {
  const cuts = tracks.filter((t) => times[t.uri]).map((t) => Math.max(0, t.durationMs - times[t.uri].ms)).sort((a, b) => a - b);
  const guessed = cuts.length >= ENOUGH;
  const cutMs = guessed ? cuts[Math.floor(cuts.length / 2)] : 0;
  let at = 0;
  const rows = tracks.map((track, i) => {
    const typed = times[track.uri];
    const playedMs = typed?.ms ?? (track.durationMs > 2 * cutMs ? track.durationMs - cutMs : track.durationMs);
    const startMs = at;
    at += playedMs;
    return {
      startMs,
      playedMs,
      timed: Boolean(typed),
      moved: Boolean(typed) && neighbours(tracks, i).some((uri, n) => uri !== typed.by[n]),
      long: playedMs > track.durationMs + 1000, // Spotify rounds to the second
    };
  });
  const endAt = (i) => rows[i].startMs + rows[i].playedMs;
  let end = tracks.findIndex((t) => t.uri === endUri);
  if (end < 0) end = rows.reduce((best, _, i) => (best < 0 || Math.abs(endAt(i) - classMs) < Math.abs(endAt(best) - classMs) ? i : best), -1);
  const inClass = rows.slice(0, end + 1);
  const totalMs = end < 0 ? 0 : endAt(end);
  return {
    rows,
    end,
    totalMs,
    offMs: totalMs - classMs,
    cutMs,
    guessed,
    untimed: inClass.filter((r) => !r.timed).length,
    moved: inClass.filter((r) => r.moved).length,
    long: inClass.filter((r) => r.long).length,
  };
}

export const FIRST_CUT_MS = 5000; // a starting guess, until a mixed playlist has been timed
/** How much Mix usually takes off a song, going by the playlists timed so far: the middle one's `cutMs`. 0 when none has been. */
export function usualCut(saved) {
  const cuts = Object.values(saved).map((p) => p.cutMs).filter((ms) => ms > 0).sort((a, b) => a - b);
  return cuts[Math.floor(cuts.length / 2)] ?? 0;
}

/**
 * Single swaps that bring a mixed class nearer its length, best first: [{ index, track, offMs }].
 * `poolAt(i)` is the songs that could stand in for song i. A new song is taken to lose as much to Mix as the one it replaces,
 * since nothing says how it will mix until it's there. Each song is offered once, and each spot once.
 */
export function swapsToFit(tracks, { rows, end, totalMs, offMs }, poolAt, most = 5) {
  const here = new Set(tracks.map((t) => t.uri));
  const options = [];
  for (let index = 0; index <= end; index++) {
    const { playedMs } = rows[index];
    const cutMs = Math.max(0, tracks[index].durationMs - playedMs);
    for (const track of poolAt(index)) {
      if (here.has(track.uri) || track.durationMs <= 3 * cutMs) continue;
      const off = offMs - playedMs + track.durationMs - cutMs;
      if (Math.abs(off) < Math.abs(offMs)) options.push({ index, track, offMs: off, totalMs: totalMs + off - offMs });
    }
  }
  options.sort((a, b) => Math.abs(a.offMs) - Math.abs(b.offMs));
  const spots = new Set();
  const songs = new Set();
  return options.filter(({ index, track }) => {
    if (spots.size === most || spots.has(index) || songs.has(track.uri)) return false;
    spots.add(index);
    songs.add(track.uri);
    return true;
  });
}
