import { CLASS_TOLERANCE_MS, SECTION_TOLERANCE_MS, fillPools, fitClass, inOrder, keepLocked, measure, pickOverflow, shuffle, splitClass, swapOptions, timesFromPast } from './fit.js';
import { FIRST_CUT_MS, neighbours, parsePlayed, swapsToFit, timeMix, usualCut } from './mix.js';
import { pack, unpack } from './draft.js';
import { fromFile, MOST_BYTES, replaceSetup, toFile } from './move.js';
import { lastSaid, timesAfter, WENT } from './went.js';
import { readTimes } from './read.js';
import * as spotify from './spotify.js';
import { samplePlaylists } from './sample.js';
import { ask, refreshFeedback, setUpFeedback } from './feedback.js';
import { artistsFrom, findNew, Used } from './fresh.js';
import { note, recent, watchPage } from './log.js';
import { suggestSongs } from './songs.js';

const MIN = 60_000;
// Corey's class. `minutes`/`max` and `songs`/`maxSongs` are ranges; a section needs one or both.
const DEFAULTS = [
  { id: 'breath', name: 'Breathwork', minutes: 1.5, max: 2, playlist: '' },
  { id: 'warm', name: 'Warm Up Flow', songs: 1, playlist: '' },
  { id: 'build', name: 'Progressive Build', songs: 6, playlist: '' },
  { id: 'steady', name: 'Steady Flow', songs: 3, maxSongs: 4, playlist: '' },
  { id: 'push', name: 'Final Push', songs: 2, maxSongs: 3, playlist: '' },
  { id: 'straps', name: 'Feet in Straps', minutes: 3, max: 5, songs: 1, playlist: '' },
];
const SIGNATURE = 'signature'; // the class above; every other type starts as a copy of it
const TYPES = [{ id: SIGNATURE, name: 'Signature' }, { id: 'reset', name: 'Reset' }, { id: 'sculpt', name: 'Sculpt' }];
const SAMPLE_PICKS = ['breath', 'warm', 'main', 'steady', 'push', 'cool'];
// Shown in an empty vibe box, and filled in with the made-up songs.
const VIBE_IDEAS = { breath: 'Like: calm and spacious', warm: 'Like: easy groove', build: 'Like: slowly builds in pace and energy', steady: 'Like: strong and steady', push: 'Like: big finish', straps: 'Like: soft landing' };
const OVERFLOW_MS = 2 * MIN; // how far past its end a class can run
const SEARCH_MOST = 10; // songs Spotify returns per search, at most
const IDEAS_MS = 90_000;
const OPTIONS = 3; // songs offered at a time when swapping one
const EDIT_ROOM_MS = 60_000; // how much a section can change when a saved class is edited
const LEARN_MOST = 8; // suggestions remembered per section each way, newest first
const $ = (id) => document.getElementById(id);

const state = {
  sample: false,
  forgot: {}, // class type -> the learned songs she had it forget, for Undo until a reload
  playlists: [],
  types: TYPES,
  type: SIGNATURE,
  sections: [], // each has a playlist, or `like`, the song whose radio it wants ('' until she types it), or neither. `vibe` is what its songs should feel like, and `savedVibe` the one she saved to use again. `picking` is Playlist chosen with no list picked yet. This and the rest of a setup are filled in by openSetup
  exit: { playlist: '', song: '' },
  extra: { on: true, songs: 3, playlist: '' }, // '' picks from the sections' songs
  tracks: new Map(), // playlist id -> songs
  result: null, // { plan, ends, ..., setup, fadeMs, classMs, exit, overflow, made, allNew, added, choosing }: setup is the sections it was built from, made its setupKey, added the songs the last swap brought in, choosing the swap she's picking a song for: { uri, options, shown }
  past: { id: '', starts: new Map(), classes: new Map() }, // the past class on show, and every class counted (see loadPast)
  mix: { id: '', tracks: [], saved: {} }, // the mixed playlist on show, and the times typed for every one (see saveMix)
  radio: null, // { section, song }: the section waiting for a playlist made from a song's Radio
  radios: {}, // playlist id -> name of the song whose Radio it was copied from
  fresh: { style: '', ticked: {} }, // the style typed, and playlists she ticked or unticked: id -> true or false
  learned: {}, // section id -> { suited, swapped }: the AI model's own suggestions she saved there or swapped out (see learn)
  locked: new Set(),
  removed: new Set(),
  undo: [], // the class before each swap, move, shuffle or build, newest last (see keepForUndo)
  cuts: [], // sections removed since the last build, newest last: { section, index, label }
  editing: null, // the playlist the class on show is saved in: { id, name, seen, partial }: seen is what it held, as lists of uris, and partial that it has more than the page can put back
  marks: {}, // playlist id -> { total, starts, name, lengths, ideas }: where each section starts in classes saved here, as in past.classes, how long each was and which suggestions it used
  went: {}, // playlist id -> { at, said, lengths, used }: how each section went when that class was taught (see lastSaid)
  swapped: new Map(), // song swapped out of a section -> that section's id
  asked: '', // what the AI model was asked for the class on show, in full
  newSongs: false, // the class on show was built from new songs, not her playlists
  unsaved: null, // a playlist that was created but whose songs failed to save
};

/** Where a setting of this class type is kept. Signature has the plain names, from before there were types. */
const keyFor = (name, type = state.type) => (type === SIGNATURE ? name : `${name}:${type}`);
const readSaved = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null; // unreadable settings: start from the defaults
  }
};
/** A type that has never been opened reads Signature's settings. */
const isNewType = () => localStorage.getItem(keyFor('pb.class')) === null;
const readSetup = (name) => readSaved(isNewType() ? name : keyFor(name));

function loadTypes() {
  const saved = readSaved('pb.types');
  state.types = Array.isArray(saved) && saved.some((t) => t.id === SIGNATURE) ? saved : TYPES;
  const last = localStorage.getItem('pb.type');
  state.type = state.types.some((t) => t.id === last) ? last : SIGNATURE;
}
function loadSections() {
  const saved = readSetup('pb.class');
  if (!Array.isArray(saved) || !saved.length) return structuredClone(DEFAULTS);
  // Times learned from Signature's past classes say nothing about another type.
  if (isNewType()) for (const s of saved.filter((x) => x.fromPast)) for (const key of ['minutes', 'max', 'fromPast']) delete s[key];
  return withIds(saved);
}
/** Setups saved before sections had ids get them here, by name where possible. */
function withIds(sections) {
  const used = new Set(sections.map((s) => s.id));
  for (const s of sections.filter((x) => !x.id)) {
    const id = DEFAULTS.find((d) => d.name === s.name)?.id;
    s.id = id && !used.has(id) ? id : crypto.randomUUID();
    used.add(s.id);
  }
  return sections;
}

const EARLIER = 'earlier'; // counts copied before the page kept a list of classes
/**
 * The classes counted so far: playlist id -> { total, starts: [[song index, section id]], counts: { section id: songs }, lengths: { section id: ms } }.
 * Classes counted before minutes were copied have no lengths.
 * Only her marks and these totals are kept; names and songs are read from Spotify each time.
 */
function loadPast(sections) {
  const saved = readSaved(keyFor('pb.past'));
  if (Array.isArray(saved)) return new Map(saved);
  if (isNewType()) return new Map();
  const changed = sections.some((s) => {
    const was = DEFAULTS.find((d) => d.id === s.id);
    return was && ((s.songs || 0) !== (was.songs ?? 0) || (s.maxSongs || 0) !== (was.maxSongs ?? 0));
  });
  if (!changed) return new Map();
  const counts = {};
  for (const s of sections) if (s.songs) counts[s.id] = s.maxSongs ? [s.songs, s.maxSongs] : s.songs;
  return new Map([[EARLIER, { total: 0, starts: [], counts }]]);
}
const remember = () => {
  renderOld(false);
  renderRules();
  renderStale();
  if (state.sample) return;
  localStorage.setItem(keyFor('pb.class'), JSON.stringify(state.sections));
  localStorage.setItem(keyFor('pb.exit'), JSON.stringify(state.exit));
  localStorage.setItem(keyFor('pb.extra'), JSON.stringify(state.extra));
  localStorage.setItem(keyFor('pb.length'), classMinutes());
};

const clock = (ms) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(mm).padStart(2, '0')}` : mm}:${String(s % 60).padStart(2, '0')}`;
};
const offBy = (ms) => {
  const s = Math.round(Math.abs(ms) / 1000);
  if (!s) return 'right on time';
  const amount = s < 60 ? `${s} second${s === 1 ? '' : 's'}` : clock(Math.abs(ms));
  return `${amount} ${ms > 0 ? 'over' : 'short'}`;
};
const today = () => new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** Sections are told apart by number and name, never by colour. */
const numberTag = (i) => el('span', { className: 'number', textContent: i + 1, ariaHidden: 'true' });

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { style, dataset, ...rest } = props;
  Object.assign(node, rest);
  for (const [k, v] of Object.entries(style ?? {})) node.style.setProperty(k, v);
  Object.assign(node.dataset, dataset);
  node.append(...children);
  return node;
}

const ICONS = {
  lock: '<rect x="4.5" y="9" width="11" height="7.5" rx="1.5"/><path d="M7 9V6.500a3 3 0 0 1 6 0V9"/>',
  open: '<rect x="4.5" y="9" width="11" height="7.5" rx="1.5"/><path d="M7 9V5.500a3 3 0 0 1 5.800-1"/>',
  swap: '<path d="M4 7h11l-3-3M16 13H5l3 3"/>',
  edit: '<path d="M4 16l.8-3.200L13 4.600l2.400 2.400-8.200 8.200z"/>',
  up: '<path d="M10 15.500v-11M5.500 9L10 4.500 14.500 9"/>',
  down: '<path d="M10 4.500v11M5.500 11l4.500 4.500 4.500-4.500"/>',
};
/** Decoration only: the button around it carries the name. */
function icon(name) {
  const box = document.createElement('template');
  box.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[name]}</svg>`;
  return box.content.firstChild;
}

/** A message at the top of the page. A problem floats over it instead, so it shows wherever the page is scrolled. */
function say(text, bad = false) {
  $('message-text').textContent = text;
  $('message').hidden = !text;
  $('message').classList.toggle('bad', bad);
  if (text) note(`${bad ? 'Problem shown' : 'Message shown'}: ${text}`);
}

/** Runs a button's work once at a time and shows any failure in plain words. */
async function busy(button, label, work) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  say('');
  try {
    await work();
  } catch (err) {
    if (err.status === 401 && !spotify.isSignedIn()) show('welcome');
    say(err instanceof TypeError ? "Couldn't reach Spotify. Check your internet connection and try again." : err.message, true);
  } finally {
    button.disabled = false;
    button.textContent = before;
  }
}

function show(view) {
  $('welcome').hidden = view !== 'welcome';
  $('builder').hidden = $('screens').hidden = $('menu').hidden = view !== 'builder';
  showScreen('class');
  $('account').textContent = state.sample ? 'Leave sample' : 'Sign out';
  refreshFeedback();
}

// ---- Screens ----
// With room, setup and class sit side by side. Without it, they're two steps, and the tabs or the main button move between them.

const SCREENS = ['class', 'past', 'mix'];
const scrolled = {}; // how far down each screen, and each step of a class, was left
const place = () => { const { view, step } = document.body.dataset; return view === 'class' ? step : view; };
function showScreen(name) {
  closeMenu();
  if (name !== 'mix') stopWatching();
  const changed = document.body.dataset.view !== name;
  if (changed) scrolled[place()] = scrollY;
  document.body.dataset.view = name;
  for (const s of SCREENS) {
    $(`${s}-screen`).hidden = s !== name;
    if (s === name) $(`${s}-open`).setAttribute('aria-current', 'page');
    else $(`${s}-open`).removeAttribute('aria-current');
  }
  $('past').hidden = name !== 'past';
  $('went').hidden = name !== 'past' || state.sample;
  $('mix').hidden = name !== 'mix';
  $('steps').hidden = name !== 'class' || $('builder').hidden;
  if (changed) scrollTo(0, scrolled[place()] ?? 0);
}
const isWide = () => document.body.classList.contains('wide');
/** Opens Setup or Class on a small screen. `top` starts it from the top instead of where it was left. */
function showStep(step, top = false) {
  const was = document.body.dataset.step;
  const here = document.body.dataset.view === 'class' && !isWide();
  if (was !== step && here) scrolled[was] = scrollY;
  if (top && !isWide()) scrolled[step] = 0;
  document.body.dataset.step = step;
  for (const s of ['setup', 'class']) $(`step-${s}`).setAttribute('aria-pressed', s === step);
  if (here && (top || was !== step)) scrollTo(0, scrolled[step] ?? 0);
}
function closeMenu() {
  $('screens').classList.remove('open');
  $('menu').setAttribute('aria-expanded', 'false');
}
// The feedback rail can take the room. Goes by the window, not what's left beside a scrollbar, which comes and goes with the layout.
const WIDE = 1000;
const fitWidth = () => document.body.classList.toggle('wide', innerWidth - (parseFloat(getComputedStyle(document.documentElement).paddingRight) || 0) >= WIDE);
fitWidth();
window.addEventListener('resize', fitWidth);
new MutationObserver(fitWidth).observe(document.documentElement, { attributeFilter: ['class'] });

// ---- Setup form ----

const fadeChoice = () => document.querySelector('input[name=fade]:checked').value;
/** Planning for Spotify's Mix: every song is taken to lose the same, which is near enough to plan with. The real times come later, from Time a mixed playlist. */
const isMix = () => fadeChoice() === 'mix';
const cutSeconds = () => Math.min(60, Math.max(0, Number($('mix-cut').value) || 0));
/** How much sooner each song hands over than its full length. */
const fadeSeconds = () => (isMix() ? cutSeconds() : Number(fadeChoice()));
const fadeWords = (seconds, mixed) => (mixed ? `Spotify’s Mix, taking about ${seconds} seconds off each song` : seconds ? `${seconds} second crossfade` : 'no crossfade');
/**
 * Mix and Automix cut a different amount from every song, and Autoplay keeps the music going
 * after the last one, so no timing survives them, unless the class was planned for Mix.
 */
function spotifySettings(seconds, mixed) {
  if (mixed) return 'In Spotify, turn Mix on for this playlist and turn off Autoplay, shuffle and repeat. The length is an estimate, so once the transitions sound right, check it with Time a mixed playlist.';
  return seconds
    ? `In Spotify, set crossfade to ${seconds} seconds and turn off Mix, Automix, Autoplay, shuffle and repeat, or class won't end on time.`
    : "In Spotify, turn off crossfade, Mix, Automix, Autoplay, shuffle and repeat, or class won't end on time.";
}
function renderFade() {
  const seconds = fadeSeconds();
  $('fade-title').textContent = `Between songs: ${fadeWords(seconds, isMix())}`;
  $('mix-cut-row').hidden = !isMix();
  $('fade-hint').textContent = !isMix() ? 'Off is the most exact. If you turn crossfade on, set the same length in Spotify. If you play class with Mix on, choose Spotify’s Mix.'
    : usualCut(state.mix.saved) ? 'Learned from the playlists you’ve timed, unless you’ve typed your own. Class length is an estimate until you time it.'
    : 'A guess until you’ve timed a mixed playlist, unless you’ve typed your own. Then it’s learned from the real times.';
  $('reminder').textContent = spotifySettings(seconds, isMix());
  renderRules();
  renderStale();
}
/** What Mix takes off a song: what she typed, else what timed playlists show, else a guess. */
function loadCut() {
  $('mix-cut').value = readSaved('pb.mixcut') ?? Math.round((usualCut(state.mix.saved) || FIRST_CUT_MS) / 500) / 2;
}
const classMinutes = () => Number($('length').value);

// Section times are minutes, typed as 5, 1:30 or 1.5. `max` is only there when the time is a range.
const isRange = (s) => s.max > s.minutes;
const parseTime = (text) => {
  const [, m, sec, decimal] = /^(?:(\d{1,3})(?::([0-5]\d))?|(\d{0,3}\.\d+))$/.exec(text.trim()) ?? [];
  if (m === undefined && decimal === undefined) return 0;
  return Math.round(decimal ? decimal * 60 : m * 60 + Number(sec ?? 0)) / 60;
};
const showTime = (minutes) => {
  const s = Math.round((minutes || 0) * 60);
  if (!s) return '';
  return s % 60 ? clock(s * 1000) : String(s / 60);
};
const showSpan = (min, max) => (max > min ? `${showTime(min)} to ${showTime(max)} min` : `${showTime(min)} min`);
const parseCount = (text) => (/^\d{1,2}$/.test(text.trim()) ? Number(text) : 0);
const showSongs = (min, max) => (max > min ? `${min} to ${max} songs` : `${min} song${min === 1 ? '' : 's'}`);
const isTimed = (s) => s.minutes !== undefined || s.max !== undefined;
const isCounted = (s) => s.songs !== undefined || s.maxSongs !== undefined;
const mostSongs = (s) => Math.max(s.songs ?? 0, s.maxSongs ?? 0);
const sectionTime = (s) => [isCounted(s) && showSongs(s.songs, s.maxSongs), isTimed(s) && showSpan(s.minutes, s.max)].filter(Boolean).join(', ');
const labelOf = (s) => s.name || `Section ${state.sections.indexOf(s) + 1}`;
const add = (list) => list.reduce((a, b) => a + b, 0);
const total = (sections, of) => sections.reduce((t, s) => t + Math.round(of(s) * 60), 0) / 60;
const longestTime = (s) => (isRange(s) ? s.max : s.minutes ?? Infinity);
const least = () => total(state.sections, (s) => s.minutes ?? 0);
const most = () => total(state.sections, longestTime);

/**
 * Stretches the fixed sections to a new class length; the longest one takes up the rounding.
 * Sections set only by songs have no time to stretch: they fill whatever is left.
 */
function rescale() {
  learnTimes();
  const length = classMinutes();
  const fixed = state.sections.every(isTimed) ? state.sections.filter((s) => !isRange(s) && !isCounted(s)) : [];
  const ranges = state.sections.filter((s) => !fixed.includes(s));
  const current = total(fixed, (s) => s.minutes);
  const min = length - total(ranges, longestTime);
  const max = length - total(ranges, (s) => s.minutes ?? 0);
  // What's left for the fixed sections: whole minutes if the ranges allow it, else their middle.
  const middle = (min + max) / 2;
  const goal = Math.round(middle) >= min && Math.round(middle) <= max ? Math.round(middle) : middle;
  if (Number.isInteger(length) && length >= 10 && length <= 180 && current && goal >= fixed.length) {
    for (const s of fixed) s.minutes = Math.max(1, Math.round((s.minutes * goal) / current));
    const biggest = fixed.reduce((a, b) => (b.minutes > a.minutes ? b : a));
    biggest.minutes = Math.max(1, biggest.minutes + goal - total(fixed, (s) => s.minutes));
  }
  remember();
  renderSections();
}

