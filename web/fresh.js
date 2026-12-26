// Finds songs for a class made only of new ones: nothing from the playlists she says not to repeat.
// It looks up song ideas for a style, then other songs by the artists in her own classes.
// `search(text)` returns songs as { uri, name, artists: [name], durationMs }, main artist first.
import { shuffle } from './fit.js';

const AT_ONCE = 4; // searches at a time
const PER_ARTIST = 4; // so one artist can't fill a section
const MOST_ARTISTS = 40; // looked up per section
const SHORT_MS = 5 * 60_000; // a section this short is usually one song, which has to be the right length

const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** A song's title without what only marks a version: "Song (feat. X) - 2011 Remaster" is "song". */
export const titleOf = (name) => plain(name.replace(/\s-\s.*$/, '').replace(/\([^)]*\)|\[[^\]]*\]/g, '')) || plain(name) || name;
const artistsOf = (track) => track.artists.map((a) => plain(a) || a);

/** Songs already spoken for. The same song can be on Spotify many times, so it goes by title and artist, not address. */
export class Used {
  constructor(tracks = []) {
    this.titles = new Map();
    for (const t of tracks) this.add(t);
  }
  add(track) {
    const title = titleOf(track.name);
    this.titles.set(title, new Set([...(this.titles.get(title) ?? []), ...artistsOf(track)]));
  }
  has(track) {
    const by = this.titles.get(titleOf(track.name));
    return Boolean(by) && artistsOf(track).some((a) => by.has(a));
  }
}

/**
 * The main artist of each song, by the section it was played in: { all: [artist], bySection: Map(section id -> [artist]) }.
 * `classes` is [{ tracks, starts }], where starts is [[song index, section id]], or empty for a playlist that isn't marked.
 */
export function artistsFrom(classes) {
  const all = new Set();
  const bySection = new Map();
  for (const { tracks, starts = [] } of classes) {
    const marks = new Map(starts);
    let section;
    tracks.forEach((track, i) => {
      section = marks.get(i) ?? section;
      const [artist] = track.artists;
      if (!artist) return;
      all.add(artist);
      if (section === undefined) return;
      if (!bySection.has(section)) bySection.set(section, new Set());
      bySection.get(section).add(artist);
    });
  }
  return { all: [...all], bySection: new Map([...bySection].map(([id, artists]) => [id, [...artists]])) };
}

/**
 * New songs for each section: [{ pool, byArtists, picks }], where byArtists says some came from her artists, not the ideas,
 * and picks says which idea led to a song: uri -> { at, idea }, its place in `ideas`, and the idea itself if this is that very song.
 * A section is { min, max, songs, ideas: [{ song, artist }], artists: [name], like, vibe }: the shortest and longest it can be
 * in ms, the most songs it can have (0 if not set), where to look, best first,
 * what its songs should be like, if it has its own, and whether it has a vibe, which only the ideas are chosen for.
 */
export async function findNew(sections, used, search, { rng = Math.random, onSection = () => {} } = {}) {
  const taken = new Used();
  taken.titles = new Map(used.titles);
  const out = [];
  for (const [i, { min, max, songs, ideas, artists, like, vibe }] of sections.entries()) {
    onSection(i);
    const pool = [];
    const picks = new Map();
    let byArtists = false;
    const oneSong = songs === 1 || (!songs && max <= SHORT_MS);
    const fits = (t) => !oneSong || (t.durationMs >= min && t.durationMs <= max);
    const want = Math.max(8, (vibe ? 2 : 3) * (songs || Math.ceil(max / 210_000)));
    const enough = () => pool.length >= want && pool.filter(fits).length >= 3;
    const keep = (found, most, onkeep = () => {}) => {
      let kept = 0;
      for (const t of found) {
        if (kept === most || taken.has(t)) continue;
        taken.add(t);
        pool.push(t);
        onkeep(t);
        kept++;
      }
      return kept;
    };
    const lookUp = async (list, query, take, done) => {
      for (let at = 0; at < list.length && !done(); at += AT_ONCE) {
        const batch = list.slice(at, at + AT_ONCE);
        const found = await Promise.all(batch.map((x) => search(query(x))));
        batch.forEach((x, j) => take(x, found[j]));
      }
    };
    const more = [];
    const by = (artist, tracks) => tracks.filter((t) => artistsOf(t).includes(plain(artist) || artist));
    await lookUp(ideas, (x) => `${x.song} ${x.artist}`, (x, found) => {
      const theirs = by(x.artist, found);
      // An idea that's been played before, or isn't on Spotify, still points at an artist who suits.
      const at = ideas.indexOf(x);
      if (!keep(theirs.filter((t) => titleOf(t.name) === titleOf(x.song)), 1, (t) => picks.set(t.uri, { at, idea: x }))) keep(theirs, 1, (t) => picks.set(t.uri, { at }));
      more.push({ at, theirs });
    }, () => false);
    // More by the suggested artists comes before her own, to stay in the style.
    for (const { at, theirs } of more) if (!enough()) keep([...theirs.filter(fits), ...theirs.filter((t) => !fits(t))], 2, (t) => picks.set(t.uri, { at }));
    await lookUp(artists.slice(0, MOST_ARTISTS), (x) => `artist:"${x.replaceAll('"', '')}"`, (x, found) => {
      const mixed = shuffle(by(x, found), rng);
      if (keep([...mixed.filter(fits), ...mixed.filter((t) => !fits(t))], PER_ARTIST)) byArtists = true;
    }, enough);
    out.push({ pool, byArtists, picks, enough, like });
  }
  // A few artists can run out before the last section. It then shares what the others found; a class uses each song once.
  // One with its own song shares only with others on that song, unless nothing at all was found for it.
  const from = (like) => out.filter((s) => like === undefined || s.like === like).flatMap((s) => s.pool);
  return out.map(({ pool, byArtists, picks, enough, like }) => ({ pool: enough() ? pool : [...new Set([...pool, ...(from(like).length ? from(like) : from())])], byArtists, picks }));
}
