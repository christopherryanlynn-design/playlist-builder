// Suggests songs as one is typed, from MusicBrainz, an open song database. Not from Spotify: the song named goes to an
// AI model, and Spotify doesn't allow its content to be put into one.
import { titleOf } from './fresh.js';

const API = 'https://musicbrainz.org/ws/2/recording';
const WAIT_MS = 400; // after the last key
const GAP_MS = 1_100; // MusicBrainz asks for no more than one search a second
const GIVE_UP_MS = 8_000;
const TRIES = 5;
const MOST = 6;

/** What to ask for: every word in the title or the artist, the last one perhaps half typed. A title counts for more, or a band called
 * Holocene would hide the song. Empty if there's too little. */
export function queryFor(text) {
  const words = text.replace(/\sby\s/i, ' ').replace(/["\\]/g, ' ').split(/[\s,&]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (words.join('').length < 3) return '';
  return words.map((word, i) => {
    const start = word.replace(/[^\p{L}\p{N}]/gu, '');
    const forms = [`"${word}"`, ...(i === words.length - 1 ? [`${start}*`] : [])];
    return `(${forms.flatMap((f) => [`recording:${f}^4`, `artist:${f}`]).join(' OR ')})`;
  }).join(' AND ');
}

/** Each song once, [{ song, artist }], best first. One that's on many releases is likelier to be the one meant than a cover or a live take. */
export function songsFrom(recordings) {
  const songs = new Map();
  for (const r of recordings ?? []) {
    const artist = (r['artist-credit'] ?? []).map((a) => a.name + (a.joinphrase ?? '')).join('').trim();
    if (!r.title || !artist || r.video) continue;
    const key = `${titleOf(r.title)} ${artist.toLowerCase()}`;
    const seen = songs.get(key) ?? { song: r.title, artist, score: 0, releases: 0 };
    if (r.title.length < seen.song.length) seen.song = r.title; // without "(live)" and the like
    seen.score = Math.max(seen.score, r.score ?? 0);
    seen.releases += r.releases?.length ?? 0;
    songs.set(key, seen);
  }
  const rank = (s) => s.score + 20 * Math.log2(1 + s.releases);
  return [...songs.values()].sort((a, b) => rank(b) - rank(a)).slice(0, MOST).map(({ song, artist }) => ({ song, artist }));
}

const found = new Map(); // query -> songs
let nextAt = 0;
async function search(query, signal) {
  if (found.has(query)) return found.get(query);
  let res;
  // MusicBrainz often turns a search away because it's busy, and takes it a moment later.
  for (let tries = 0; tries < TRIES && !res?.ok; tries++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await new Promise((done) => { setTimeout(done, wait); });
    signal.throwIfAborted();
    nextAt = Date.now() + GAP_MS;
    res = await fetch(`${API}?${new URLSearchParams({ query, fmt: 'json', limit: 100 })}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(GIVE_UP_MS)]) });
    if (!res.ok && res.status !== 503) break;
  }
  if (!res.ok) throw new Error(`MusicBrainz said ${res.status}`);
  const songs = songsFrom((await res.json()).recordings);
  found.set(query, songs);
  return songs;
}

let boxes = 0;
/**
 * Lists matching songs under `input` while it's typed in. Choosing one calls `onpick("Song by Artist")`.
 * The box still takes anything: if the search fails, there's just no list. Returns the list, to put after the input.
 */
export function suggestSongs(input, onpick) {
  const list = document.createElement('ul');
  list.id = `songs-${boxes++}`;
  list.className = 'suggest';
  list.role = 'listbox';
  list.ariaLabel = 'Matching songs';
  list.hidden = true;
  input.role = 'combobox';
  input.ariaAutoComplete = 'list';
  input.ariaExpanded = 'false';
  input.setAttribute('aria-controls', list.id);
  let at = -1;
  let timer;
  let asked = new AbortController();
  const mark = (i) => {
    at = i;
    [...list.children].forEach((li, j) => { li.ariaSelected = String(j === i); });
    if (i < 0) input.removeAttribute('aria-activedescendant');
    else {
      input.setAttribute('aria-activedescendant', list.children[i].id);
      list.children[i].scrollIntoView({ block: 'nearest' });
    }
  };
  const close = () => {
    clearTimeout(timer);
    asked.abort();
    list.hidden = true;
    input.ariaExpanded = 'false';
    mark(-1);
  };
  const pick = ({ song, artist }) => {
    input.value = `${song} by ${artist}`.slice(0, input.maxLength > 0 ? input.maxLength : undefined);
    close();
    onpick(input.value);
  };
  const show = (songs) => {
    list.replaceChildren(...songs.map((s, i) => {
      const li = document.createElement('li');
      li.id = `${list.id}-${i}`;
      li.role = 'option';
      const by = document.createElement('small');
      by.textContent = s.artist;
      li.append(s.song, ' ', by);
      li.onpointerdown = (e) => e.preventDefault(); // keeps the focus in the box
      li.onclick = () => pick(s);
      return li;
    }));
    list.hidden = !songs.length;
    input.ariaExpanded = String(songs.length > 0);
    mark(-1);
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    asked.abort();
    asked = new AbortController();
    const { signal } = asked;
    const query = queryFor(input.value);
    if (!query) return close();
    timer = setTimeout(() => search(query, signal).then((songs) => { if (!signal.aborted) show(songs); }, () => { if (!signal.aborted) close(); }), WAIT_MS);
  });
  // First, so Enter on a song chooses it and does nothing else.
  input.addEventListener('keydown', (e) => {
    if (list.hidden || e.isComposing) return;
    const last = list.children.length - 1;
    if (e.key === 'ArrowDown') mark(at === last ? 0 : at + 1);
    else if (e.key === 'ArrowUp') mark(at <= 0 ? last : at - 1);
    else if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && at >= 0) list.children[at].click();
    else {
      if (e.key === 'Enter') close();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  input.addEventListener('blur', close);
  return list;
}