/** What stops a build, as { text, section }, or nothing. `section` is there when one section is to blame. */
function findProblem() {
  const length = classMinutes();
  if (!Number.isInteger(length) || length < 10 || length > 180) return { text: 'Choose a class length from 10 to 180 whole minutes.' };
  for (const s of state.sections) {
    if (!isTimed(s) && !isCounted(s)) return { text: `Give ${labelOf(s)} a time or a number of songs.`, section: s };
    if (isTimed(s) && !(s.minutes > 0)) return { text: `Give ${labelOf(s)} a time, like 5 or 1:30.`, section: s };
    if (isCounted(s) && !(s.songs > 0)) return { text: `Give ${labelOf(s)} a number of songs, like 3.`, section: s };
    if (s.max !== undefined && !(s.max >= s.minutes)) return { text: `${labelOf(s)}: the second time should be longer than the first, like 1:30 to 2.`, section: s };
    if (s.maxSongs !== undefined && !(s.maxSongs >= s.songs)) return { text: `${labelOf(s)}: the second number of songs should be bigger than the first, like 3 to 4.`, section: s };
  }
  if (most() === Infinity && length <= least()) return { text: `The timed sections already take ${showTime(least())} min, but class is ${length} min.` };
  if (length < least() || length > most()) return { text: `Sections add up to ${showSpan(least(), most())}, but class is ${length} min.` };
  return null;
}

/** Throws what stops a build, and opens the section it's about. */
function needSetup() {
  const problem = findProblem();
  if (!problem) return;
  if (problem.section) openSection(problem.section).querySelector('.limits input').focus();
  else if (!isWide()) showStep('setup');
  throw new Error(problem.text);
}

// Minutes a song usually lasts. Only for a warning: the real songs decide, so it never stops a build.
const SONG_MINUTES = { least: 3, most: 4 };
/** Says so when the sections are clearly too much or too little for class, going by how many songs they ask for. */
function lengthWarning() {
  if (findProblem() || state.sections.every(isTimed)) return '';
  const add = (perSong, time) => total(state.sections, (s) => (isTimed(s) ? time(s) : mostSongs(s) && perSong(s)));
  const low = add((s) => s.songs * SONG_MINUTES.least, (s) => s.minutes);
  const high = add((s) => mostSongs(s) * SONG_MINUTES.most, longestTime);
  const length = classMinutes();
  if (length < low) return `These sections need about ${Math.round(low)} min or more. Class is ${length}.`;
  if (length > high) return `These sections fill about ${Math.round(high)} min at most. Class is ${length}.`;
  return '';
}

function renderSum() {
  const problem = findProblem();
  const warning = lengthWarning();
  $('length-note').textContent = warning && `${warning} Change the length, or the songs in a section.`;
  $('length').setAttribute('aria-invalid', Boolean(warning || (problem && !problem.section)));
  state.sections.forEach((section, i) => sectionRow(i)?.classList.toggle('bad', problem?.section === section));
  $('sum').textContent = problem?.text ?? (warning ? '' : most() < Infinity ? `${showSpan(least(), most())} in total` : `Songs are chosen to fill ${classMinutes()} min`);
  $('sum').classList.toggle('bad', Boolean(problem));
}

/** A playlist copied from a song's Radio says so, whatever it was named in Spotify. */
const listName = ({ id, name }) => {
  const song = state.radios[id];
  return !song || hasName(name, song) ? name : `${song} Radio · ${name}`;
};
const hasName = (text, name) => text.toLowerCase().includes(name.toLowerCase());
const playlistOptions = () => state.playlists.map((p) => el('option', { value: p.id, textContent: p.count == null ? listName(p) : `${listName(p)} (${p.count})` }));

/** A list of one playlist's songs. They load on their own, so until then only `any` is there. */
function songSelect(playlist, song, any, ariaLabel, onpick) {
  const select = el('select', { ariaLabel, onchange: (e) => { onpick(e.target.value); remember(); } }, el('option', { value: '', textContent: any }));
  tracksFor(playlist).then((tracks) => {
    const byName = [...tracks].sort((a, b) => a.name.localeCompare(b.name));
    select.append(...byName.map((t) => el('option', { value: t.uri, textContent: `${t.name} · ${t.artist}` })));
    select.value = song ?? '';
    if (select.selectedIndex < 0) select.value = '';
  }).catch(() => {}); // Build says what's wrong with a playlist that can't be read
  return select;
}
const known = (id) => state.playlists.some((p) => p.id === id);

function renderExit() {
  const { exit } = state;
  const select = el('select', { ariaLabel: 'Playlist for the exit song', onchange: (e) => { exit.playlist = e.target.value; exit.song = ''; remember(); renderExit(); } },
    el('option', { value: '', textContent: 'From the last section’s songs' }), ...playlistOptions());
  select.value = known(exit.playlist) ? exit.playlist : '';
  $('exit').replaceChildren(select, ...(known(exit.playlist) ? [songSelect(exit.playlist, exit.song, 'Any song', 'Exit song', (uri) => { exit.song = uri; })] : []));
  $('exit').hidden = !$('overflow').checked;
}

function renderExtra() {
  const { extra } = state;
  const songs = el('input', { type: 'number', min: 1, max: 20, step: 1, value: extra.songs || '', ariaLabel: 'Number of extra songs', oninput: (e) => { extra.songs = parseCount(e.target.value); remember(); } });
  const select = el('select', { ariaLabel: 'Playlist for extra songs', onchange: (e) => { extra.playlist = e.target.value; remember(); } },
    el('option', { value: '', textContent: 'A mix from your sections’ songs' }), ...playlistOptions());
  select.value = known(extra.playlist) ? extra.playlist : '';
  $('extra-on').checked = extra.on;
  $('extra').replaceChildren(songs, 'songs from', select);
  $('extra').hidden = !extra.on;
}

/** A section that wants songs like one she names. */
const hasLike = (s) => s.like !== undefined;
/** The songs named, once each. */
const likes = (sections) => [...new Map(sections.filter((s) => s.like?.trim()).map((s) => [s.like.trim().toLowerCase(), s.like.trim()])).values()];

/** Where a section's songs come from. One whose playlist is gone from Spotify follows the others, as one with nothing chosen does. */
const sourceKind = (s) => (hasLike(s) ? 'radio' : known(s.playlist) || s.picking ? 'playlist' : 'others');
/** What she typed a section should feel like. A playlist's songs can't be put into an AI model, so there it does nothing. */
const vibeOf = (s) => (sourceKind(s) === 'playlist' ? '' : s.vibe?.trim() ?? '');
/** Whether any section needs the AI model to suggest its songs. */
const wantsIdeas = () => !state.sample && state.sections.some((s) => hasLike(s) || vibeOf(s));

/** Radio, a playlist or neither: choosing one clears the other. */
function setSource(section, kind) {
  section.playlist = '';
  delete section.like;
  delete section.picking;
  delete section.last;
  if (kind === 'radio') section.like = '';
  if (kind === 'playlist') section.picking = true;
}

/** Where a section with nothing chosen gets its songs, said under its choices. */
function sourceIfNone() {
  const lists = [...new Set(state.sections.map((s) => s.playlist).filter(known))];
  const songs = likes(state.sections);
  if (lists.length + songs.length > 1) return 'A mix, like the other sections';
  if (lists.length) return `Also from ${listName(state.playlists.find((p) => p.id === lists[0]))}`;
  if (songs.length) return `Also like “${songs[0]}”`;
  if (wantsIdeas()) return 'Songs to suit this part of class';
  return state.sections.some((s) => sourceKind(s) !== 'others') ? '' : `Choose ${state.sample ? 'a playlist' : 'Radio or Playlist'} for at least one section`;
}
/** Where a section's songs come from, in a line under its vibe. A closed section only says what isn't plain already. */
function sourceLine(section, i) {
  const kind = sourceKind(section);
  if (kind === 'radio') return section.like.trim() ? `Songs like “${section.like.trim()}”` : '';
  if (kind === 'playlist') {
    const list = state.playlists.find((p) => p.id === section.playlist);
    return list ? `Songs from ${listName(list)}${section.vibe?.trim() || openSections.has(section.id) ? '. The vibe is a note for you' : ''}.` : 'No playlist chosen yet. Press the pencil to choose one.';
  }
  const text = sourceIfNone();
  if (openSections.has(section.id)) return text;
  return text.startsWith('Choose') ? (i ? '' : text) : vibeOf(section) || text.startsWith('Songs to suit') ? '' : text;
}
const renderSources = () => {
  for (const note of $('sections').querySelectorAll('.follows')) {
    note.textContent = sourceLine(state.sections[note.dataset.section], Number(note.dataset.section));
    note.hidden = !note.textContent;
  }
  $('like').hidden = !wantsIdeas();
};

function removeSection(section) {
  if (state.radio?.section === section) closeRadio();
  const index = state.sections.indexOf(section);
  state.cuts.push({ section, index, label: labelOf(section) });
  state.sections.splice(index, 1);
  learnTimes();
  remember();
  renderSections();
  $('sections').querySelector('.cut button').focus({ preventScroll: true });
}
function undoRemove() {
  const { section, index } = state.cuts.pop();
  state.sections.splice(index, 0, section);
  learnTimes();
  remember();
  renderSections();
  sectionRow(state.sections.indexOf(section)).querySelector('.edit').focus();
}
/** Stands where the last removed section was. */
const cutRow = ({ label }) => el('li', { className: 'cut' }, el('span', { textContent: `${label} removed.` }),
  el('button', { textContent: 'Undo', ariaLabel: `Undo removing ${label}`, onclick: undoRemove }));
const sectionRow = (i) => $('sections').querySelectorAll(':scope > li:not(.cut)')[i];
const openSections = new Set(); // ids of the sections showing all their settings
function openSection(section, open = true) {
  if (open) {
    showScreen('class');
    showStep('setup');
  }
  openSections[open ? 'add' : 'delete'](section.id);
  const row = sectionRow(state.sections.indexOf(section));
  row.querySelector('.more').hidden = !open;
  row.querySelector('.edit').setAttribute('aria-expanded', open);
  row.querySelector('.vibe').showSaved();
  renderSources();
  return row;
}

function renderSections() {
  const rows = state.sections.map((section, i) => {
    const label = labelOf(section);
    const choose = (kind) => {
      setSource(section, kind);
      if (state.radio?.section === section) closeRadio();
      remember();
      select.value = '';
      showSource();
      renderSources();
      if (kind === 'radio') song.focus();
      if (kind === 'playlist') select.focus();
    };
    const pick = (e) => {
      section.playlist = e.target.value;
      delete section.picking;
      if (!section.playlist) section.picking = true;
      delete section.last;
      remember();
      renderSources();
      showPeak();
    };
    const minutes = (key, props) => el('input', { type: 'text', autocomplete: 'off', maxLength: 6, value: showTime(section[key]), ...props });
    const songs = (key, props) => el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: 2, value: section[key] || '', ...props });
    const typed = (key, parse) => (e) => { section[key] = e.target.value.trim() ? parse(e.target.value) : undefined; if (parse === parseTime) delete section.fromPast; remember(); renderSum(); showPeak(); showSet(); };
    /** One box, or two when it can vary: "1 song", or "3 to 4 songs". */
    const limit = (key, maxKey, box, parse, what, unit) => {
      if (section[maxKey] === section[key]) delete section[maxKey];
      const least = box(key, { placeholder: 'any' });
      const most = box(maxKey, { placeholder: 'max', ariaLabel: `Most ${what} in ${label}` });
      const to = el('span', {}, ' to ', most);
      const units = el('span');
      const vary = el('button', { type: 'button', className: 'quiet', textContent: 'or a range', ariaLabel: `or a range of ${what} for ${label}`, onclick: () => { draw(true); most.focus(); } });
      const draw = (open) => {
        to.hidden = !open;
        vary.hidden = open || !(section[key] > 0);
        units.textContent = ` ${unit(open)} `;
        least.ariaLabel = `${open ? 'Fewest' : 'Number of'} ${what} in ${label}`;
      };
      least.oninput = (e) => { typed(key, parse)(e); draw(!to.hidden); };
      most.oninput = typed(maxKey, parse);
      const group = el('span', {}, least, to, units, vary);
      // Back to one box when it doesn't vary after all. Later, so nothing moves under a press that's still going on.
      group.addEventListener('focusout', () => setTimeout(() => {
        if (to.hidden || group.contains(document.activeElement) || (section[maxKey] !== undefined && section[maxKey] !== section[key])) return;
        delete section[maxKey];
        most.value = '';
        remember();
        renderSum();
        showSet();
        draw(false);
      }, 300));
      draw(section[maxKey] !== undefined);
      return group;
    };
    // A section of a few songs can build to a chosen one.
    const peak = el('label', { className: 'peak', hidden: true });
    const showPeak = () => {
      const show = mostSongs(section) > 1 && known(section.playlist);
      if (show && peak.dataset.playlist !== section.playlist) {
        peak.replaceChildren('Ends on ', songSelect(section.playlist, section.last, 'any song', `Last song of ${label}`, (uri) => { section.last = uri || undefined; }));
        peak.dataset.playlist = section.playlist;
      }
      peak.hidden = !show;
    };
    const song = el('input', { type: 'text', maxLength: 100, autocomplete: 'off', placeholder: 'Song name and artist', ariaLabel: `Song for ${label}`,
      oninput: (e) => { section.like = e.target.value; remember(); renderSources(); } });
    const matches = suggestSongs(song, (text) => pickSong(text));
    const buildOnEnter = (e) => { if (e.key === 'Enter' && !e.isComposing) $('build').click(); };
    song.addEventListener('keydown', buildOnEnter); // after the list of songs has had it
    const vibe = el('input', { type: 'text', maxLength: 200, autocomplete: 'off', value: section.vibe ?? '', placeholder: VIBE_IDEAS[section.id] ?? 'Like: strong and steady', ariaLabel: `Vibe for ${label}`,
      oninput: (e) => setVibe(e.target.value), onkeydown: buildOnEnter });
    const setVibe = (text) => { section.vibe = text || undefined; edited = true; remember(); renderSources(); showSaved(); renderVibes(); };
    // The usual vibe is saved apart from the one in the box, so changing it for one class doesn't lose it.
    let edited = false; // since the page drew this section: until then a saved vibe that matches has nothing to say
    const savedNote = el('span', { className: 'hint', role: 'status' });
    const keepVibe = (text) => { section.savedVibe = text; edited = true; remember(); showSaved(); vibe.focus(); };
    const saveVibe = el('button', { type: 'button', className: 'quiet', onclick: () => keepVibe(vibe.value.trim()) });
    const useVibe = el('button', { type: 'button', className: 'quiet', textContent: 'Use saved vibe', ariaLabel: `Use saved vibe for ${label}`, onclick: () => { vibe.value = section.savedVibe; setVibe(vibe.value); vibe.focus(); } });
    const forgetVibe = el('button', { type: 'button', className: 'quiet', textContent: 'Forget saved vibe', ariaLabel: `Forget saved vibe for ${label}`, onclick: () => keepVibe(undefined) });
    const savedRow = el('div', { className: 'row' }, savedNote, saveVibe, useVibe, forgetVibe);
    const showSaved = () => {
      const { savedVibe } = section;
      const now = vibe.value.trim();
      const same = now === savedVibe;
      savedNote.textContent = !savedVibe ? '' : same ? `Saved for ${typeName()} classes` : `Saved for ${typeName()} classes: “${savedVibe}”`;
      saveVibe.textContent = savedVibe ? 'Save this one instead' : 'Save this vibe';
      saveVibe.ariaLabel = `${saveVibe.textContent} for ${label}`;
      saveVibe.hidden = !now || same;
      useVibe.hidden = !savedVibe || same;
      forgetVibe.hidden = !savedVibe || Boolean(now);
      savedRow.hidden = state.sample || (!now && !savedVibe) || (!edited && (same || !savedVibe) && !openSections.has(section.id));
    };
    showSaved();
    const vibeRow = el('div', { className: 'vibe' }, vibe, savedRow);
    vibeRow.showSaved = showSaved;
    const pickSong = (text) => { section.like = text; remember(); renderSources(); };
    const songRow = el('div', { className: 'like' },
      el('label', {}, 'Songs like ', song),
      matches,
      el('button', { type: 'button', className: 'quiet', textContent: 'Copy Spotify’s own Radio instead', onclick: () => openRadio(section) }));
    const select = el('select', { ariaLabel: `Playlist for ${label}`, onchange: pick },
      el('option', { value: '', textContent: 'Choose a playlist' }), ...playlistOptions());
    select.value = known(section.playlist) ? section.playlist : '';
    const kinds = [...(state.sample ? [] : [['radio', 'Radio']]), ['playlist', 'Playlist'], ['others', 'Same as others']];
    const choices = kinds.map(([kind, text]) => el('label', { className: 'choice' },
      el('input', { type: 'radio', name: `source-${i}`, value: kind, onchange: () => choose(kind) }), text));
    const follows = el('span', { className: 'follows hint' });
    follows.dataset.section = i;
    const showSource = () => {
      const kind = sourceKind(section);
      for (const c of choices) c.firstChild.checked = c.firstChild.value === kind;
      song.value = section.like ?? '';
      songRow.hidden = kind !== 'radio';
      select.hidden = kind !== 'playlist';
      showPeak();
    };
    showSource();
    const was = lastSaid(state.went).get(section.id);
    const change = was && was.said !== 'feel' && was.ranMs > 0;
    const wentRow = was && el('div', { className: 'went' },
      el('span', { className: 'hint', textContent: `Last time you taught it: ${WENT[was.said].toLowerCase()}${change ? ` at ${clock(was.ranMs)}` : ''}.${was.said === 'feel' ? ' Try another song or vibe.' : ''}` }),
      el('button', { type: 'button', className: 'quiet', textContent: change ? (was.said === 'long' ? 'Make it shorter' : 'Make it longer') : 'OK', ariaLabel: `${change ? (was.said === 'long' ? 'Make it shorter' : 'Make it longer') : 'Hide this note'}: ${label}`, onclick: () => {
        if (change) {
          Object.assign(section, timesAfter(was.said, was.ranMs, section));
          delete section.fromPast;
          learnTimes(); // the other sections share what's left
        }
        const { [was.id]: went } = state.went;
        went.used = [...(went.used ?? []), section.id];
        saveWent();
        remember();
        renderSections();
        sectionRow(i).querySelector('input').focus();
      } }));
    const title = el('h3', { textContent: label });
    const set = el('span');
    const isOpen = openSections.has(section.id);
    const edit = el('button', { type: 'button', className: 'edit quiet', onclick: () => openSection(section, !openSections.has(section.id)) }, set, icon('edit'));
    edit.setAttribute('aria-expanded', isOpen);
    const showSet = () => {
      set.textContent = sectionTime(section) || 'Set songs or time';
      edit.ariaLabel = `Edit ${labelOf(section)}: ${set.textContent}`;
    };
    showSet();
    return el('li', {},
      numberTag(i),
      el('div', { className: 'body' },
        el('div', { className: 'top' }, title, edit),
        vibeRow,
        follows,
        ...(wentRow ? [wentRow] : []),
        el('div', { className: 'more', hidden: !isOpen },
          el('label', { className: 'field' }, 'Name', el('input', { type: 'text', value: section.name, maxLength: 40, ariaLabel: `Name of section ${i + 1}`, oninput: (e) => { section.name = e.target.value; title.textContent = labelOf(section); showSet(); remember(); } })),
          el('div', { className: 'limits' },
            limit('songs', 'maxSongs', songs, parseCount, 'songs', (open) => (!open && section.songs === 1 ? 'song' : 'songs')),
            limit('minutes', 'max', minutes, parseTime, 'minutes', () => 'min')),
          el('div', { className: 'source', role: 'radiogroup', ariaLabel: `Where ${label} gets its songs` }, el('span', { textContent: 'Songs from' }), ...choices),
          songRow,
          select,
          peak,
          el('div', { className: 'row between' },
            el('button', { type: 'button', className: 'quiet', textContent: 'Remove section', ariaLabel: `Remove ${label}`, disabled: state.sections.length === 1, onclick: () => removeSection(section) }),
            el('button', { type: 'button', textContent: 'Done', ariaLabel: `Done with ${label}`, onclick: () => openSection(section, false).querySelector('.edit').focus() })))));
  });
  const cut = state.cuts.at(-1);
  if (cut) rows.splice(cut.index, 0, cutRow(cut));
  $('sections').replaceChildren(...rows);
  renderSources();
  renderSum();
  renderExit();
  renderExtra();
  if (!$('past').hidden) { renderCounted(); renderPast(); }
}

// ---- A playlist from a song's Radio ----
// Spotify doesn't let apps read Radio or recommend songs, so she saves the Radio as her own playlist
// in Spotify and this page picks it up.

function openRadio(section) {
  state.radio = { section, song: '' };
  $('radio-title').textContent = `${labelOf(section)}: copy a song’s Spotify Radio`;
  $('radio-song').value = section.like?.trim() ?? '';
  $('radio-status').textContent = '';
  $('radio-songs').replaceChildren();
  linkSong();
  $('radio').hidden = false;
  $('radio').scrollIntoView({ block: 'start' });
  $('radio-song').focus({ preventScroll: true });
  if ($('radio-song').value) $('radio-form').requestSubmit(); // she's already named it
}
function linkSong(track) {
  const ok = track?.url?.startsWith('https://open.spotify.com/');
  $('radio-link').href = ok ? track.url : 'https://open.spotify.com/';
  $('radio-link').textContent = ok ? `Open ${track.name} in Spotify` : 'Open Spotify';
}
async function searchSongs(e) {
  e.preventDefault();
  const { radio } = state;
  const button = $('radio-find');
  button.disabled = true;
  radio.song = '';
  linkSong();
  $('radio-songs').replaceChildren();
  $('radio-status').textContent = 'Looking…';
  let note = '';
  try {
    const found = await spotify.findSongs($('radio-song').value.trim());
    if (state.radio !== radio) return;
    $('radio-songs').replaceChildren(...found.map((track) => el('button', { type: 'button', textContent: `${track.name} · ${track.artist}`, ariaPressed: 'false', onclick: (event) => {
      radio.song = track.name;
      for (const b of $('radio-songs').children) b.setAttribute('aria-pressed', b === event.currentTarget);
      linkSong(track);
      $('radio-status').textContent = '';
      $('radio-link').focus();
    } })));
    note = found.length ? 'Choose your song, then follow the steps.' : 'No songs found. Check the spelling, or add the artist.';
  } catch {
    note = 'Couldn’t search Spotify. Find the song in Spotify yourself and follow the steps.';
  } finally {
    button.disabled = false;
  }
  if (state.radio === radio) $('radio-status').textContent = note;
}
function closeRadio() {
  state.radio = null;
  $('radio').hidden = true;
}

/** Back to the section that was waiting: the message at the top may be off the screen. */
/** For work that ends by itself, so it leaves her on another screen if she's gone to one. */
const showSection = (section) => {
  if (document.body.dataset.view === 'class') openSection(section).querySelector('select').focus();
  else openSections.add(section.id);
};

let looking = null;
/** Looks for a playlist made since the list was last read, and gives it to the waiting section. */
function findRadio(asked) {
  looking ??= (async () => {
    const had = new Set(state.playlists.map((p) => p.id));
    const lists = await spotify.myPlaylists();
    if (!state.radio || state.sample) return;
    const { section, song } = state.radio;
    const added = lists.filter((p) => !had.has(p.id));
    const own = added.filter((p) => !p.bySpotify);
    const named = song ? own.filter((p) => hasName(p.name, song)) : [];
    const mine = named.length === 1 ? named : own;
    if (added.length) {
      state.playlists = lists;
      state.tracks.clear();
      if (mine.length === 1) {
        section.playlist = mine[0].id;
        delete section.like;
        delete section.picking;
        if (song) {
          state.radios[mine[0].id] = song;
          localStorage.setItem('pb.radios', JSON.stringify(state.radios));
        }
        delete section.last;
      }
      remember();
      renderSections();
    }
    if (mine.length === 1) {
      closeRadio();
      say(`${labelOf(section)} now uses ${listName(mine[0])}.`);
      showSection(section);
    } else if (mine.length) {
      setSource(section, 'playlist');
      remember();
      renderSections();
      closeRadio();
      say(`Found ${mine.length} new playlists. Choose one for ${labelOf(section)}.`);
      showSection(section);
    } else if (added.length) {
      $('radio-status').textContent = `${added[0].name} still belongs to Spotify, so its songs can’t be read. Copy it into a new playlist of your own (step 2).`;
    } else if (asked) {
      $('radio-status').textContent = 'No new playlist yet. Spotify can take a few seconds, so try again.';
    }
  })().finally(() => { looking = null; });
  return looking;
}

// ---- Copying a past class ----
// She marks where each section starts and the page counts. It all stays in this browser.

// What plays after class. Counted and remembered like the sections, but they don't change the setup.
const EXIT = 'exit';
const EXTRA = 'extra';
const AFTER = { [EXIT]: 'Exit song', [EXTRA]: 'Extra songs' };
const pastLabel = (s) => AFTER[s] ?? labelOf(s);
const savePast = () => { if (!state.sample) localStorage.setItem(keyFor('pb.past'), JSON.stringify([...state.past.classes])); };
const pastTracks = () => (state.sample ? samplePlaylists.find((p) => p.id === state.past.id)?.tracks : state.tracks.get(state.past.id)) ?? [];

function openPast() {
  const { past } = state;
  $('past-list').replaceChildren(el('option', { value: '', textContent: 'Choose a past class' }), ...playlistOptions());
  $('past-list').value = known(past.id) ? past.id : '';
  $('past-title').textContent = state.sample ? 'Copy or edit a past class' : `Copy or edit a past ${typeName()} class`;
  showScreen('past');
  renderCounted();
  if (known(past.id) && !pastTracks().length) choosePast(past.id); // saving a class drops its songs, so they're read again
  else renderPast();
}

async function choosePast(id) {
  const { past } = state;
  past.id = id;
  past.starts = new Map();
  renderPast();
  if (!id) return;
  $('past-sum').textContent = 'Loading songs…';
  try {
    await tracksFor(id);
  } catch (err) {
    if (past.id === id) $('past-sum').textContent = err instanceof TypeError ? "Couldn't reach Spotify. Choose the class again." : err.message;
    return;
  }
  if (past.id !== id) return; // another class was chosen meanwhile
  const kept = [state.marks[id], past.classes.get(id)].find((k) => k?.total === pastTracks().length);
  if (kept) {
    for (const [i, sectionId] of kept.starts) {
      const section = AFTER[sectionId] ? sectionId : state.sections.find((s) => s.id === sectionId);
      if (section) past.starts.set(i, section);
    }
  } else if (pastTracks().length) past.starts.set(0, state.sections[0]);
  renderPast();
}

function renderPast() {
  const { past } = state;
  const tracks = pastTracks();
  // A section can be removed while this is open.
  const order = [...state.sections, EXIT, EXTRA];
  for (const [i, s] of past.starts) if (!order.includes(s)) past.starts.delete(i);
  const rankAt = (i) => order.indexOf(past.starts.get(i));
  const marked = [...past.starts.keys()].sort((a, b) => a - b);
  let at = 0;
  $('past-songs').replaceChildren(...tracks.map((track, i) => {
    // Only sections that fit between the marks above and below, so the order can't get mixed up.
    const above = marked.filter((m) => m < i).map(rankAt).at(-1) ?? -1;
    const below = marked.filter((m) => m > i).map(rankAt)[0] ?? order.length;
    const select = el('select', { ariaLabel: `Section that starts with ${track.name}`, onchange: (e) => {
      if (e.target.value === '') past.starts.delete(i);
      else past.starts.set(i, order[Number(e.target.value)]);
      // The exit is one song, so whatever follows it is extra unless she marks it otherwise.
      if (past.starts.get(i) === EXIT && i + 1 < tracks.length && ![...past.starts.values()].includes(EXTRA)) past.starts.set(i + 1, EXTRA);
      renderPast();
      $('past-songs').children[i].querySelector('select').focus();
    } },
      el('option', { value: '', textContent: '–' }),
      ...order.flatMap((s, rank) => (rank > above && rank < below ? [el('option', { value: rank, textContent: s === EXTRA ? 'Extra songs start' : `${pastLabel(s)} starts` })] : [])));
    select.value = past.starts.has(i) ? rankAt(i) : '';
    const inside = past.starts.has(i) ? rankAt(i) : above;
    const row = songRow(track, at, select);
    const tag = numberTag(inside);
    if (inside < 0 || inside >= state.sections.length) tag.textContent = '';
    row.prepend(tag);
    row.classList.toggle('starts', past.starts.has(i));
    row.querySelector('.song').title = `${track.name}, ${track.artist}`; // long ones are cut short in columns
    at += track.durationMs;
    return row;
  }));
  const parts = splitClass(tracks, past.starts);
  $('past-sum').textContent = parts.map((p) => `${pastLabel(p.section)}: ${showSongs(p.songs)}, ${clock(p.lengthMs)}`).join('\n');
  const missing = (state.playlists.find((p) => p.id === past.id)?.count ?? tracks.length) - tracks.length;
  $('past-missing').textContent = missing > 0 && tracks.length
    ? `${missing} of this playlist’s entries can’t be counted: repeats, podcasts, local files or songs Spotify no longer plays.` : '';
  $('past-edit').disabled = !past.starts.has(0) || !parts.some((p) => !AFTER[p.section]);
  $('past-use').disabled = !parts.some((p) => !AFTER[p.section] && isCounted(p.section));
}

/** Remembers this class's marks and counts, then sets the class setup from every class counted so far. */
function usePast() {
  const { past } = state;
  const tracks = pastTracks();
  const idOf = (s) => (AFTER[s] ? s : s.id);
  const parts = splitClass(tracks, past.starts);
  past.classes.set(past.id, {
    total: tracks.length,
    starts: [...past.starts].map(([i, s]) => [i, idOf(s)]),
    counts: Object.fromEntries(parts.map((p) => [idOf(p.section), p.songs])),
    lengths: Object.fromEntries(parts.map((p) => [idOf(p.section), p.lengthMs])),
  });
  if (state.marks[past.id]) keepMarks(past.id, tracks.length, past.classes.get(past.id).starts);
  recount();
  $('past-list').value = '';
  choosePast('');
  scrollTo(0, 0); // to the message
}

/** Remembers where a saved class's sections start, so it can be edited later. */
function keepMarks(id, total, starts, more = state.marks[id]) {
  delete state.marks[id]; // so the newest is last
  state.marks[id] = { ...more, total, starts };
  if (!state.sample) localStorage.setItem(keyFor('pb.marks'), JSON.stringify(state.marks));
}

/** Opens the class on show in the panel as one to change and save back to the same playlist. */
async function editPast() {
  const { past, sections } = state;
  const { id } = past;
  const { name } = state.playlists.find((p) => p.id === id);
  const status = (text) => { $('past-sum').textContent = text; };
  try {
    status('Opening this class…');
    const entries = state.sample ? null : await spotify.playlistEntries(id);
    const tracks = entries ? spotify.toTracks(entries) : pastTracks();
    if (tracks.map((t) => t.uri).join() !== pastTracks().map((t) => t.uri).join()) {
      state.tracks.set(id, tracks);
      if (past.id === id) await choosePast(id);
      throw new Error(`${name} changed in Spotify, so its songs were loaded again. Check where the sections start, then press Edit this class.`);
    }
    const at = [...past.starts.keys()].sort((a, b) => a - b);
    const parts = at.map((from, i) => ({ section: past.starts.get(from), songs: tracks.slice(from, at[i + 1]) }));
    const after = (what) => parts.filter((p) => p.section === what).flatMap((p) => p.songs);
    const main = parts.filter((p) => !AFTER[p.section]);
    const fadeMs = fadeSeconds() * 1000;
    const lengthsFor = (songs) => {
      const lengthMs = songs.reduce((sum, t) => sum + t.durationMs - fadeMs, 0);
      return { min: Math.max(0, lengthMs - EDIT_ROOM_MS), max: lengthMs + EDIT_ROOM_MS };
    };
    const used = await usedSongs(status);
    const unused = (list) => list.filter((t) => !used.has(t));
    // Songs to swap in: her playlists, or with none chosen, new ones by the artists in this class.
    const own = [];
    for (const { section } of main) own.push(known(section.playlist) ? unused(cleanOf(await tracksFor(section.playlist))) : undefined);
    if (!own.some(Boolean) && !state.sample) {
      const old = await readOld(status);
      const wanted = main.map(({ songs }) => ({ ...lengthsFor(songs), songs: songs.length, ideas: [], artists: shuffle([...new Set(songs.map((t) => t.artists[0]).filter(Boolean))]) }));
      const found = await findNew(wanted, new Used([...old.flatMap((c) => c.tracks), ...tracks]), searchNew, { onSection: (i) => status(`Finding songs to swap into ${labelOf(main[i].section)}…`) });
      found.forEach((f, i) => { own[i] = f.pool; });
    }
    await saving;
    if (state.sections !== sections || past.id !== id || document.body.dataset.view !== 'past') return; // something else was opened meanwhile
    const pools = fillPools(own);
    const setup = main.map(({ section, songs }, i) => ({
      id: section.id, name: labelOf(section), picks: new Map(), vibe: state.marks[id]?.vibes?.[section.id] ?? '',
      targetMs: { ...lengthsFor(songs), timed: true, count: { min: songs.length, max: songs.length } },
      pool: [...new Map([...songs, ...pools[i]].map((t) => [t.uri, t])).values()],
    }));
    const plan = main.map((p) => p.songs);
    const exitSongs = after(EXIT);
    const spare = after(EXTRA);
    const { totalMs } = measure(plan, setup.map((s) => s.targetMs), fadeMs, 0);
    const lastPool = setup.at(-1).pool;
    const exit = { on: exitSongs.length > 0, pool: known(state.exit.playlist) ? unused(cleanOf(await tracksFor(state.exit.playlist))) : lastPool };
    const extra = { songs: spare.length, ...(known(state.extra.playlist) && { pool: unused(cleanOf(await tracksFor(state.extra.playlist))) }) };
    const held = entries?.map((e) => e?.item?.uri) ?? [];
    state.editing = { id, name, seen: [held], partial: Boolean(entries) && (held.length !== tracks.length || held.length > spotify.REPLACE_MOST) };
    for (const kind of ['locked', 'removed', 'swapped']) state[kind].clear();
    Object.assign(state, { undo: [], result: null, newSongs: false, asked: '' });
    const fit = fitClass(setup.map((s, i) => ({ ...s, locked: plan[i].map((track, index) => ({ track, index })) })), { fadeMs, classMs: totalMs, exclude: new Set() });
    state.result = { overflow: exitSongs, extras: spare.map((track) => ({ track })) };
    setResult({ ...fit, plan }, { setup, fadeMs, mixed: isMix(), classMs: totalMs, exit, extra, opened: true });
    showScreen('class');
    $('name').value = `${name.slice(0, 92)}, edited`;
    $('result-from').textContent = state.editing.partial ? 'This playlist also has repeats, podcasts, local files or songs Spotify no longer plays, or is over 100 songs. Updating it here would lose some, so save your changes as a new playlist.' : '';
    $('result-said').textContent = `Editing ${name}.`;
    showResultBox(true);
    showResult();
  } finally {
    if (past.id === id && !$('past').hidden) renderPast();
  }
}

/**
 * Gives sections of several songs the time they took in past classes, marked `fromPast`. A time she typed
 * is left alone, and so is a section of one song: its time would only rule out songs.
 */
function learnTimes() {
  const ids = new Set(state.sections.map((s) => s.id));
  const classes = [...state.past.classes.values()].filter((c) => c.lengths)
    .map((c) => Object.fromEntries(Object.entries(c.lengths).filter(([id]) => ids.has(id))));
  const typed = state.sections.filter((s) => isTimed(s) && !s.fromPast);
  const learn = state.sections.filter((s) => !typed.includes(s) && mostSongs(s) > 1);
  const middle = (s) => (((s.minutes || 0) + (isRange(s) ? s.max : s.minutes || 0)) / 2) * MIN;
  const times = timesFromPast(classes, learn.map((s) => s.id), Object.fromEntries(typed.map((s) => [s.id, middle(s)])), (classMinutes() || 50) * MIN);
  for (const s of state.sections) {
    const time = learn.includes(s) && times[s.id];
    if (time) Object.assign(s, { minutes: time.min / MIN, max: time.max / MIN, fromPast: true });
    else if (s.fromPast) for (const key of ['minutes', 'max', 'fromPast']) delete s[key];
  }
}

/** One number where the classes agree, else the range they cover. */
function recount() {
  const { classes } = state.past;
  const changed = [];
  for (const s of state.sections.filter(isCounted)) {
    const songs = [...classes.values()].flatMap((c) => c.counts[s.id] ?? []);
    if (!songs.length) continue;
    s.songs = Math.min(...songs);
    s.maxSongs = Math.max(...songs) > s.songs ? Math.max(...songs) : undefined;
    changed.push(s);
  }
  learnTimes();
  savePast();
  remember();
  renderSections();
  renderCounted();
  say(classes.size ? `Set from ${classes.size} class${classes.size === 1 ? '' : 'es'}: ${changed.map((s) => `${labelOf(s)} ${sectionTime(s)}`).join('; ')}.`
    : 'No classes counted now. Your setup keeps its last song counts.');
}

function renderCounted() {
  const { classes } = state.past;
  $('past-counted').hidden = !classes.size;
  $('past-classes').replaceChildren(...[...classes].map(([id, { counts, lengths }]) => {
    const name = id === EARLIER ? 'Counts already in your setup' : state.playlists.find((p) => p.id === id)?.name ?? 'A playlist that’s no longer in your list';
    const parts = [...state.sections.map((s) => [s.id, labelOf(s)]), ...Object.entries(AFTER)].filter(([key]) => counts[key])
      .map(([key, label]) => `${label} ${[].concat(counts[key]).join('–')}${lengths ? ` (${clock(lengths[key])})` : ''}`);
    const note = lengths ? '' : id === EARLIER ? '. Songs only.' : '. Songs only: choose this class again to add its minutes.';
    return el('li', {},
      el('span', { className: 'song' }, name, el('small', { textContent: parts.join(', ') + note })),
      el('button', { className: 'quiet', textContent: 'Remove', ariaLabel: `Remove ${name}`, onclick: () => { classes.delete(id); recount(); $('past-title').focus(); } }));
  }));
}

// ---- Timing a mixed playlist ----
// Spotify shortens songs when Mix is on but doesn't tell apps by how much, so she types what it shows.

/** Playlist id -> { times: { song uri: { ms, by } }, end: uri of the last song in class }. The same for every class type. */
const saveMix = () => { if (!state.sample) localStorage.setItem('pb.mix', JSON.stringify(state.mix.saved)); };
const mixTimes = () => (state.mix.saved[state.mix.id] ??= { times: {}, end: '' });
/** Where a playlist's sections start, from saving it here or counting it, if it still has as many songs. */
const marksFor = (id, tracks) => [state.marks[id], state.past.classes.get(id)].find((k) => k?.total === tracks.length)?.starts ?? [];
/** The song before the exit song, or extra ones, where that's marked. Going by time alone would count the exit song when class runs short. */
function lastMarked() {
  const { id, tracks } = state.mix;
  const after = marksFor(id, tracks).filter(([, section]) => AFTER[section]).map(([i]) => i);
  return after.length ? tracks[Math.min(...after) - 1]?.uri ?? '' : '';
}
/** The last song in class: the one she chose, else where the exit song says class ends. '' goes by time. */
const mixEnd = () => {
  const { end } = mixTimes();
  return state.mix.tracks.some((t) => t.uri === end) ? end : lastMarked();
};

function openMix() {
  const { mix } = state;
  $('mix-list').replaceChildren(el('option', { value: '', textContent: 'Choose a playlist' }), ...playlistOptions());
  $('mix-list').value = known(mix.id) ? mix.id : '';
  showScreen('mix');
  chooseMix($('mix-list').value);
}

/** Always reads the playlist again: she'll have been changing its order in Spotify. */
async function chooseMix(id) {
  const { mix } = state;
  stopWatching();
  const order = (tracks) => tracks.map((t) => t.uri).join();
  const undoable = mix.id === id && !$('mix-undo').hidden && order(mix.tracks); // a swap can be undone while it's still how she left it
  mix.id = id;
  mix.tracks = [];
  $('mix-undo').hidden = true;
  renderMix();
  if (!id) return;
  $('mix-status').textContent = 'Loading songs…';
  state.tracks.delete(id);
  try {
    const tracks = await tracksFor(id);
    if (state.mix !== mix || mix.id !== id) return; // another playlist was chosen meanwhile
    mix.tracks = tracks;
    renderMix();
    if (undoable) $('mix-undo').hidden = order(tracks) !== undoable;
    if (!tracks.length) $('mix-status').textContent = 'This playlist has no songs that can be timed.';
  } catch (err) {
    if (state.mix === mix && mix.id === id) $('mix-status').textContent = err instanceof TypeError ? "Couldn't reach Spotify. Check your internet connection and reload the songs." : err.message;
  }
}

function renderMix() {
  const { mix } = state;
  const { tracks } = mix;
  $('mix-status').textContent = '';
  closeFix();
  $('mix-body').hidden = !tracks.length;
  $('mix-read').hidden = !tracks.length || state.sample;
  $('mix-reload').hidden = !mix.id || state.sample;
  $('mix-clear').hidden = !tracks.length;
  if (!tracks.length) return;
  const { times, end } = mixTimes();
  $('mix-songs').replaceChildren(...tracks.map((track, i) => {
    const input = el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: 5, placeholder: clock(track.durationMs), value: times[track.uri] ? clock(times[track.uri].ms) : '', ariaLabel: `Time ${track.name} plays for` });
    const keep = () => {
      const ms = parsePlayed(input.value);
      if (ms) times[track.uri] = { ms, by: neighbours(tracks, i) };
      else delete times[track.uri];
      saveMix();
      showMix();
    };
    input.oninput = keep;
    input.onfocus = () => input.select();
    input.onblur = () => { if (times[track.uri]) input.value = clock(times[track.uri].ms); };
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      keep(); // Enter on a time that needed checking says it's still right
      if (!input.classList.contains('bad')) $('mix-songs').children[i + 1]?.querySelector('input').focus();
    };
    const row = songRow(track, 0, input);
    row.querySelector('.song').append(el('small', { className: 'off' }));
    return row;
  }));
  $('mix-end').replaceChildren(el('option', { value: '' }), ...tracks.map((t, i) => el('option', { value: t.uri, textContent: `${i + 1}. ${t.name}` })));
  $('mix-end').value = end;
  if ($('mix-end').selectedIndex < 0) $('mix-end').value = '';
  const missing = (state.playlists.find((p) => p.id === mix.id)?.count ?? tracks.length) - tracks.length;
  $('mix-missing').textContent = missing > 0
    ? `${missing} of this playlist’s entries aren’t in the total: repeats, podcasts, local files or songs Spotify no longer plays.` : '';
  showMix();
}

/** Updates the times and total in place, so typing isn't interrupted. */
function showMix() {
  const { tracks } = state.mix;
  if (!tracks.length) return;
  const { times } = mixTimes();
  const mixed = timeMix(tracks, times, classMinutes() * MIN, mixEnd());
  if (mixed.guessed && mixTimes().cutMs !== mixed.cutMs) {
    mixTimes().cutMs = mixed.cutMs;
    saveMix();
    loadCut();
    renderFade();
  }
  let unread = 0;
  [...$('mix-songs').children].forEach((row, i) => {
    const { startMs, playedMs, timed, moved, long } = mixed.rows[i];
    const input = row.querySelector('input');
    const bad = Boolean(input.value.trim()) && !parsePlayed(input.value);
    if (bad && i <= mixed.end) unread++;
    if (!timed) input.placeholder = clock(playedMs);
    input.classList.toggle('bad', bad);
    input.setAttribute('aria-invalid', bad);
    row.querySelector('.time').textContent = clock(startMs);
    row.querySelector('.song small.off').textContent = bad ? 'Type a time like 2:58'
      : moved ? 'The songs around it changed. Check its time, then press Enter.'
      : long ? 'Longer than the whole song. Is that right?' : '';
    row.classList.toggle('after', i > mixed.end);
  });
  $('mix-end').options[0].textContent = lastMarked() ? `the song before the exit song (${tracks.find((t) => t.uri === lastMarked()).name})`
    : `the song nearest ${classMinutes()} min (${tracks[timeMix(tracks, times, classMinutes() * MIN).end].name})`;
  $('mix-total').textContent = `${mixed.guessed && mixed.untimed ? 'About ' : ''}${clock(mixed.totalMs)}, ${offBy(mixed.offMs)}`;
  const songs = (n) => `${n} song${n === 1 ? '' : 's'}`;
  $('mix-note').textContent = [
    `${songs(mixed.end + 1)} in class`,
    mixed.untimed ? `${mixed.untimed} ${mixed.guessed ? 'estimated from the times so far' : 'still at full length'}` : 'all timed',
    mixed.moved + mixed.long + unread && `${mixed.moved + mixed.long + unread} to check`,
  ].filter(Boolean).join(', ');
  // Swapping needs to know what Mix takes, so not before a few times are in.
  $('mix-fix').hidden = state.sample || !(mixed.guessed || !mixed.untimed) || Boolean(unread) || Math.abs(mixed.offMs) < FIX_FROM_MS;
  $('mix-plan').hidden = !mixed.guessed || isMix();
  $('mix-plan').textContent = `Plan classes for Mix (${Math.round(mixed.cutMs / 1000)} seconds off each song)`;
  if (fixing && fixing.offMs !== mixed.offMs) closeFix(); // a time changed, so the swaps on offer are out of date
}

const FIX_FROM_MS = 5000; // a mixed class this near is as good as on time, since Spotify shows whole seconds
let fixing = null; // { offMs }: the miss the swaps on show are for
function closeFix() {
  fixing = null;
  $('mix-swaps').replaceChildren();
  $('mix-fix-status').textContent = '';
}

/** The songs that could stand in for each song of the mixed playlist: its section's playlist if that's known, else her playlists', else others by the same artists. Never one she's used in the playlists ticked not to repeat. */
async function fixPools(status) {
  const { id, tracks } = state.mix;
  const starts = new Map(marksFor(id, tracks));
  let section;
  const sectionAt = tracks.map((_, i) => {
    section = starts.has(i) ? state.sections.find((s) => s.id === starts.get(i)) : section;
    return section;
  });
  const lists = new Map();
  const used = await usedSongs(status);
  for (const s of state.sections) if (known(s.playlist)) lists.set(s, cleanOf(await tracksFor(s.playlist)).filter((t) => !used.has(t)));
  let shared = [...lists.values()].flat();
  if (!shared.length) {
    const old = await readOld(status);
    status('Finding songs by the same artists…');
    const artists = shuffle([...new Set(tracks.map((t) => t.artists[0]).filter(Boolean))]);
    const [found] = await findNew([{ min: 0, max: classMinutes() * MIN, songs: 0, ideas: [], artists }], new Used([...old.flatMap((c) => c.tracks), ...tracks]), searchNew);
    shared = found.pool;
  }
  return (i) => {
    const s = sectionAt[i];
    const pool = lists.get(s) ?? shared;
    // The only song in a timed section has to be the right length by itself.
    if (!s || !isTimed(s) || sectionAt.filter((x) => x === s).length > 1) return pool;
    return pool.filter((t) => t.durationMs >= (s.minutes ?? 0) * MIN && t.durationMs <= (isRange(s) ? longestTime(s) : s.minutes + 0.5) * MIN);
  };
}

async function findFix() {
  const { mix } = state;
  const { id, tracks } = mix;
  const status = (text) => { $('mix-fix-status').textContent = text; };
  closeFix();
  status('Looking for songs…');
  try {
    const poolAt = await fixPools(status);
    if (state.mix !== mix || mix.id !== id || mix.tracks !== tracks) return;
    const mixed = timeMix(tracks, mixTimes().times, classMinutes() * MIN, mixEnd());
    const options = swapsToFit(tracks, mixed, poolAt);
    status(options.length ? `Class is ${offBy(mixed.offMs)}. Each of these swaps one song in Spotify and leaves the rest of the playlist as it is. Times are estimates until you read them again.${Math.abs(options[0].offMs) >= FIX_FROM_MS ? ' One swap isn’t enough, so make one and look again.' : ''}`
      : 'No single swap gets closer. Add songs of other lengths to your playlists, untick a playlist under “Don’t repeat songs from”, or choose a different song for class to end after.');
    fixing = { offMs: mixed.offMs };
    $('mix-swaps').replaceChildren(...options.map(({ index, track, offMs, totalMs }) => el('li', {},
      el('span', { className: 'song' }, nameLink(track), el('small', { textContent: `${track.artist} · ${clock(track.durationMs)}, instead of ${tracks[index].name} (${clock(tracks[index].durationMs)})` }), el('small', { textContent: `About ${clock(totalMs)}, ${offBy(offMs)}` })),
      el('button', { textContent: 'Swap', ariaLabel: `Swap ${tracks[index].name} for ${track.name} in Spotify`, onclick: (e) => busy(e.currentTarget, 'Swapping…', () => useFix(tracks[index], track, tracks[mixed.end])) }))));
  } catch (err) {
    status('');
    throw err;
  }
}

/** Swaps one song in the mixed playlist itself. `undoing` is { time }, what the song coming back had, if it had one. */
async function useFix(old, track, last, undoing) {
  const { mix } = state;
  const { id } = mix;
  if (watching) stopWatching();
  try {
    await spotify.swapTrack(id, old.uri, track.uri, mix.tracks.map((t) => t.uri));
  } finally {
    state.tracks.delete(id);
  }
  const saved = mixTimes();
  const was = saved.times[old.uri];
  delete saved.times[old.uri];
  if (undoing?.time) saved.times[track.uri] = undoing.time;
  // Class still ends in the same place, whichever song is there now.
  saved.end = last.uri === old.uri ? track.uri : last.uri;
  mix.tracks = mix.tracks.map((t) => (t === old ? track : t));
  saveMix();
  renderMix();
  $('mix-status').textContent = undoing ? `${track.name} is back.` : `Swapped ${old.name} for ${track.name} in Spotify. Listen to the changes into and out of it, then read the times again.`;
  $('mix-undo').hidden = Boolean(undoing);
  $('mix-undo').textContent = `Undo: bring back ${old.name}`;
  $('mix-undo').onclick = () => busy($('mix-undo'), 'Undoing…', () => useFix(track, old, last.uri === old.uri ? track : last, { time: was }));
  $('mix-status').scrollIntoView({ block: 'nearest' });
}

const canWatch = Boolean(navigator.mediaDevices?.getDisplayMedia);
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Reads the playlist's order again if it can, since times are matched to songs in order. */
async function freshMix() {
  const { mix } = state;
  const { id } = mix;
  state.tracks.delete(id);
  const tracks = await tracksFor(id);
  if (state.mix === mix && mix.id === id) mix.tracks = tracks;
  return { mix, id, tracks: mix.tracks, reads: new Map() };
}
const stillOn = ({ mix, id }) => state.mix === mix && mix.id === id;

/** Keeps the times seen in one picture. When a song is read more than once, the reading seen most wins. */
function keepRead({ tracks, reads }, got) {
  const { times } = mixTimes();
  for (const [uri, ms] of got) {
    const seen = reads.get(uri) ?? new Map();
    reads.set(uri, seen.set(ms, (seen.get(ms) ?? 0) + 1));
    const [best] = [...seen].sort((a, b) => b[1] - a[1])[0];
    times[uri] = { ms: best, by: neighbours(tracks, tracks.findIndex((t) => t.uri === uri)) };
  }
  saveMix();
  renderMix();
}

/** Whether every time read so far is the whole song's, so Mix hasn't shortened any. A few songs, since one can be cut by under a second. */
const allFull = ({ tracks, reads }) => reads.size > 2
  && [...reads.keys()].every((uri) => Math.abs(mixTimes().times[uri].ms - tracks.find((t) => t.uri === uri).durationMs) <= 1000);

function readSummary(run, sharing) {
  const { tracks, reads } = run;
  const { times } = mixTimes();
  const missed = tracks.filter((t) => !times[t.uri]);
  if (!reads.size) return 'No times found. Show the playlist’s song list with its times, big enough to read, and try again.';
  // The rest doesn't matter until Mix is on: every time will change.
  if (allFull(run)) return `Mix looks off. The ${showSongs(reads.size)} read show their full lengths, so this total leaves out your transitions. Turn Mix on for this playlist in Spotify, then ${sharing ? 'press Read times from Spotify again' : 'add new screenshots'}.`;
  if (!missed.length) return `Read ${showSongs(reads.size)}. All ${tracks.length} have times now.`;
  return `${tracks.length - missed.length} of ${tracks.length} songs have times. Still needed: ${missed.slice(0, 4).map((t) => t.name).join(', ')}${missed.length > 4 ? ` and ${missed.length - 4} more` : ''}. Type them in the list below, or ${sharing ? 'press Read times from Spotify again' : 'add a screenshot that shows them'}.`;
}

async function readShots(files) {
  const pictures = [...files].filter((f) => f.type.startsWith('image/'));
  if (!pictures.length || state.sample || !state.mix.tracks.length || watching) return;
  $('mix-shots').disabled = $('mix-watch').disabled = true;
  try {
    const run = await freshMix();
    for (const [i, file] of pictures.entries()) {
      $('mix-status').textContent = `Reading picture ${i + 1} of ${pictures.length}…`;
      const picture = await createImageBitmap(file);
      const got = await readTimes(picture, picture.width, picture.height, run.tracks);
      if (!stillOn(run)) return;
      keepRead(run, got);
    }
    $('mix-status').textContent = readSummary(run);
  } catch (err) {
    console.error(err);
    $('mix-status').textContent = 'Something went wrong reading that picture. Reload this page and try again.';
  } finally {
    $('mix-shots').disabled = $('mix-watch').disabled = false;
  }
}

let watching = null; // the shared Spotify window while its times are being read
function stopWatching() {
  watching?.getTracks().forEach((t) => t.stop());
  watching = null;
  $('mix-watch').textContent = 'Read times from Spotify';
}

/** Two soft notes for when every song is read, since Spotify is in front by then. Made on a click, or browsers keep it silent. */
function chime() {
  const audio = new AudioContext();
  return () => [660, 880].forEach((pitch, i) => {
    const at = audio.currentTime + i * 0.18;
    const note = new OscillatorNode(audio, { frequency: pitch });
    const volume = new GainNode(audio, { gain: 0 });
    volume.gain.setValueAtTime(0.15, at);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    note.connect(volume).connect(audio.destination);
    note.start(at);
    note.stop(at + 0.5);
  });
}

/** Reads the times as she scrolls through the playlist in a window she shares, until every song has been seen. */
async function watchSpotify() {
  if (watching) return stopWatching();
  let stream;
  const done = chime();
  try {
    // Offers windows first, not the whole screen, and brings Spotify to the front once it's chosen.
    const controller = window.CaptureController && new CaptureController();
    controller?.setFocusBehavior?.('focus-captured-surface');
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'window' }, audio: false, monitorTypeSurfaces: 'exclude', ...(controller && { controller }) });
  } catch {
    $('mix-status').textContent = 'No window was shared. Press Read times from Spotify again and choose the Spotify window.';
    return;
  }
  watching = stream;
  $('mix-watch').textContent = 'Stop reading';
  const title = document.title;
  let run;
  try {
    const video = el('video', { srcObject: stream, muted: true });
    await video.play();
    run = await freshMix();
    while (watching === stream && stream.active && stillOn(run) && run.reads.size < run.tracks.length) {
      const got = await readTimes(video, video.videoWidth, video.videoHeight, run.tracks);
      if (watching !== stream || !stillOn(run)) break;
      keepRead(run, got);
      const count = `${run.reads.size} of ${run.tracks.length}`;
      const left = run.tracks.filter((t) => !run.reads.has(t.uri)).map((t) => t.name);
      $('mix-status').textContent = `Read ${count} songs. ${allFull(run) ? 'They show their full lengths, so Mix looks off. Turn it on for this playlist in Spotify.'
        : run.reads.size && left.length <= 4 ? `Still needed: ${left.join(', ')}. Scroll to them and pause, or press Stop reading and type them.` : 'Scroll slowly through the playlist in Spotify.'}`;
      document.title = allFull(run) ? 'Mix looks off' : `${count} read`; // seen on the browser's tab while Spotify is in front
      await pause(300);
    }
    if (stillOn(run)) {
      $('mix-status').textContent = readSummary(run, true);
      if (run.reads.size === run.tracks.length) done();
    }
  } catch (err) {
    console.error(err);
    $('mix-status').textContent = 'Something went wrong reading the times. Reload this page and try again.';
  } finally {
    document.title = title;
    if (watching === stream) stopWatching();
    else stream.getTracks().forEach((t) => t.stop());
  }
}

function clearMix() {
  const name = state.playlists.find((p) => p.id === state.mix.id)?.name;
  if (!confirm(`Clear the times you typed for ${name}? This can’t be undone.`)) return;
  delete state.mix.saved[state.mix.id];
  saveMix();
  loadCut();
  renderFade();
  renderMix();
}

// ---- Building ----

async function tracksFor(id) {
  if (state.sample) return samplePlaylists.find((p) => p.id === id).tracks;
  if (!state.tracks.has(id)) state.tracks.set(id, await spotify.playlistTracks(id));
  return state.tracks.get(id);
}

/** Leaves out songs marked explicit, if she's asked for that. One she chose herself, `keep`, stays. */
const cleanOf = (tracks, ...keep) => ($('clean').checked ? tracks.filter((t) => !t.explicit || keep.includes(t.uri)) : tracks);
const searchNew = async (text) => cleanOf(await spotify.findSongs(text, SEARCH_MOST));

/** Stops a build while a section on Playlist has none picked. */
function needPlaylists() {
  const i = state.sections.findIndex((s) => sourceKind(s) === 'playlist' && !known(s.playlist));
  if (i < 0) return;
  openSection(state.sections[i]).querySelector('select').focus();
  throw new Error(`Choose a playlist for ${labelOf(state.sections[i])}, or choose something else for it.`);
}

/** Everything on the page that a build depends on. A class of `allNew` songs doesn't use the playlists or songs chosen. */
function setupKey(allNew) {
  const { sections, exit, extra } = state;
  return JSON.stringify([classMinutes(), fadeSeconds(), ...(isMix() ? ['mix'] : []), ...($('clean').checked ? ['clean'] : []), extra.on && extra.songs,
    sections.map((s) => [labelOf(s), s.minutes, s.max === s.minutes ? null : s.max, s.songs, s.maxSongs === s.songs ? null : s.maxSongs, vibeOf(s), ...(allNew ? [] : [s.playlist, s.like?.trim(), s.last])]),
    ...(allNew ? [] : [exit.playlist, exit.song, extra.on && extra.playlist])]);
}
/** Says so when the class on show isn't the one the setup would build now. Changing the setup back clears it. */
function renderStale() {
  const { result, sample } = state;
  if (!result) return;
  const { editing } = state;
  const stale = !result.opened && result.made !== setupKey(result.allNew);
  $('stale').hidden = !stale;
  $('save-go').textContent = editing ? 'Update playlist' : stale && !sample ? 'Save the older class' : 'Save to Spotify';
  $('save-go').classList.toggle('primary', !$('saved').textContent && !stale); // otherwise Open in Spotify or Build again is the next thing
  $('save-go').hidden = Boolean(editing?.partial);
  $('save-new').hidden = !editing;
  $('name-label').textContent = editing ? 'Name, if you save a new one' : 'Playlist name';
}

function showResultBox(on) {
  $('result').hidden = !on;
  $('empty').hidden = on;
  document.body.classList.toggle('built', on);
}
/** Shows a newly made class from its top. */
function showResult() {
  $('result').classList.add('arrive');
  Promise.allSettled($('timeline').getAnimations({ subtree: true }).map((a) => a.finished)).then(() => $('result').classList.remove('arrive'));
  showStep('class', true);
  $('class').scrollTop = 0;
  if (document.body.dataset.view === 'class') $('result-title').focus({ preventScroll: true });
  else say('Your class is built. It’s in Build a class.');
}

/** The songs she locked in the class on show, until it's saved: songs aren't repeated, so a saved class keeps its own. One a section is set to end on comes from the setup instead. */
const lockedNow = () => (state.result && !state.editing ? state.result.plan.flatMap((tracks, i) => {
  const { setup } = state.result;
  const { id, name, last, picks } = setup[i];
  // A song shared from another section is that one's suggestion, so its place in the order there means nothing here.
  const shared = (uri) => { const idea = setup.map((s) => s.picks.get(uri)?.idea).find(Boolean); return idea && { idea }; };
  return tracks.map((track, index) => ({ id, section: name, index, track, pick: picks.get(track.uri) ?? shared(track.uri) })).filter(({ track }) => isLocked(track) && track.uri !== last?.uri);
}) : []);
const lockNote = ({ kept, lost }) => [
  kept.length && `Kept your ${kept.length === 1 ? 'locked song' : `${kept.length} locked songs`}.`,
  ...lost.map(({ track, section, why }) => `${track.name} couldn’t stay: ${{ section: `${section} was removed`, taken: 'it’s chosen somewhere else in class', room: `it doesn’t fit in ${section} now` }[why]}.`),
].filter(Boolean).join(' ');

/**
 * `found` (section -> songs) has the new songs found for sections that aren't on a playlist. With `allNew`, that's every section
 * and nothing comes from her playlists. `picks` (section -> uri -> { at, idea }) says which of the AI model's suggestions led to them.
 */
async function build(found = new Map(), { asked = '', picks = new Map(), allNew = false, made = setupKey(allNew) } = {}) {
  needSetup();
  if (!allNew) needPlaylists();
  if (!found.size && !state.sections.some((s) => known(s.playlist))) throw new Error('Choose Radio or Playlist for at least one section.');
  if (state.extra.on && !(state.extra.songs >= 1 && state.extra.songs <= 20)) throw new Error('Choose from 1 to 20 extra songs.');
  const { sections } = state;
  const setup = [];
  const ms = (minutes) => Math.round(minutes * MIN);
  const classMs = ms(classMinutes());
  const used = allNew ? new Used() : await usedSongs((text) => { $('fresh-status').textContent = text; }).finally(() => { $('fresh-status').textContent = ''; });
  const skipped = new Map();
  // A song she chose by name is used even if she's had it before.
  const unused = (tracks, chosen) => tracks.filter((t) => t.uri === chosen || !used.has(t) || !skipped.set(t.uri, t));
  const own = [];
  const skips = []; // how many songs each section's own playlist lost
  for (const s of sections) {
    const all = known(s.playlist) && !found.has(s) ? cleanOf(await tracksFor(s.playlist), s.last) : undefined;
    own.push(found.get(s) ?? (all && unused(all, s.last)));
    skips.push(all && all.length - own.at(-1).length);
  }
  // A section left to the others gets songs found for it, and any from their playlists too.
  const listed = allNew ? [] : own.filter((_, i) => known(sections[i].playlist)).flat();
  for (const [i, s] of sections.entries()) if (found.has(s) && !hasLike(s) && !vibeOf(s)) own[i] = [...new Map([...own[i], ...listed].map((t) => [t.uri, t])).values()];
  const pools = fillPools(own);
  for (const [i, s] of sections.entries()) {
    const pool = pools[i];
    const count = isCounted(s) && { count: { min: s.songs, max: mostSongs(s) } };
    const targetMs = count || isRange(s)
      ? { min: ms(s.minutes ?? 0), max: isTimed(s) ? ms(longestTime(s)) : classMs, timed: isTimed(s), ...count }
      : ms(s.minutes);
    const mine = picks.get(s) ?? new Map();
    setup.push({ id: s.id, name: labelOf(s), vibe: sourceKind(s) === 'playlist' ? undefined : vibeOf(s), targetMs, pool, skipped: skips[i] ?? (found.has(s) ? 0 : skipped.size), picks: mine, order: vibeOf(s) ? new Map([...mine].map(([uri, { at }]) => [uri, at])) : undefined, last: !allNew && known(s.playlist) && mostSongs(s) > 1 ? pool.find((t) => t.uri === s.last) : undefined });
  }
  const ownExit = !allNew && $('overflow').checked && known(state.exit.playlist);
  const exit = { pool: ownExit ? unused(cleanOf(await tracksFor(state.exit.playlist), state.exit.song), state.exit.song) : setup.at(-1).pool };
  exit.song = ownExit ? exit.pool.find((t) => t.uri === state.exit.song) : undefined;
  const extra = { songs: state.extra.on ? state.extra.songs : 0 };
  if (!allNew && extra.songs && known(state.extra.playlist)) extra.pool = unused(cleanOf(await tracksFor(state.extra.playlist)));
  await saving;
  if (state.sections !== sections) return; // another class type was opened meanwhile
  const pinned = [...setup.map((s) => s.last), exit.song].filter(Boolean);
  const twice = pinned.find((t, i) => pinned.findIndex((o) => o.uri === t.uri) < i);
  if (twice) throw new Error(`${twice.name} is chosen in two places. Pick a different song for one of them.`);
  const fadeMs = fadeSeconds() * 1000;
  const locks = keepLocked(lockedNow(), setup, { fadeMs, classMs, taken: new Set(pinned.map((t) => t.uri)) });
  const said = lockNote(locks) || (state.editing && state.locked.size ? 'This is a new class, so songs locked in the last one weren’t carried over.' : '');
  keepForRebuild();
  state.editing = null;
  state.locked.clear();
  state.removed.clear();
  state.cuts = [];
  $('sections').querySelector('.cut')?.remove();
  state.swapped.clear();
  state.result = null;
  state.newSongs = found.size > 0;
  state.asked = asked;
  for (const t of setup.map((s) => s.last).filter(Boolean)) state.locked.add(t.uri);
  for (const { id, track, pick } of locks.kept) {
    state.locked.add(track.uri);
    if (!pick) continue;
    // Still one of the AI model's suggestions, though this time it may not have made it.
    const s = setup.find((x) => x.id === id);
    s.picks = new Map([...s.picks, [track.uri, pick]]);
    if (pick.at !== undefined) s.order?.set(track.uri, pick.at);
  }
  const first = setup.map((s) => ({ ...s, locked: [...locks.kept.filter((l) => l.id === s.id), ...(s.last ? [{ index: Infinity, track: s.last }] : [])] }));
  setResult(fitClass(first, { fadeMs, classMs, exclude: new Set(exit.song && [exit.song.uri]) }), { setup, fadeMs, mixed: isMix(), classMs, exit, extra, made, allNew });
  if ($('clean').checked && !state.sample && state.result.plan.flat().some((t) => t.explicit === undefined)) say('Spotify didn’t say whether some of these songs are explicit, so check them yourself.', true);
  $('name').value = `${state.sample ? '' : `${typeName()} `}${classMinutes()} min class, ${today()}`;
  $('result-from').textContent = skipped.size ? `Skipped ${showSongs(skipped.size)} you’ve used before.` : '';
  $('result-said').textContent = said;
  showResultBox(true);
  showResult();
}

// ---- A class of new songs ----
// Song ideas for a style, or for songs like one she names, come from the household server, which is sent only what she typed: Spotify doesn't
// allow its songs or playlists to be put into an AI model. Everything else happens here.

/** The playlists whose songs aren't repeated: classes she's saved here or counted, and ones named for this type, unless she says otherwise. */
const isTicked = (p) => state.fresh.ticked[p.id] ?? (Boolean(state.marks[p.id]) || state.past.classes.has(p.id) || hasName(p.name, typeName()));
/** The playlists this setup picks from. Ticked or not, their songs can be used, or there'd be nothing to pick. */
const sources = () => new Set([...state.sections.map((s) => s.playlist), $('overflow').checked && state.exit.playlist, state.extra.on && state.extra.playlist].filter(Boolean));
const oldPlaylists = () => state.playlists.filter((p) => !p.bySpotify);
const saveFresh = () => { renderRules(); localStorage.setItem(keyFor('pb.fresh'), JSON.stringify(state.fresh)); };

/** Those playlists as classes: [{ tracks, starts }] (see artistsFrom). */
async function readOld(status, skip = new Set()) {
  const old = oldPlaylists().filter((p) => isTicked(p) && !skip.has(p.id));
  if (old.length) status('Reading your playlists…');
  const classes = [];
  for (const p of old) {
    const tracks = await tracksFor(p.id).catch((err) => {
      if (err.status !== 403 && err.status !== 404) throw err;
      throw new Error(`Spotify won’t share the songs in ${listName(p)}, so they can’t be checked for repeats. Untick it, or copy it into a playlist you own.`);
    });
    const kept = state.past.classes.get(p.id);
    classes.push({ tracks, starts: kept?.total === tracks.length ? kept.starts : [] });
  }
  return classes;
}

/** The songs in those playlists, except the ones this setup picks from. */
async function usedSongs(status) {
  return new Used(state.sample ? [] : (await readOld(status, sources())).flatMap((c) => c.tracks));
}

function openFresh() {
  $('fresh').hidden = false;
  renderFresh();
  $('fresh').scrollIntoView({ block: 'start' });
  $('fresh-title').focus({ preventScroll: true });
}
function renderFresh() {
  $('fresh-old').hidden = state.sample;
  $('fresh-style').value = state.fresh.style;
  renderOld();
}
let oldShown = '';
/** The playlists not to repeat. Does nothing if none of it changed, unless `again`. */
function renderOld(again = true) {
  const picked = sources();
  const key = [...picked].join();
  if (!again && key === oldShown) return;
  oldShown = key;
  const lists = oldPlaylists();
  const count = () => { $('fresh-count').textContent = `Don’t repeat songs from: ${lists.filter((p) => isTicked(p) && !picked.has(p.id)).length} of ${lists.length} playlists`; };
  $('fresh-lists').replaceChildren(...lists.map((p) => el('li', {}, el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: isTicked(p), onchange: (e) => { state.fresh.ticked[p.id] = e.target.checked; saveFresh(); count(); } }), picked.has(p.id) ? `${listName(p)} (your setup uses it)` : listName(p)))));
  count();
}

/** The style box builds a class of nothing but new songs. Without it, only sections that aren't on a playlist need any. */
async function buildFresh(radio) {
  needSetup();
  const { sections } = state;
  const made = setupKey(!radio);
  const untyped = radio && sections.find((s) => hasLike(s) && !s.like.trim() && !vibeOf(s));
  if (untyped) {
    openSection(untyped).querySelector('.vibe input').focus();
    throw new Error(`Type a song or a vibe for ${labelOf(untyped)}, or choose something else for it.`);
  }
  if (radio) needPlaylists();
  const songs = radio ? likes(sections) : [];
  const listed = sections.some((s) => known(s.playlist));
  // With no song named, a section left to the others only needs new songs if there's no playlist to follow.
  const finding = radio ? sections.filter((s) => !known(s.playlist) && (songs.length || !listed || hasLike(s) || vibeOf(s))) : sections;
  // Sections that differ each say what they want. Otherwise one song speaks for the whole class.
  const apart = songs.length > 1 || (songs.length === 1 && finding.some((s) => hasLike(s) && !s.like.trim()));
  const style = radio ? radioStyle(songs, apart) : state.fresh.style.trim();
  const old = oldPlaylists().filter(isTicked);
  if (!old.length && !radio) throw new Error('Tick at least one playlist whose songs you don’t want repeated.');
  const status = (text) => { $('fresh-status').textContent = text; };
  try {
    const classes = await readOld(status);
    const { all, bySection } = artistsFrom(classes);
    let ideas = [];
    let asked = '';
    if (style) {
      status(`Getting songs like ${!radio ? 'that style' : !songs.length ? 'the vibe' : apart ? 'those' : 'that one'}. This can take a minute…`);
      ({ ideas, asked = '' } = await styleIdeas(style, finding, { radio, songs, apart }));
    }
    const wanted = finding.map((s, i) => {
      const own = bySection.get(s.id) ?? [];
      return {
        min: (s.minutes ?? 0) * MIN, max: Math.min(longestTime(s), classMinutes()) * MIN, songs: isCounted(s) ? mostSongs(s) : 0,
        vibe: Boolean(style && vibeOf(s)),
        like: apart ? s.like?.trim().toLowerCase() : undefined,
        ideas: ideas[i] ?? [], artists: [...shuffle(own), ...shuffle(all.filter((a) => !own.includes(a)))],
      };
    });
    const used = new Used([...classes.flatMap((c) => c.tracks), ...lockedNow().map((l) => l.track)]);
    const names = finding.map(labelOf);
    const found = await findNew(wanted, used, searchNew, { onSection: (i) => status(`Finding songs for ${names[i]}…`) });
    if (state.sections !== sections) return; // another class type was opened meanwhile
    if (!found.some((f) => f.pool.length)) throw new Error(radio ? 'No new songs found. Try another song.' : 'No new songs found. Try another style, or tick a playlist with more artists.');
    status(''); // before the result is scrolled to, or losing this line would shift it
    await build(new Map(finding.map((s, i) => [s, found[i].pool])), { asked, picks: new Map(finding.map((s, i) => [s, found[i].picks])), allNew: !radio, made });
    if (radio ? songs.length === 1 : style) $('name').value = `${typeName()} ${classMinutes()} min class, ${radio ? `like ${songs[0].slice(0, 50)}` : style.slice(0, 50)}, ${today()}`;
    const skippedToo = $('result-from').textContent;
    if (!radio) $('fresh').hidden = true;
    renderFresh();
    const mixed = names.filter((_, i) => found[i].byArtists);
    $('result-from').textContent = `${old.length ? `${finding.length < sections.length ? 'The suggested songs aren’t' : state.locked.size ? 'Apart from any you locked, nothing here is' : 'All new: nothing here is'} in the ${old.length === 1 ? 'playlist' : `${old.length} playlists`} you ticked. ` : ''}${style
      ? `Songs were suggested ${radio ? (songs.length ? `to go with ${quoted(songs, ' and ')}` : 'to suit the vibes you typed') : `for “${style}”`}.${mixed.length ? ` There weren’t enough for ${mixed.join(', ')}, so your ticked playlists’ artists filled in.` : ''}`
      : 'They’re other songs by the artists in those playlists.'}${skippedToo && ` ${skippedToo}`}`;
    renderRules();
  } finally {
    status('');
  }
}

const quoted = (songs, between = ' or ') => songs.map((s) => `“${s}”`).join(between);
/** What the AI model is asked for when she names songs. Only her own typing goes in, never a song looked up on Spotify. */
const radioStyle = (songs, apart) => (!songs.length ? 'Songs that suit each section, and its vibe if it has one.'
  : `Songs like ${apart ? 'the one each section names, if it names one' : quoted(songs)}: what that song’s radio would play. That song can be one of them.`);

/** { ideas, asked }: song ideas for each section, [[{ song, artist }]], and the whole prompt they came from. Only words she typed are sent, and the model's own earlier suggestions. */
async function styleIdeas(style, sections, { radio, songs, apart }) {
  const instead = radio ? 'choose playlists for your sections' : 'leave the style blank';
  let answer;
  try {
    answer = await ask({ ideas: { style, type: typeName(), sections: sections.map((s) => ({ name: labelOf(s), length: sectionTime(s), ...(apart && (!hasLike(s) || s.like.trim()) && { like: hasLike(s) ? quoted([s.like.trim()]) : quoted(songs) }),
      ...(vibeOf(s) && { vibe: vibeOf(s) }), ...state.learned[s.id] })) } }, IDEAS_MS);
  } catch (err) {
    if (err.status) throw err; // Spotify sign-in
    throw new Error(`Couldn’t reach the server that suggests songs. Try again in a minute, or ${instead}.`);
  }
  if (answer.data.paused) throw new Error(`Song ideas are paused for now, so trying again won’t help. To build without them, ${instead}.`);
  if (radio && answer.status === 503) throw new Error(`Couldn’t get song ideas right now. Try again in a few minutes, or ${instead}.`);
  if (!answer.ok || !answer.data.ok) throw new Error(answer.status === 403 ? `This Spotify account can’t get song ideas. To build without them, ${instead}.` : answer.data.say || `Couldn’t get song ideas. Try again, or ${instead}.`);
  return answer.data;
}

/** Songs that can't be used in class: the ones swapped out, and the exit song. */
const excluded = () => new Set([...state.removed, ...(state.result.exit.song ? [state.result.exit.song.uri] : [])]);

function setResult(fit, { setup, fadeMs, mixed, classMs, exit, extra, made, allNew, opened } = state.result) {
  const { overflow = [], extras = [] } = state.result ?? {};
  state.result = { ...fit, setup, fadeMs, mixed, classMs, exit, extra, made, allNew, opened, added: new Set(), choosing: null };
  state.result.overflow = overflowFor(overflow);
  state.result.extras = extrasFor(extras);
  state.unsaved = null;
  $('saved').textContent = '';
  renderResult();
}

/** A class opened to edit has an exit song if it was saved with one, whatever the setup says. */
const hasExit = () => state.result.exit.on ?? $('overflow').checked;

/** The exit song, which starts as class ends and covers it running over: the ones already there if they still work, else new ones. */
function overflowFor(before = []) {
  if (!hasExit()) return [];
  const { plan, exit, fadeMs, offMs } = state.result;
  if (exit.song) return [exit.song];
  const used = new Set(plan.flat().map((t) => t.uri));
  if (before.length && before.every((t) => !used.has(t.uri) && !state.removed.has(t.uri))) return before;
  // Crossfade starts the next song `fadeMs` early, and class may have landed a moment off its target.
  const needMs = OVERFLOW_MS - offMs + fadeMs;
  return pickOverflow(plan, exit.pool, needMs, { fadeMs, exclude: state.removed });
}

/**
 * Spare songs that play after the exit song, [{ track, name }]: the ones there already if they still work,
 * topped up with new ones. A mix goes round the sections of several songs, longest first; `name` is the section.
 */
function extrasFor(before = []) {
  const { plan, setup, ends, extra, overflow, fadeMs } = state.result;
  const used = new Set([...plan.flat(), ...overflow].map((t) => t.uri));
  const free = (t) => !used.has(t.uri) && !state.removed.has(t.uri) && t.durationMs > 3 * fadeMs;
  const extras = before.filter((e) => free(e.track)).slice(0, extra.songs);
  for (const e of extras) used.add(e.track.uri);
  const several = setup.map((_, i) => i).filter((i) => plan[i].length > 1);
  const from = extra.pool ? [{ pool: extra.pool }]
    : (several.length ? several : setup.map((_, i) => i)).sort((a, b) => ends[b].lengthMs - ends[a].lengthMs).map((i) => setup[i]);
  const pools = from.map(({ name, pool }) => ({ name, pool: shuffle(pool) }));
  while (extras.length < extra.songs) {
    // The section with the fewest extras is next, so swapping one out replaces it from the same section.
    const next = pools.map((p) => ({ ...p, track: p.pool.find(free), has: extras.filter((e) => e.name === p.name).length }))
      .filter((p) => p.track).sort((a, b) => a.has - b.has)[0];
    if (!next) break;
    extras.push({ track: next.track, name: extra.pool ? '' : next.name });
    used.add(next.track.uri);
  }
  return extras;
}

const UNDO_MOST = 50;
/** Call before a build replaces the class: undoing it brings back the whole class, saved or not, with what was done to it. */
function keepForRebuild() {
  if (!state.result) return;
  keepForUndo('build', 'Undid the build. The class from before it is back.');
  const { editing, unsaved, newSongs, asked } = state;
  state.undo.at(-1).before = { work: { editing, unsaved, newSongs, asked }, name: $('name').value, from: $('result-from').textContent };
}
/** Call before changing the songs. `what` names the change on the button and `back` says what undoing it did. */
function keepForUndo(what, back) {
  const { result, locked, removed, swapped } = state;
  // Swapping and unlocking change these two in place.
  const kept = { ...result, setup: result.setup.map((s) => ({ ...s })), exit: { ...result.exit }, added: new Set(), choosing: null };
  state.undo.push({ what, back, result: kept, locked: new Set(locked), removed: new Set(removed), swapped: new Map(swapped) });
  if (state.undo.length > UNDO_MOST) state.undo.shift();
}
function undo() {
  const { back, result, locked, removed, swapped, before } = state.undo.pop();
  // A song in both classes keeps the lock it has now.
  const now = new Set(state.result.plan.flat().map((t) => t.uri));
  if (!before) for (const { uri } of result.plan.flat()) if (now.has(uri)) locked[state.locked.has(uri) ? 'add' : 'delete'](uri);
  for (const s of result.setup) if (s.last && !locked.has(s.last.uri)) s.last = undefined;
  Object.assign(state, { result, locked, removed, swapped, unsaved: null, ...before?.work });
  if (before) {
    $('name').value = before.name;
    $('result-from').textContent = before.from;
  }
  // The exit song may have been turned on or off since.
  result.overflow = overflowFor(result.overflow);
  result.extras = extrasFor(result.extras);
  $('saved').textContent = '';
  renderResult();
  $('result-said').textContent = back;
  ($('undo').hidden ? $('result-title') : $('undo')).focus({ preventScroll: true });
}
const keepForSwap = (old) => keepForUndo('swap', `Undid the swap. ${old.name} is back.`);

function swapExtra(old) {
  keepForSwap(old);
  const before = songsIn(state.result);
  state.removed.add(old.uri);
  state.result.choosing = null;
  state.result.extras = extrasFor(state.result.extras);
  state.unsaved = null;
  $('saved').textContent = '';
  showSwap(before, `Swapped out ${old.name}. Class itself stayed the same.`);
}

function changeOverflow() {
  state.result.choosing = null;
  state.result.overflow = overflowFor();
  state.result.extras = extrasFor(state.result.extras);
  state.unsaved = null;
  $('saved').textContent = '';
  renderResult();
}

function swapOverflow(old) {
  keepForSwap(old);
  const before = songsIn(state.result);
  state.removed.add(old.uri);
  if (state.result.exit.song?.uri === old.uri) state.result.exit.song = undefined;
  changeOverflow();
  showSwap(before, `Swapped out ${old.name}. Class itself stayed the same.`);
}

/** Picks new songs around the ones `keep(track, sectionIndex)` says to leave in place. */
function fitAround(keep, options, plan = state.result.plan) {
  const { setup, fadeMs, classMs } = state.result;
  return fitClass(setup.map((s, i) => ({
    ...s,
    order: s.byHand ? undefined : s.order,
    locked: plan[i].map((track, index) => ({ track, index: s.last?.uri === track.uri ? Infinity : index })).filter((l) => keep(l.track, i)),
  })), { fadeMs, classMs, exclude: excluded(), ...options });
}
const isLocked = (track) => state.locked.has(track.uri);

const songsIn = ({ plan, overflow, extras }) => [...plan.flat(), ...overflow, ...extras.map((e) => e.track)].map((t) => t.uri);
/** Marks the songs a swap brought in, and says what happened right under the class's time. */
function showSwap(before, text) {
  state.result.added = new Set(songsIn(state.result).filter((uri) => !before.includes(uri)));
  renderResult();
  $('result-said').textContent = `${text}${state.result.added.size ? ' New songs are marked New.' : ''}`;
  // The time, what happened and Undo stay on show above, so she can stay where she was.
  const [first] = state.result.added;
  const at = first && document.querySelector(`[data-swap="${CSS.escape(first)}"]`);
  if (at) at.focus();
  else $('result-title').focus({ preventScroll: true });
}

/** Lists songs that could replace one: first any that leave the rest of class alone, then ones that need other songs to change to keep the timing. */
function openSwap(sectionIndex, trackIndex) {
  const { plan, setup, fadeMs, classMs } = state.result;
  const { uri } = plan[sectionIndex][trackIndex];
  const { pool, targetMs, order } = setup[sectionIndex];
  const exact = swapOptions(plan, sectionIndex, trackIndex, pool, setup.map((s) => s.targetMs), { fadeMs, classMs, exclude: excluded(), order });
  const skip = new Set([...excluded(), ...plan.flat().map((t) => t.uri), ...exact.map((o) => o.track.uri)]);
  // The only song in a section has to be the right length by itself.
  const alone = targetMs.count?.max === 1 && targetMs.timed;
  const others = shuffle(pool).filter((t) => !skip.has(t.uri) && t.durationMs > 3 * fadeMs && (!alone || (t.durationMs >= targetMs.min && t.durationMs <= targetMs.max)));
  if (order) {
    const at = (t) => Math.abs((order.get(t.uri) ?? Infinity) - (order.get(uri) ?? 0));
    others.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))); // nearest in the build first
  }
  const options = [...exact, ...others.map((track) => ({ track }))];
  if (!options.length) return swap(sectionIndex, trackIndex);
  state.result.choosing = { uri, options, shown: OPTIONS };
  renderResult();
  document.querySelector('.options button')?.focus();
}
function closeSwap(uri) {
  state.result.choosing = null;
  renderResult();
  document.querySelector(`[data-swap="${CSS.escape(uri)}"]`)?.focus();
}

/** Puts `choice`, one of the options, in a song's place. Without it, changes as little else as it can: this section, then the whole class. */
function swap(sectionIndex, trackIndex, choice) {
  const { plan, setup } = state.result;
  const before = songsIn(state.result);
  const old = plan[sectionIndex][trackIndex];
  keepForSwap(old);
  state.removed.add(old.uri);
  state.swapped.set(old.uri, setup[sectionIndex].id);
  state.locked.delete(old.uri);
  if (setup[sectionIndex].last?.uri === old.uri) setup[sectionIndex].last = undefined;
  if (choice) {
    let fit = choice;
    if (!choice.plan) {
      const placed = plan.map((tracks, i) => (i === sectionIndex ? tracks.map((t) => (t === old ? choice.track : t)) : tracks));
      const stays = (t) => t === choice.track || isLocked(t);
      fit = fitAround((t, i) => i !== sectionIndex || stays(t), { budgetMs: 300 }, placed);
      if (!fit.ok) fit = fitAround(stays, {}, placed);
    }
    const { order: suggested, byHand, name } = setup[sectionIndex];
    const order = byHand ? undefined : suggested; // she's put these in her own order
    const now = fit.plan[sectionIndex];
    // Same songs, so the same timing, in the order that suits the section's vibe.
    const sorted = order ? inOrder(now, order, now.filter(isLocked)) : now;
    const others = !choice.plan ? 'Other songs changed or moved too, to keep the timing.'
      : sorted.some((t, i) => t !== now[i]) ? `The rest of class kept its songs, and ${name} was put back in order.` : 'The rest of class stayed the same.';
    setResult({ ...fit, plan: fit.plan.with(sectionIndex, sorted) });
    showSwap(before, `Swapped ${old.name} for ${choice.track.name}. ${others}`);
    return;
  }
  const section = fitAround((t, i) => i !== sectionIndex || isLocked(t), { budgetMs: 300 });
  if (section.ok) {
    setResult(section);
    showSwap(before, `Swapped out ${old.name}. Other songs in ${setup[sectionIndex].name} changed or moved too, to keep the timing.`);
  } else {
    setResult(fitAround(isLocked));
    showSwap(before, `Swapped out ${old.name}. Other unlocked songs changed or moved too, to keep the timing.`);
  }
}

function learnIdea(id, kind, { song, artist }) {
  delete state.forgot[state.type]; // undoing would lose this one
  const mine = (state.learned[id] ??= { suited: [], swapped: [] });
  for (const k of ['suited', 'swapped']) mine[k] = mine[k].filter((x) => x.song !== song || x.artist !== artist);
  mine[kind] = [{ song, artist }, ...mine[kind]].slice(0, LEARN_MOST);
}
/**
 * Remembers which of the AI model's suggestions she saved in each section and which she swapped out, for the next time it's asked.
 * Only the model's own words are kept, never a song read from Spotify, which can't be put into an AI model.
 */
function learn({ plan, setup }) {
  const ideas = new Map(setup.flatMap((s) => [...s.picks].map(([uri, { idea }]) => [uri, idea])));
  const note = (id, kind, uri) => {
    const idea = ideas.get(uri);
    if (idea) learnIdea(id, kind, idea);
  };
  for (const [uri, id] of state.swapped) note(id, 'swapped', uri);
  plan.forEach((tracks, i) => tracks.forEach((t) => note(setup[i].id, 'suited', t.uri)));
  localStorage.setItem(keyFor('pb.learned'), JSON.stringify(state.learned));
  renderRules();
}

/** Moves a song one place within its section. The same songs, so class is exactly as long. */
function move(sectionIndex, trackIndex, by) {
  const { result } = state;
  const s = result.setup[sectionIndex];
  const tracks = [...result.plan[sectionIndex]];
  const [track] = tracks.splice(trackIndex, 1);
  keepForUndo('move', `Undid the move. ${track.name} is back where it was.`);
  tracks.splice(trackIndex + by, 0, track);
  s.byHand = true;
  if (s.last && s.last !== tracks.at(-1)) s.last = undefined; // no longer the one it ends on; it keeps its lock
  result.plan = result.plan.with(sectionIndex, tracks);
  result.choosing = null;
  result.added = new Set();
  state.unsaved = null;
  $('saved').textContent = '';
  renderResult();
  $('result-said').textContent = `${track.name} is now song ${trackIndex + by + 1} of ${tracks.length} in ${s.name}.`;
  const buttons = [...document.querySelectorAll(`[data-move="${CSS.escape(track.uri)}"]`)];
  (buttons.find((b) => Number(b.dataset.by) === by && !b.disabled) ?? buttons.find((b) => !b.disabled))?.focus();
}

const nameLink = (track) => (track.url?.startsWith('https://open.spotify.com/')
  ? el('a', { href: track.url, target: '_blank', rel: 'noopener', textContent: track.name })
  : track.name);

const swapButton = (track, onclick) => el('button', { ariaLabel: `Swap ${track.name}`, title: 'Swap', dataset: { swap: track.uri }, onclick }, icon('swap'), el('span', { textContent: 'Swap' }));

/** `start` is left out for a song with no set time. */
function songRow(track, start, ...buttons) {
  const name = nameLink(track);
  return el('li', {},
    el('span', { className: 'time', textContent: start === undefined ? '' : clock(start) }),
    el('span', { className: 'song' }, name, el('small', {}, ...(state.result?.added.has(track.uri) ? [el('b', { className: 'new', textContent: 'New' }), ' '] : []), ...(start === undefined ? [] : [el('span', { className: 'at', textContent: `${clock(start)} · ` })]), `${track.artist} ·\u00a0${clock(track.durationMs)}`)),
    ...buttons);
}

/** The songs to choose from, under the one being swapped. */
function optionsRow(track, i, j) {
  const { choosing } = state.result;
  const more = choosing.options.length - choosing.shown;
  return el('li', { className: 'options' },
    el('b', { textContent: `Instead of ${track.name}:` }),
    ...choosing.options.slice(0, choosing.shown).map((o) => el('div', {},
      el('span', { className: 'song' }, nameLink(o.track), el('small', { textContent: `${o.track.artist} · ${clock(o.track.durationMs)}${o.plan ? '' : ' · other songs change too'}` })),
      el('button', { textContent: 'Use', ariaLabel: `Use ${o.track.name}`, onclick: () => swap(i, j, o) }))),
    el('span', { className: 'row' },
      ...(more > 0 ? [el('button', { textContent: 'More songs', onclick: () => {
        const at = choosing.shown;
        choosing.shown += OPTIONS;
        renderResult();
        document.querySelectorAll('.options div button')[at]?.focus();
      } })] : []),
      el('button', { textContent: 'Pick for me', onclick: () => swap(i, j) }),
      el('button', { className: 'quiet', textContent: 'Keep it', ariaLabel: `Keep ${track.name}`, onclick: () => closeSwap(track.uri) })));
}

function overflowGroup(tracks, at) {
  const rows = tracks.map((track) => {
    const start = at;
    at += track.durationMs - state.result.fadeMs;
    return songRow(track, start, el('span', { className: 'actions' }, swapButton(track, () => swapOverflow(track))));
  });
  const note = tracks.length ? 'starts as class ends' : 'no unused songs left in its playlist: add a few and build again';
  return el('div', { className: 'group after' },
    el('div', { className: 'head' }, el('h3', { textContent: 'Exit song' }), el('small', { className: tracks.length ? '' : 'off', textContent: note })),
    el('ul', {}, ...rows));
}

function extrasGroup(extras) {
  const rows = extras.map(({ track, name }) => {
    const row = songRow(track, undefined, el('span', { className: 'actions' }, swapButton(track, () => swapExtra(track))));
    if (name) row.querySelector('.song small').append(` · from ${name}`);
    return row;
  });
  const short = extras.length < state.result.extra.songs;
  return el('div', { className: 'group after' },
    el('div', { className: 'head' }, el('h3', { textContent: 'Extra songs' }), el('small', { className: short ? 'off' : '', textContent: short ? `only ${showSongs(extras.length)} left to use` : 'in case a section needs one more' })),
    el('ul', {}, ...rows));
}

/** A range shows its length, since that's what the studio sets; a fixed section shows when it ends. */
function sectionNote({ actualMs, lengthMs, offMs, songsOff }, { targetMs }, tracks) {
  if (!targetMs.max) return `ends ${clock(actualMs)}, ${offBy(offMs)}`;
  const { min, max, count, timed } = targetMs;
  const parts = [];
  if (count) parts.push(songsOff ? `${showSongs(tracks.length)}, not ${showSongs(count.min, count.max)}` : showSongs(tracks.length));
  if (Math.abs(offMs) > CLASS_TOLERANCE_MS) parts.push(offBy(offMs));
  else if (timed && !state.result.opened) parts.push(max > min ? `within ${clock(min)} to ${clock(max)}` : 'right on time');
  return parts.join(', ');
}

/** What would bring a class that misses onto time. */
function missAdvice() {
  const { plan, setup, ends, offMs, classMs } = state.result;
  const short = setup.filter((s, i) => s.skipped && (!ends[i].ok || !plan[i].length));
  if (short.length) {
    return `Not enough songs you haven’t used for ${short.map((s) => s.name).join(', ')}. Add songs to ${short.length === 1 ? 'its playlist' : 'their playlists'}, or untick a playlist under “Don’t repeat songs from”.`;
  }
  const unlock = state.locked.size ? ', unlock a song' : '';
  if (ends.some((e) => !e.ok) || plan.some((tracks) => !tracks.length)) {
    return `${state.newSongs ? 'Build it again for different songs' : 'Add songs to the playlists of the sections marked below'}${unlock}, or change the number of songs or the times.`;
  }
  // Every section is inside its own limits, so either the limits don't add up to class or it's just short of a matching song.
  if (Math.abs(offMs) < MIN) return `Build it again for different songs${unlock}, or let a section vary more in songs or time.`;
  return offMs < 0
    ? `Every section is within its limits, but together they don’t fill ${classMs / MIN} min. Let a section have more songs or more time${unlock}, or add a section.`
    : `Every section is within its limits, but together they run past ${classMs / MIN} min. Let a section have fewer songs or less time${unlock}, or remove a section.`;
}

function renderResult() {
  const { plan, setup, fadeMs, ends, ok, totalMs, offMs, overflow, extra, extras } = state.result;
  const { opened } = state.result;
  const how = opened && Math.abs(offMs) <= CLASS_TOLERANCE_MS ? 'as long as it was' : offBy(offMs);
  $('result-title').replaceChildren(el('span', { className: 'big', textContent: clock(totalMs) }), ' ', el('span', { className: 'how', textContent: `${how[0].toUpperCase()}${how.slice(1)}${state.result.mixed ? '. An estimate, with Mix on' : ''}` }));
  note(`Class on show: ${$('result-title').textContent}, ${showSongs(plan.flat().length)}`);
  $('result-title').classList.toggle('off', Math.abs(offMs) > CLASS_TOLERANCE_MS);
  $('result-note').textContent = ok ? (opened ? 'Swaps keep class, and each section, about as long as they were.' : 'Section changes fall on the song change closest to your plan.') : `This is the closest fit. ${missAdvice()}`;

  // What's only good to know goes under the songs. A miss, or a playlist that can't be updated, is said first.
  const notes = [$('result-note'), $('result-from')];
  if (ok && !state.editing?.partial) $('tracks').after(...notes);
  else $('class-tools').before(...notes);

  let at = 0;
  const bars = [];
  const groups = plan.map((tracks, i) => {
    const off = !ends[i].ok || !tracks.length;
    const rows = tracks.flatMap((track, j) => {
      const start = at;
      at += track.durationMs - fadeMs;
      const locked = state.locked.has(track.uri);
      const lock = el('button', { ariaLabel: `Lock ${track.name}`, title: locked ? 'Locked' : 'Lock', onclick: () => {
        state.locked[locked ? 'delete' : 'add'](track.uri);
        if (locked && setup[i].last?.uri === track.uri) setup[i].last = undefined;
        renderResult();
        document.querySelector(`[data-lock="${CSS.escape(track.uri)}"]`)?.focus();
      }, dataset: { lock: track.uri } }, icon(locked ? 'lock' : 'open'), el('span', { textContent: locked ? 'Locked' : 'Lock' }));
      lock.setAttribute('aria-pressed', locked);
      const choosing = state.result.choosing?.uri === track.uri;
      const change = swapButton(track, () => (choosing ? closeSwap(track.uri) : openSwap(i, j)));
      change.ariaExpanded = String(choosing);
      const moves = tracks.length < 2 ? [] : [[-1, 'up', 'earlier'], [1, 'down', 'later']].map(([by, arrow, where]) => el('button', {
        className: 'move', title: `Move ${where}`, ariaLabel: `Move ${track.name} ${where}`, disabled: !tracks[j + by], dataset: { move: track.uri, by }, onclick: () => move(i, j, by) }, icon(arrow)));
      return [songRow(track, start, el('span', { className: 'actions' }, ...moves, lock, change)), ...(choosing ? [optionsRow(track, i, j)] : [])];
    });
    const lengthMs = add(tracks.map((t) => t.durationMs - fadeMs));
    if (tracks.length) bars.push(el('button', { type: 'button', ariaLabel: `Go to ${setup[i].name}, ${clock(lengthMs)}`, title: `${setup[i].name}, ${clock(lengthMs)}`, style: { 'flex-grow': lengthMs, '--at': i }, onclick: () => goToSection(i) },
      numberTag(i), ...(lengthMs / (totalMs || 1) > 0.12 ? [el('span', { className: 'name', textContent: setup[i].name })] : [])));
    const vibe = vibeShown(setup[i]);
    return el('div', { className: 'group' },
      el('div', { className: 'head' }, numberTag(i), el('h3', { textContent: setup[i].name, tabIndex: -1 }), el('em', { textContent: vibe, hidden: !vibe, dataset: { vibe: i } }),
        el('span', { className: 'length', textContent: tracks.length ? clock(ends[i].lengthMs) : '' }),
        el('small', { className: off ? 'off' : '', textContent: tracks.length ? sectionNote(ends[i], setup[i], tracks) : 'no songs available' })),
      el('ul', {}, ...rows));
  });
  if (hasExit() && totalMs) groups.push(overflowGroup(overflow, totalMs - fadeMs));
  if (extra.songs && totalMs) groups.push(extrasGroup(extras));
  $('timeline').replaceChildren(...bars);
  $('tracks').replaceChildren(...groups);
  fitNames();
  const saveButton = $('save-go');
  saveButton.disabled = state.sample || !totalMs || Boolean(saving);
  saveButton.title = state.sample ? 'Sign in with Spotify to save' : '';
  $('save-new').disabled = saveButton.disabled;
  $('undo').hidden = !state.undo.length;
  $('undo').textContent = `Undo ${state.undo.at(-1)?.what}`;
  renderRules();
  renderStale();
  keepDraft();
}

/** The vibe a section was built with. On a playlist it's only her note, so it follows what's typed now. A class opened to edit keeps the ones it was saved with. */
function vibeShown({ id, vibe }) {
  const section = state.sections.find((s) => s.id === id);
  const now = section?.vibe?.trim() ?? '';
  return vibe === undefined || (!state.result.opened && section && sourceKind(section) === 'playlist') ? now : vibe;
}
function renderVibes() {
  for (const note of $('tracks').querySelectorAll('[data-vibe]')) {
    note.textContent = vibeShown(state.result.setup[note.dataset.vibe]);
    note.hidden = !note.textContent;
  }
}
/** A name that doesn't fit its block is left off. Its number is always there. */
function fitNames() {
  const names = [...$('timeline').querySelectorAll('.name')];
  for (const name of names) name.hidden = false;
  for (const name of names.filter((n) => n.scrollWidth > n.clientWidth)) name.hidden = true;
}
new ResizeObserver(fitNames).observe($('timeline'));
// How much the total and timeline cover, so nothing scrolled to or tabbed to ends up under them.
new ResizeObserver(() => document.documentElement.style.setProperty('--score', `${$('score').offsetHeight}px`)).observe($('score'));
function goToSection(i) {
  const head = $('tracks').children[i].querySelector('h3');
  head.closest('.group').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  head.focus({ preventScroll: true });
}

let saving = null; // while a class is being saved. A build or a class being opened waits for it
/** Saves, with nothing that would put another class on show to be pressed meanwhile, or that one would be tied to this one's playlist. */
async function startSave(button, asNew) {
  const others = ['save-go', 'save-new', 'undo', 'again', 'build', 'stale-build', 'fresh-build', 'type', 'type-add', 'type-remove', 'carry-load', 'account'].map($).filter((b) => b !== button && !b.disabled);
  for (const b of others) b.disabled = true;
  saving = busy(button, 'Saving…', () => save(asNew));
  await saving;
  saving = null;
  for (const b of others) b.disabled = false;
  renderStale();
}

/** Updates the playlist the class came from, or makes a new one. */
async function save(asNew) {
  const { result } = state;
  const { plan, setup, fadeMs, mixed, totalMs, ends, overflow, extras } = result;
  const updating = !asNew && state.editing;
  const fade = fadeWords(fadeMs / 1000, mixed);
  const uris = [...plan.flat(), ...overflow, ...extras.map((e) => e.track)].map((t) => t.uri);
  const after = [overflow.length && 'the exit song', extras.length && `${extras.length} extra ${extras.length === 1 ? 'song' : 'songs'}`].filter(Boolean).join(' and ');
  if (updating) await update(updating, uris);
  // If songs failed to save last time, finish that playlist instead of making a second one.
  else state.unsaved ??= {
    playlist: await spotify.createPlaylist($('name').value.trim(), `${clock(totalMs)}: ${setup.map((s) => s.name).join(', ')}${after && `, then ${after}`}. Timed for ${fade}.`),
    done: 0,
  };
  saveDraft(); // a playlist now exists, so a reload has to know to finish it
  const pending = updating ? { playlist: { id: updating.id, name: updating.name }, done: uris.length } : state.unsaved;
  while (pending.done < uris.length) {
    await spotify.addTracks(pending.playlist.id, uris.slice(pending.done, pending.done + 100));
    pending.done += 100;
  }
  state.unsaved = null;
  const { id, name } = pending.playlist;
  state.tracks.delete(id);
  // Spotify can hand back another version of a song than the one it was given, so either list counts as unchanged.
  const held = await spotify.playlistEntries(id).then((entries) => entries.map((e) => e?.item?.uri), () => uris);
  state.editing = { id, name, seen: [uris, held], partial: uris.length > spotify.REPLACE_MOST };
  let from = 0;
  const starts = [...plan.map((tracks, i) => [setup[i].id, tracks]), [EXIT, overflow], [EXTRA, extras]].flatMap(([key, songs]) => {
    from += songs.length;
    return songs.length ? [[from - songs.length, key]] : [];
  });
  keepMarks(id, uris.length, starts, {
    name,
    lengths: Object.fromEntries(setup.map((s, i) => [s.id, ends[i].lengthMs])),
    vibes: Object.fromEntries(setup.map((s) => [s.id, vibeShown(s)]).filter(([, vibe]) => vibe)),
    ideas: Object.fromEntries(setup.map((s, i) => [s.id, plan[i].map((t) => setup.map((x) => x.picks.get(t.uri)?.idea).find(Boolean)).filter(Boolean)])),
  });
  learn(result);
  keepDraft();
  const listed = state.playlists.find((p) => p.id === id);
  if (listed) listed.count = uris.length;
  // The next class of new songs can skip this one's, and it isn't mistaken for a Radio copy.
  if (!known(pending.playlist.id)) state.playlists = [{ id: pending.playlist.id, name: pending.playlist.name, count: uris.length }, ...state.playlists];
  renderSections();
  renderFresh();
  const link = updating ? `https://open.spotify.com/playlist/${encodeURIComponent(id)}` : pending.playlist.external_urls?.spotify;
  $('saved').replaceChildren(el('b', { textContent: `${updating ? 'Updated' : 'Saved'} in Spotify: ${name}` }),
    ...(link?.startsWith('https://open.spotify.com/') ? [el('a', { className: 'button', href: link, target: '_blank', rel: 'noopener', textContent: 'Open in Spotify' })] : []),
    el('span', { textContent: spotifySettings(fadeMs / 1000, mixed) }));
  $('saved').scrollIntoView({ block: 'nearest' });
}

/** Replaces what a playlist holds, unless it changed in Spotify since the page last saw it. */
async function update({ id, name, seen }, uris) {
  const now = (await spotify.playlistEntries(id)).map((e) => e?.item?.uri).join();
  if (!seen.some((list) => list.join() === now)) {
    state.tracks.delete(id);
    throw new Error(`${name} changed in Spotify since you opened it here, so it wasn’t updated. Save this as a new playlist, or open ${name} again to edit what’s there now.`);
  }
  await spotify.replaceTracks(id, uris);
}

// ---- What shapes a playlist ----

/** The rules the page always follows, what's set now, and what went into the class on show. Written only while it's open. */
function renderRules() {
  if (!$('rules').open) return;
  const { sections, exit, extra, past, sample, result } = state;
  const fill = (id, lines) => $(id).replaceChildren(...lines.filter(Boolean).map((text) => el('li', { textContent: text })));
  const nameOf = (id) => listName(state.playlists.find((p) => p.id === id));
  const seconds = (ms) => `${ms / 1000} second${ms === 1000 ? '' : 's'}`;

  fill('rules-always', [
    `Class ends within ${seconds(CLASS_TOLERANCE_MS)} of its length. This comes first.`,
    'Songs play whole. This page never cuts, speeds up or mixes them. If you choose Spotify’s Mix, Spotify does that, and the length here is an estimate.',
    `A section set to one time ends within ${seconds(SECTION_TOLERANCE_MS)} of plan. A range of time or songs is kept to exactly.`,
    'No song is used twice, including in the exit and extra songs. Another version of it counts as a different song, except when skipping songs you’ve used in the playlists you ticked.',
    'Any song that fits can be picked, in any order. Spotify doesn’t tell the page a song’s speed (BPM), energy or lyrics, so those come from the playlists you choose, or the songs, vibe or style you ask for. In a section with a vibe, the AI model’s suggestions play in the order it gave them.',
    'A locked song stays when you shuffle or build again, until you save the class. It only goes sooner if its section is removed, it no longer fits, or it’s chosen somewhere else in class. After you save, the next build starts without it.',
    'Podcasts, local files, repeats and songs Spotify can’t play are skipped.',
    'If nothing fits, you get the closest class, with the sections that miss marked.',
  ]);

  const named = likes(sections);
  const anyList = sections.some((s) => known(s.playlist));
  const ticked = oldPlaylists().filter(isTicked);
  const notFrom = ticked.map(listName).join(', ') || 'any playlist (none ticked)';
  const skipping = ticked.filter((p) => !sources().has(p.id)).map(listName).join(', ');
  const sourceOf = (s) => (hasLike(s) ? (s.like.trim() ? `, songs like “${s.like.trim()}”` : ', no song typed yet')
    : known(s.playlist) ? `, from ${nameOf(s.playlist)}` : s.picking ? ', no playlist chosen yet' : named.length === 1 && !anyList ? `, songs like “${named[0]}”` : anyList || named.length ? ', from the same places as the other sections' : '');
  fill('rules-now', [
    `${sample ? '' : `${typeName()}, `}${classMinutes()} minutes, ${spotifyFade()}.${fadeSeconds() ? ` Songs shorter than ${3 * fadeSeconds()} seconds are skipped.` : ''}`,
    !sample && (skipping ? `Skips songs you’ve used in ${skipping}.` : 'No playlists are ticked to skip songs from, apart from any your setup uses.'),
    wantsIdeas() && `Songs like one you name, or to suit a vibe, are picked by an AI model, repeating nothing from ${notFrom}. If there aren’t enough, other songs by the artists in those playlists fill in.`,
    !wantsIdeas() && !anyList && 'No section has a song or playlist yet. At least one needs one, unless you use all new songs.',
    ...sections.map((s) => {
      const last = known(s.playlist) && mostSongs(s) > 1 && (state.tracks.get(s.playlist) ?? []).find((t) => t.uri === s.last);
      return `${labelOf(s)}: ${sectionTime(s) || 'no time or songs set'}${s.fromPast ? ' (time learned from past classes)' : ''}${sourceOf(s)}${!sample && vibeOf(s) ? `, vibe “${vibeOf(s)}”` : ''}${last ? `, ending on ${last.name}` : ''}.`;
    }),
    $('clean').checked && 'Songs Spotify marks explicit are skipped, except one you chose or locked yourself.',
    $('overflow').checked ? `Exit song: from ${known(exit.playlist) ? nameOf(exit.playlist) : 'the last section’s songs'}, long enough for ${OVERFLOW_MS / MIN} more minutes if it can be.` : 'No exit song.',
    extra.on ? `Extra songs: ${extra.songs || 'no number set'}, from ${known(extra.playlist) ? nameOf(extra.playlist) : 'your sections’ songs'}.` : 'No extra songs.',
    past.classes.size && `${past.classes.size} past ${past.classes.size === 1 ? 'class has' : 'classes have'} been counted. They set the number of songs in each section, and any times you haven’t typed.`,
    !sample && `Use all new songs: ${state.fresh.style.trim() ? `style “${state.fresh.style.trim()}”` : 'no style'}, repeating nothing from ${notFrom}. It uses your sections and times, not their songs or playlists.`,
  ]);

  const learned = sections.filter((s) => state.learned[s.id]);
  $('rules-learned').hidden = !learned.length && !forgotten();
  $('learned-forget').textContent = forgotten() ? 'Forgotten. Undo' : 'Forget these';
  const list = (songs) => songs.map((x) => `${x.song} by ${x.artist}`).join(', ');
  fill('rules-suited', learned.map((s) => {
    const { suited, swapped } = state.learned[s.id];
    return `${labelOf(s)}: ${[suited.length && `you saved ${list(suited)}`, swapped.length && `you swapped out ${list(swapped)}`].filter(Boolean).join('; ')}.`;
  }));
  $('rules-class').hidden = !result;
  $('rules-asked').hidden = !result || !state.asked;
  if (!result) return;
  const songs = new Map([...result.setup.flatMap((s) => s.pool), ...result.exit.pool, ...(result.extra.pool ?? []), ...result.plan.flat()].map((t) => [t.uri, t.name]));
  const names = (uris) => [...uris].map((uri) => songs.get(uri)).filter(Boolean).join(', ');
  fill('rules-made', [
    state.newSongs ? $('result-from').textContent || 'Built from new songs.' : 'Built from your playlists.',
    `Timed for ${fadeWords(result.fadeMs / 1000, result.mixed)}.`,
    state.locked.size ? `Locked, so they stay: ${names(state.locked)}.` : 'No songs locked.',
    state.removed.size ? `Swapped out, so they won’t come back until you build again: ${names(state.removed)}.` : 'No songs swapped out.',
  ]);
  $('rules-prompt').textContent = state.asked;
}

/** What's on the page, for a feedback report. The server's AI model reads this, so it has section names and times, never playlists or songs: those go in describeDetails. */
function describePage() {
  const { result } = state;
  const lines = [
    `Screen: ${$('builder').hidden ? 'welcome' : state.sample ? 'builder, made-up songs' : 'builder'}`,
    `Class: ${typeName()}, ${classMinutes()} min, ${spotifyFade()}, ${$('overflow').checked ? 'exit song' : 'no exit song'}, ${state.extra.on ? state.extra.songs : 'no'} extra songs`,
    `Sections: ${state.sections.map((s) => `${labelOf(s)} ${sectionTime(s)}${hasLike(s) ? ` (a song’s radio${s.like.trim() ? '' : ', no song typed'})` : known(s.playlist) ? ' (a playlist)' : s.picking ? ' (a playlist, none chosen)' : ' (left to the others)'}${vibeOf(s) ? ' (a vibe)' : ''}`).join(', ')}`,
  ];
  if (result) {
    lines.push(`Result: ${clock(result.totalMs)}, ${offBy(result.offMs)}, ${result.plan.flat().length} songs, ${state.locked.size} locked, ${state.removed.size} swapped out`);
  }
  if (result && state.newSongs) lines.push('Built from: new songs');
  if (!$('message').hidden) lines.push(`Message showing: ${$('message-text').textContent}`);
  lines.push(`Window: ${innerWidth}×${innerHeight}`, `Browser: ${navigator.userAgent}`);
  return lines.join('\n');
}
const DETAILS_MOST = 12_000; // characters; the server takes a little more
/** The setup, the songs on show and the latest steps, by name. The server puts these on the ticket and never shows its AI model. */
function describeDetails() {
  const { sections, exit, extra, result, mix } = state;
  const playlist = (id) => (known(id) ? listName(state.playlists.find((p) => p.id === id)) : '');
  const song = (t) => `${t.name} · ${t.artist} · ${clock(t.durationMs)}`;
  const from = (s) => (hasLike(s) ? `radio, songs like “${s.like.trim()}”` : playlist(s.playlist) ? `playlist “${playlist(s.playlist)}”` : 'same as others');
  const lines = ['SETUP', `${typeName()}, ${classMinutes()} min, ${spotifyFade()}`,
    ...sections.map((s, i) => `${i + 1}. ${labelOf(s)}: ${sectionTime(s)}, ${from(s)}${vibeOf(s) ? `, vibe “${vibeOf(s)}”` : ''}`),
    `Exit song: ${$('overflow').checked ? playlist(exit.playlist) || 'from the last section' : 'off'}`,
    `Extra songs: ${extra.on ? `${extra.songs}, ${playlist(extra.playlist) || 'from the sections'}` : 'off'}`,
    `Don’t repeat: ${oldPlaylists().filter(isTicked).map(listName).join(', ') || 'nothing ticked'}`];
  if (result) {
    const group = (name, tracks) => (tracks.length ? [name, ...tracks.map((t) => `  ${song(t)}${isLocked(t) ? ' · locked' : ''}`)] : []);
    const pool = new Map(result.setup.flatMap((s) => s.pool).map((t) => [t.uri, t.name]));
    const swapped = [...state.removed].map((uri) => pool.get(uri)).filter(Boolean);
    lines.push('', `CLASS: ${clock(result.totalMs)}, ${offBy(result.offMs)}`,
      ...result.plan.flatMap((tracks, i) => group(result.setup[i].name, tracks)),
      ...group('Exit song', result.overflow), ...group('Extra songs', result.extras.map((e) => e.track)));
    if (swapped.length) lines.push(`Swapped out: ${swapped.join(', ')}`);
  }
  if (!$('mix').hidden && mix.tracks.length) {
    const { times } = mixTimes();
    lines.push('', `MIXED PLAYLIST: ${playlist(mix.id)}`, ...mix.tracks.map((t) => `  ${song(t)} · ${times[t.uri] ? `plays ${clock(times[t.uri].ms)}` : 'no time yet'}`));
  }
  const page = lines.join('\n').slice(0, DETAILS_MOST - 2000); // the steps always get some room
  return `${page}\n\nLATEST STEPS\n${recent(DETAILS_MOST - page.length - 20)}`;
}
const spotifyFade = () => fadeWords(fadeSeconds(), isMix());

// ---- Wiring ----

async function openBuilder(sample) {
  const playlists = sample ? samplePlaylists : await spotify.myPlaylists();
  state.sample = sample;
  state.playlists = playlists;
  stopWatching();
  state.mix = { id: '', tracks: [], saved: (!sample && readSaved('pb.mix')) || {} };
  state.radios = (!sample && readSaved('pb.radios')) || {};
  loadCut();
  renderFade();
  $('carry').hidden = $('type-tools').hidden = sample;
  loadTypes();
  $('types').hidden = sample;
  openSetup();
  show('builder');
  if (sample) say('These are made-up songs, so nothing can be saved or played.');
}

const forgotten = () => (state.sample ? undefined : state.forgot[state.type]);
const typeName = () => state.types.find((t) => t.id === state.type).name;

/** Shows the setup kept for this class type. */
function openSetup() {
  const { sample } = state;
  const isNew = !sample && state.type !== SIGNATURE && isNewType();
  state.sections = sample ? DEFAULTS.map((s, i) => ({ ...s, playlist: SAMPLE_PICKS[i], vibe: VIBE_IDEAS[s.id].replace('Like: ', '') })) : loadSections();
  state.exit = { playlist: sample ? 'exit' : '', song: '', ...(!sample && readSetup('pb.exit')) };
  state.extra = { on: true, songs: 3, playlist: '', ...(!sample && readSetup('pb.extra')) };
  state.result = null;
  state.editing = null;
  state.marks = (!sample && readSaved(keyFor('pb.marks'))) || {};
  state.went = (!sample && readSaved(keyFor('pb.went'))) || {};
  state.undo = [];
  state.cuts = [];
  state.past = { id: '', starts: new Map(), classes: sample ? new Map() : loadPast(state.sections) };
  state.learned = (!sample && readSaved(keyFor('pb.learned'))) || {};
  state.fresh = { style: '', ticked: {}, ...(!sample && readSaved(keyFor('pb.fresh'))) };
  // Naming one song is the quickest way to a class, so a setup with nothing chosen starts there.
  if (!state.sections.some((s) => s.playlist || s.picking || hasLike(s))) state.sections[0].like = state.fresh.song ?? '';
  // Until 2026-12-26 one song, or playlists, was a choice for the whole class. Its song moves to the first section above.
  delete state.fresh.song;
  if (!sample) localStorage.removeItem(keyFor('pb.from'));
  $('fresh').hidden = true;
  $('length').value = (!sample && Number(readSetup('pb.length'))) || 50;
  openSections.clear();
  showStep('setup', true);
  showResultBox(false);
  state.asked = '';
  closeRadio();
  remember(); // keeps the section ids the counted classes refer to
  savePast();
  renderTypes();
  $('fresh-open').hidden = sample;
  renderFresh();
  renderSections();
    if (!sample && restoreDraft()) {
    if (state.editing) return say(''); // it's saved, so she's likely here for the next one
    showStep('class', true);
    return say('Here’s the class you were working on.');
  }
  say(isNew ? `${typeName()} starts as a copy of Signature. Change anything below, and it’s kept just for ${typeName()}.` : '');
}

// ---- The class being worked on, kept through a reload ----

let draftTimer = 0;
/** Soon, not now: a press can change the songs, the name and the notes one after another. */
function keepDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 300);
}
function saveDraft() {
  clearTimeout(draftTimer);
  if (state.sample || !state.result) return;
  const { result, locked, removed, swapped, editing, unsaved, newSongs, asked } = state;
  try {
    localStorage.setItem(keyFor('pb.draft'), JSON.stringify(pack({ result, locked, removed, swapped, editing, unsaved, newSongs, asked, name: $('name').value, from: $('result-from').textContent })));
  } catch {
    localStorage.removeItem(keyFor('pb.draft')); // no room: better none than an old one
  }
}
/** Whether there was one to show. */
function restoreDraft() {
  const saved = readSaved(keyFor('pb.draft'));
  if (!saved) return false;
  try {
    const { name, from, ...work } = unpack(saved);
    Object.assign(state, work);
    $('name').value = name;
    $('result-from').textContent = from;
    $('result-said').textContent = '';
    $('saved').textContent = '';
    renderResult();
    showResultBox(true);
    return true;
  } catch {
    localStorage.removeItem(keyFor('pb.draft'));
    state.result = state.editing = state.unsaved = null;
    for (const kind of ['locked', 'removed', 'swapped']) state[kind].clear();
    return false;
  }
}

// ---- How class went ----

const saveWent = () => localStorage.setItem(keyFor('pb.went'), JSON.stringify(state.went));

function openWent() {
  const saved = Object.keys(state.marks).filter((id) => state.marks[id].lengths).reverse();
  $('went-list').replaceChildren(el('option', { value: '', textContent: saved.length ? 'Choose a class' : 'No classes saved from here yet' }),
    ...saved.map((id) => el('option', { value: id, textContent: state.playlists.find((p) => p.id === id)?.name ?? state.marks[id].name })));
  $('went-status').textContent = '';
  chooseWent((isWide() && saved[0]) || ''); // on a phone the newest one's questions would push past classes off the screen
}
function chooseWent(id) {
  $('went-list').value = id;
  $('went-form').hidden = !id;
  if (!id) return;
  const { lengths, vibes } = state.marks[id];
  const said = state.went[id]?.said ?? {};
  $('went-sections').replaceChildren(...state.sections.filter((s) => lengths[s.id]).map((s) => el('fieldset', {},
    el('legend', {}, `${labelOf(s)} `, ...(vibes?.[s.id] ? [el('em', { textContent: vibes[s.id] })] : []), el('small', { textContent: clock(lengths[s.id]) })),
    el('div', {}, ...Object.entries(WENT).map(([kind, text]) => el('label', { className: 'choice' },
      el('input', { type: 'radio', name: `went-${s.id}`, value: kind, checked: said[s.id] === kind }), text))))));
}
function keepWent() {
  const id = $('went-list').value;
  const said = Object.fromEntries(state.sections.flatMap((s) => {
    const chosen = document.querySelector(`input[name="went-${CSS.escape(s.id)}"]:checked`);
    return chosen ? [[s.id, chosen.value]] : [];
  }));
  if (!Object.keys(said).length) {
    $('went-status').textContent = 'Choose how at least one section went.';
    return;
  }
  const { lengths, ideas } = state.marks[id];
  state.went[id] = { at: Date.now(), said, lengths };
  // Length says nothing about the songs, so only these two count for or against the AI model's suggestions.
  for (const [section, what] of Object.entries(said)) {
    if (what === 'worked' || what === 'feel') for (const idea of ideas?.[section] ?? []) learnIdea(section, what === 'worked' ? 'suited' : 'swapped', idea);
  }
  localStorage.setItem(keyFor('pb.learned'), JSON.stringify(state.learned));
  saveWent();
  renderSections();
  renderRules();
  $('went-status').textContent = 'Saved. Anything to change shows beside its section when you build a class.';
}

// ---- Carrying the setup to another device ----

function saveFile() {
  const url = URL.createObjectURL(new Blob([toFile(localStorage)], { type: 'application/json' }));
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  el('a', { href: url, download: `playlist-builder-setup-${day}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  $('carry-status').textContent = 'Saved to your downloads. Send that file to the other device, open this page there and press Load setup from a file.';
}
async function loadFile(file) {
  if (!file) return;
  if (file.size > MOST_BYTES) throw new Error('That file is too big to be a setup file, so nothing was changed.');
  const { at, setup } = fromFile(await file.text());
  const when = Number.isNaN(at.getTime()) ? '' : ` from ${at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (!confirm(`Replace every class type and setup in this browser with the file’s${when}? Any class you haven’t saved to Spotify goes too. This can’t be undone.`)) return;
  clearTimeout(draftTimer);
  state.forgot = {};
  state.result = null; // or the class on show would be kept in the new setup
  showResultBox(false);
  replaceSetup(localStorage, setup);
  loadSettings();
  await openBuilder(false);
  $('carry-status').textContent = 'Loaded. This browser now has that setup.';
}

function renderTypes() {
  $('type').replaceChildren(...state.types.map((t) => el('option', { value: t.id, textContent: t.name })));
  $('type').value = state.type;
  $('type-remove').hidden = state.type === SIGNATURE;
  $('type-remove').textContent = `Remove ${typeName()}`;
  $('type-form').hidden = true;
}

function openType(id) {
  saveDraft();
  state.type = id;
  localStorage.setItem('pb.type', id);
  localStorage.setItem('pb.types', JSON.stringify(state.types));
  openSetup();
}

function addType() {
  const name = $('type-name').value.trim();
  if (!name) return;
  if (state.types.some((t) => t.name.toLowerCase() === name.toLowerCase())) return say(`There’s already a class type called ${name}.`, true);
  const type = { id: crypto.randomUUID(), name };
  state.types = [...state.types, type];
  openType(type.id);
  $('type').focus();
}

function removeType() {
  const name = typeName();
  if (!confirm(`Remove ${name} and its setup? This can’t be undone. Your Spotify playlists aren’t affected.`)) return;
  for (const key of ['pb.class', 'pb.exit', 'pb.extra', 'pb.length', 'pb.past', 'pb.fresh', 'pb.learned', 'pb.marks', 'pb.went', 'pb.draft']) localStorage.removeItem(keyFor(key));
  delete state.forgot[state.type];
  state.types = state.types.filter((t) => t.id !== state.type);
  state.result = null; // or it would be kept again
  openType(SIGNATURE);
  say(`Removed ${name}.`);
  $('type').focus();
}

$('signin').onclick = () => busy($('signin'), 'Opening Spotify…', spotify.signIn);
$('sample').onclick = () => openBuilder(true);
$('account').onclick = () => {
  if (!state.sample) spotify.signOut();
  state.tracks.clear();
  say('');
  if (state.sample && spotify.isSignedIn()) start();
  else show('welcome');
};
$('message-close').onclick = () => say('');
$('type').onchange = (e) => openType(e.target.value);
$('type-add').onclick = () => { $('type-form').hidden = false; $('type-name').value = ''; $('type-name').focus(); };
$('type-cancel').onclick = () => { $('type-form').hidden = true; $('type-add').focus(); };
$('type-remove').onclick = removeType;
$('type-form').onsubmit = (e) => { e.preventDefault(); addType(); };
$('length').onchange = () => { rescale(); showMix(); };
$('extra-on').onchange = (e) => { state.extra.on = e.target.checked; remember(); renderExtra(); };
$('fades').onchange = () => {
  localStorage.setItem('pb.fade', fadeChoice());
  renderFade();
  showMix();
};
$('mix-cut').onchange = () => {
  if ($('mix-cut').value.trim() === '') localStorage.removeItem('pb.mixcut'); // back to what's learned
  else localStorage.setItem('pb.mixcut', JSON.stringify(cutSeconds()));
  loadCut();
  renderFade();
};
$('mix-fix').onclick = () => busy($('mix-fix'), 'Looking…', findFix);
$('mix-plan').onclick = () => {
  document.querySelector('input[name=fade][value=mix]').checked = true;
  localStorage.setItem('pb.fade', 'mix');
  renderFade();
  showMix();
  say('Your next build will be planned for Spotify’s Mix.');
  $('mix-title').focus({ preventScroll: true });
};
$('clean').onchange = () => { localStorage.setItem('pb.clean', $('clean').checked ? 'on' : 'off'); renderRules(); renderStale(); };
$('name').oninput = keepDraft;
window.addEventListener('pagehide', saveDraft);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveDraft(); });
$('went-list').onchange = (e) => { $('went-status').textContent = ''; chooseWent(e.target.value); };
$('went-form').onsubmit = (e) => { e.preventDefault(); keepWent(); };
$('carry-save').onclick = saveFile;
$('carry-load').onclick = () => $('carry-file').click();
$('carry-file').onchange = async (e) => { await busy($('carry-load'), 'Loading…', () => loadFile(e.target.files[0])); e.target.value = ''; };
$('overflow').onchange = () => {
  localStorage.setItem('pb.overflow', $('overflow').checked ? 'on' : 'off');
  renderExit();
  renderOld(false);
  renderRules();
  if (state.result) changeOverflow();
};
$('add-section').onclick = () => {
  const section = { id: crypto.randomUUID(), name: '', songs: 1, playlist: '' };
  state.sections.push(section);
  remember();
  renderSections();
  openSection(section).querySelector('.field input').focus();
};
const showTop = (panel) => { scrollTo(0, 0); $(`${panel}-title`).focus({ preventScroll: true }); };
$('class-open').onclick = () => { showScreen('class'); if (!isWide()) $('menu').focus({ preventScroll: true }); };
$('past-open').onclick = () => { say(''); openPast(); if (!state.sample) openWent(); showTop(state.sample ? 'past' : 'went'); };
$('step-setup').onclick = () => showStep('setup');
$('step-class').onclick = () => showStep('class');
$('menu').onclick = () => $('menu').setAttribute('aria-expanded', $('screens').classList.toggle('open'));
document.addEventListener('click', (e) => { if (!e.target.closest('#menu, #screens')) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !$('screens').classList.contains('open')) return;
  closeMenu();
  $('menu').focus();
});
$('past-list').onchange = (e) => choosePast(e.target.value);
$('past-use').onclick = usePast;
$('past-edit').onclick = () => busy($('past-edit'), 'Opening…', editPast);
$('mix-open').onclick = () => { say(''); openMix(); showTop('mix'); };
$('mix-watch').onclick = watchSpotify;
$('mix-watch').hidden = !canWatch;
$('mix-shots').className = canWatch ? 'quiet' : 'primary';
$('mix-shots').textContent = canWatch ? 'Use screenshots instead' : 'Add screenshots';
$('mix-how').textContent = canWatch
  ? 'Open the playlist in Spotify, press the button and choose the Spotify window. Then just scroll down the playlist: you’ll hear a chime when every song is read. No screenshots needed, and nothing leaves this computer.'
  : 'Take screenshots of the playlist in Spotify, showing every song’s time, then add them all at once. The pictures stay on this device.';
$('mix-shots').onclick = () => $('mix-files').click();
$('mix-files').onchange = async (e) => { await readShots(e.target.files); e.target.value = ''; };
document.addEventListener('paste', (e) => {
  if ($('mix').hidden || $('chat').open || !e.clipboardData.files.length) return;
  e.preventDefault();
  readShots(e.clipboardData.files);
});
$('mix').ondragover = (e) => e.preventDefault();
$('mix').ondrop = (e) => { e.preventDefault(); readShots(e.dataTransfer.files); };
$('mix-list').onchange = (e) => chooseMix(e.target.value);
$('mix-end').onchange = (e) => { mixTimes().end = e.target.value; saveMix(); showMix(); };
$('mix-reload').onclick = () => chooseMix(state.mix.id);
$('mix-clear').onclick = clearMix;
$('radio-form').onsubmit = searchSongs;
$('radio-check').onclick = () => busy($('radio-check'), 'Looking…', () => findRadio(true));
$('radio-close').onclick = closeRadio;
// Back from Spotify: look without being asked. A failure here can wait for the button.
const cameBack = () => { if (state.radio && !document.hidden) findRadio(false).catch(() => {}); };
document.addEventListener('visibilitychange', cameBack);
window.addEventListener('focus', cameBack);
const buildClass = () => (wantsIdeas() ? buildFresh(true) : build());
$('build').onclick = () => busy($('build'), 'Building…', buildClass);
$('stale-build').onclick = () => busy($('stale-build'), 'Building…', () => (state.result?.allNew ? buildFresh(false) : buildClass()));
$('rules').ontoggle = renderRules;
$('learned-forget').onclick = () => {
  if (forgotten()) {
    state.learned = forgotten();
    delete state.forgot[state.type];
    localStorage.setItem(keyFor('pb.learned'), JSON.stringify(state.learned));
  } else {
    state.forgot[state.type] = state.learned;
    state.learned = {};
    localStorage.removeItem(keyFor('pb.learned'));
  }
  renderRules();
  $('learned-forget').focus();
};
$('fresh-open').onclick = openFresh;
$('fresh-close').onclick = () => { $('fresh').hidden = true; renderFresh(); $('fresh-open').focus(); };
$('fresh-style').oninput = (e) => { state.fresh.style = e.target.value; saveFresh(); };
$('fresh-form').onsubmit = (e) => { e.preventDefault(); busy(e.submitter ?? $('fresh-build'), 'Building…', () => buildFresh(false)); };
$('again').onclick = () => {
  say('');
  keepForUndo('shuffle', 'Undid the shuffle. The songs from before it are back.');
  for (const s of state.result.setup) s.byHand = false;
  const fit = fitAround(isLocked);
  state.result.overflow = []; // new songs after class too
  state.result.extras = [];
  setResult(fit);
  $('result-said').textContent = 'Shuffled the unlocked songs.';
  showResult();
};
$('undo').onclick = undo;
$('tracks').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.result?.choosing) closeSwap(state.result.choosing.uri);
});
$('save').onsubmit = (e) => {
  e.preventDefault();
  if (state.editing?.partial) return;
  startSave($('save-go'), false);
};
$('save-new').onclick = () => { if ($('save').reportValidity()) startSave($('save-new'), true); };

setUpFeedback(describePage, describeDetails);
watchPage('#chat, #chat-open, #shot-big');

/** The settings every class type shares. */
function loadSettings() {
  const kept = localStorage.getItem('pb.fade') || '0';
  const fade = [...document.querySelectorAll('input[name=fade]')].find((x) => x.value === kept);
  if (fade) fade.checked = true;
  $('overflow').checked = localStorage.getItem('pb.overflow') !== 'off';
  $('clean').checked = localStorage.getItem('pb.clean') === 'on';
  loadCut();
  renderFade();
}

async function start() {
  loadSettings();
  if (location.hostname === 'localhost') return location.replace('http://127.0.0.1:8888/');
  try {
    await spotify.completeSignIn();
    if (spotify.isSignedIn()) return await openBuilder(false);
  } catch (err) {
    say(err instanceof TypeError ? "Couldn't reach Spotify. Check your internet connection and reload." : err.message, true);
  }
  show('welcome');
}
start();
