import { CLASS_TOLERANCE_MS, SECTION_TOLERANCE_MS, fitClass, pickOverflow, swapOne } from './fit.js';
import * as spotify from './spotify.js';
import { samplePlaylists } from './sample.js';
import { refreshFeedback, setUpFeedback } from './feedback.js';

const MIN = 60_000;
const DEFAULTS = [
  { name: 'Warm-up', minutes: 9, playlist: '' },
  { name: 'Main work', minutes: 35, playlist: '' },
  { name: 'Cool-down', minutes: 6, playlist: '' },
];
const OVERFLOW_MS = 2 * MIN; // how far past its end a class can run
const $ = (id) => document.getElementById(id);

const state = {
  sample: false,
  playlists: [],
  sections: load(),
  tracks: new Map(), // playlist id -> songs
  result: null, // { plan, ends, ..., setup, overflow }: setup is the sections it was built from
  locked: new Set(),
  removed: new Set(),
  unsaved: null, // a playlist that was created but whose songs failed to save
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem('pb.sections'));
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* unreadable settings: start from the defaults */ }
  return structuredClone(DEFAULTS);
}
const remember = () => {
  if (!state.sample) localStorage.setItem('pb.sections', JSON.stringify(state.sections));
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
const color = (i) => `var(--s${i % 6})`;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { style, dataset, ...rest } = props;
  Object.assign(node, rest);
  for (const [k, v] of Object.entries(style ?? {})) node.style.setProperty(k, v);
  Object.assign(node.dataset, dataset);
  node.append(...children);
  return node;
}

function say(text, bad = false) {
  $('message').textContent = text;
  $('message').hidden = !text;
  $('message').classList.toggle('bad', bad);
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
  $('builder').hidden = view !== 'builder';
  $('account').hidden = view !== 'builder';
  $('account').textContent = state.sample ? 'Leave sample' : 'Sign out';
  refreshFeedback();
}

// ---- Setup form ----

const fadeSeconds = () => Number(document.querySelector('input[name=fade]:checked').value);
/**
 * Mix and Automix cut a different amount from every song, and Autoplay keeps the music going
 * after the last one, so no timing survives them.
 */
function spotifySettings(seconds) {
  return seconds
    ? `In Spotify, set crossfade to ${seconds} seconds and turn off Mix, Automix, Autoplay, shuffle and repeat, or class won't end on time.`
    : "In Spotify, turn off crossfade, Mix, Automix, Autoplay, shuffle and repeat, or class won't end on time.";
}
function renderFade() {
  const seconds = fadeSeconds();
  $('fade-title').textContent = seconds ? `Crossfade: ${seconds} seconds` : 'Crossfade: off';
  $('reminder').textContent = spotifySettings(seconds);
}
const classMinutes = () => {
  const picked = document.querySelector('input[name=length]:checked').value;
  return Number(picked === 'custom' ? $('custom').value : picked);
};
const sectionMinutes = () => state.sections.reduce((t, s) => t + s.minutes, 0);

/** Stretches the sections to a new class length; the longest one takes up the rounding. */
function rescale() {
  const length = classMinutes();
  const current = sectionMinutes();
  if (!Number.isInteger(length) || length < 10 || length > 180 || !current) return renderSum();
  for (const s of state.sections) s.minutes = Math.max(1, Math.round((s.minutes * length) / current));
  const longest = state.sections.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  longest.minutes = Math.max(1, longest.minutes + length - sectionMinutes());
  remember();
  renderSections();
}

function setupProblem() {
  const length = classMinutes();
  if (!Number.isInteger(length) || length < 10 || length > 180) return 'Choose a class length from 10 to 180 whole minutes.';
  if (state.sections.some((s) => !Number.isInteger(s.minutes) || s.minutes < 1)) return 'Give every section at least 1 whole minute.';
  const total = sectionMinutes();
  if (total !== length) return `Sections add up to ${total} min, but class is ${length} min.`;
  return '';
}

function renderSum() {
  const problem = setupProblem();
  $('sum').textContent = problem || `${sectionMinutes()} min in total`;
  $('sum').classList.toggle('bad', Boolean(problem));
}

function renderSections() {
  $('sections').replaceChildren(...state.sections.map((section, i) => {
    const label = section.name || `Section ${i + 1}`;
    const select = el('select', { ariaLabel: `Playlist for ${label}`, onchange: (e) => { section.playlist = e.target.value; remember(); } },
      el('option', { value: '', textContent: 'Choose a playlist' }),
      ...state.playlists.map((p) => el('option', { value: p.id, textContent: p.count == null ? p.name : `${p.name} (${p.count})` })));
    select.value = section.playlist;
    if (select.selectedIndex < 0) select.value = '';
    return el('li', { style: { '--c': color(i) } },
      el('input', { type: 'text', value: section.name, maxLength: 40, ariaLabel: `Name of section ${i + 1}`, oninput: (e) => { section.name = e.target.value; remember(); } }),
      el('label', { className: 'minutes' },
        el('input', { type: 'number', min: 1, max: 180, step: 1, value: section.minutes, ariaLabel: `Minutes for ${label}`, oninput: (e) => { section.minutes = Number(e.target.value); remember(); renderSum(); } }), ' min'),
      select,
      el('button', { className: 'icon quiet', textContent: '✕', ariaLabel: `Remove ${label}`, title: 'Remove section', disabled: state.sections.length === 1, onclick: () => { state.sections.splice(i, 1); remember(); renderSections(); } }));
  }));
  renderSum();
}

// ---- Building ----

async function tracksFor(id) {
  if (state.sample) return samplePlaylists.find((p) => p.id === id).tracks;
  if (!state.tracks.has(id)) state.tracks.set(id, await spotify.playlistTracks(id));
  return state.tracks.get(id);
}

async function build() {
  const problem = setupProblem();
  if (problem) throw new Error(problem);
  const missing = state.sections.findIndex((s) => !state.playlists.some((p) => p.id === s.playlist));
  if (missing >= 0) throw new Error(`Choose a playlist for ${state.sections[missing].name || `section ${missing + 1}`}.`);
  const setup = [];
  for (const [i, s] of state.sections.entries()) {
    setup.push({ name: s.name || `Section ${i + 1}`, targetMs: s.minutes * MIN, pool: await tracksFor(s.playlist) });
  }
  state.locked.clear();
  state.removed.clear();
  const fadeMs = fadeSeconds() * 1000;
  state.result = null;
  setResult(fitClass(setup, { fadeMs }), setup, fadeMs);
  $('name').value = `${classMinutes()} min class, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  $('result').hidden = false;
  $('result-title').focus();
}

function setResult(fit, setup = state.result.setup, fadeMs = state.result.fadeMs) {
  const before = state.result?.overflow ?? [];
  state.result = { ...fit, setup, fadeMs };
  state.result.overflow = overflowFor(before);
  state.unsaved = null;
  $('saved').textContent = '';
  renderResult();
}

/** The songs for when class runs over: the ones already there if they still work, else new ones. */
function overflowFor(before = []) {
  if (!$('overflow').checked) return [];
  const { plan, setup, fadeMs, totalMs, offMs } = state.result;
  const used = new Set(plan.flat().map((t) => t.uri));
  if (before.length && before.every((t) => !used.has(t.uri) && !state.removed.has(t.uri))) return before;
  // Crossfade starts the next song `fadeMs` early, and class may have landed a moment off its target.
  const needMs = OVERFLOW_MS - offMs + fadeMs;
  return pickOverflow(plan, setup.at(-1).pool, needMs, { fadeMs, exclude: state.removed });
}

function changeOverflow() {
  state.result.overflow = overflowFor();
  state.unsaved = null;
  $('saved').textContent = '';
  renderResult();
}

function swapOverflow(old) {
  state.removed.add(old.uri);
  changeOverflow();
  say(`Swapped out ${old.name}. Class itself stayed the same.`);
}

/** Picks new songs around the ones `keep(track, sectionIndex)` says to leave in place. */
function fitAround(keep, options) {
  const { plan, setup, fadeMs } = state.result;
  return fitClass(setup.map((s, i) => ({
    ...s,
    locked: plan[i].map((track, index) => ({ track, index })).filter((l) => keep(l.track, i)),
  })), { fadeMs, exclude: state.removed, ...options });
}
const isLocked = (track) => state.locked.has(track.uri);

function swap(sectionIndex, trackIndex) {
  const { plan, setup, fadeMs } = state.result;
  const old = plan[sectionIndex][trackIndex];
  state.removed.add(old.uri);
  state.locked.delete(old.uri);
  const one = swapOne(plan, sectionIndex, trackIndex, setup[sectionIndex].pool, setup.map((s) => s.targetMs),
    { fadeMs, exclude: state.removed });
  // Change as little as possible: one song, then this section, then the whole class.
  const section = one ? null : fitAround((t, i) => i !== sectionIndex || isLocked(t), { budgetMs: 300 });
  if (one) {
    setResult(one);
    say(`Swapped out ${old.name}. Everything else stayed the same.`);
  } else if (section.ok) {
    setResult(section);
    say(`Swapped out ${old.name}. Other songs in ${setup[sectionIndex].name} changed too, to keep the timing.`);
  } else {
    setResult(fitAround(isLocked));
    say(`Swapped out ${old.name}. Other unlocked songs changed too, to keep the timing.`);
  }
}

function songRow(track, start, ...buttons) {
  const name = track.url?.startsWith('https://open.spotify.com/')
    ? el('a', { href: track.url, target: '_blank', rel: 'noopener', textContent: track.name })
    : track.name;
  return el('li', {},
    el('span', { className: 'time', textContent: clock(start) }),
    el('span', { className: 'song' }, name, el('small', { textContent: `${track.artist} · ${clock(track.durationMs)}` })),
    ...buttons);
}

function overflowGroup(tracks, at) {
  const last = state.result.setup.length - 1;
  const rows = tracks.map((track) => {
    const start = at;
    at += track.durationMs - state.result.fadeMs;
    return songRow(track, start, el('button', { className: 'swap-only', textContent: 'Swap', ariaLabel: `Swap ${track.name}`, onclick: () => { swapOverflow(track); $('result-title').focus(); } }));
  });
  const note = tracks.length ? 'stop the music when class ends' : `no songs left in the ${state.result.setup[last].name} playlist: add a few and build again`;
  return el('div', { className: 'group', style: { '--c': color(last) } },
    el('h3', {}, 'If class runs over', el('small', { className: tracks.length ? '' : 'off', textContent: note })),
    el('ul', {}, ...rows));
}

function renderResult() {
  const { plan, setup, fadeMs, ends, ok, totalMs, offMs, overflow } = state.result;
  $('result-title').textContent = `${clock(totalMs)}, ${offBy(offMs)}`;
  $('result-title').classList.toggle('off', Math.abs(offMs) > CLASS_TOLERANCE_MS);
  $('result-note').textContent = ok
    ? 'Section changes fall on the song change closest to your plan.'
    : 'This is the closest fit. Add songs to the playlists marked below, unlock a song, or change the section times.';

  let at = 0;
  const bars = [];
  const groups = plan.map((tracks, i) => {
    const off = Math.abs(ends[i].offMs) > SECTION_TOLERANCE_MS || !tracks.length;
    const rows = tracks.map((track, j) => {
      const start = at;
      at += track.durationMs - fadeMs;
      bars.push(el('span', { className: j ? '' : 'first', style: { '--c': color(i), 'flex-grow': track.durationMs, 'flex-basis': 0 } }));
      const locked = state.locked.has(track.uri);
      const lock = el('button', { textContent: locked ? 'Locked' : 'Lock', ariaLabel: `Lock ${track.name}`, onclick: () => {
        state.locked[locked ? 'delete' : 'add'](track.uri);
        renderResult();
        document.querySelector(`[data-lock="${CSS.escape(track.uri)}"]`)?.focus();
      }, dataset: { lock: track.uri } });
      lock.setAttribute('aria-pressed', locked);
      return songRow(track, start, lock,
        el('button', { textContent: 'Swap', ariaLabel: `Swap ${track.name}`, onclick: () => { swap(i, j); $('result-title').focus(); } }));
    });
    return el('div', { className: 'group', style: { '--c': color(i) } },
      el('h3', {}, setup[i].name, el('small', { className: off ? 'off' : '', textContent: tracks.length ? `ends ${clock(ends[i].actualMs)}, ${offBy(ends[i].offMs)}` : 'no songs available' })),
      el('ul', {}, ...rows));
  });
  if ($('overflow').checked && totalMs) groups.push(overflowGroup(overflow, totalMs - fadeMs));
  $('timeline').replaceChildren(...bars);
  $('tracks').replaceChildren(...groups);
  const saveButton = $('save').querySelector('button');
  saveButton.disabled = state.sample || !totalMs;
  saveButton.title = state.sample ? 'Sign in with Spotify to save' : '';
}

async function save() {
  const { plan, setup, fadeMs, totalMs, overflow } = state.result;
  const fade = fadeMs ? `${fadeMs / 1000} second crossfade` : 'no crossfade';
  const uris = [...plan.flat(), ...overflow].map((t) => t.uri);
  const extra = overflow.length ? ', then music in case class runs over' : '';
  // If songs failed to save last time, finish that playlist instead of making a second one.
  state.unsaved ??= {
    playlist: await spotify.createPlaylist($('name').value.trim(), `${clock(totalMs)}: ${setup.map((s) => s.name).join(', ')}${extra}. Timed for ${fade}.`),
    done: 0,
  };
  const pending = state.unsaved;
  while (pending.done < uris.length) {
    await spotify.addTracks(pending.playlist.id, uris.slice(pending.done, pending.done + 100));
    pending.done += 100;
  }
  state.unsaved = null;
  const link = pending.playlist.external_urls?.spotify;
  $('saved').replaceChildren('Saved. ',
    link?.startsWith('https://open.spotify.com/') ? el('a', { href: link, target: '_blank', rel: 'noopener', textContent: `Open ${pending.playlist.name}` }) : pending.playlist.name,
    `. ${spotifySettings(fadeMs / 1000)}`);
}

/** What's on the page, for a feedback report. Section names and times, never playlists or songs. */
function describePage() {
  const { result } = state;
  const lines = [
    `Screen: ${$('builder').hidden ? 'welcome' : state.sample ? 'builder, made-up songs' : 'builder'}`,
    `Class: ${classMinutes()} min, ${spotifyFade()}, ${$('overflow').checked ? 'music if it runs over' : 'no overflow'}`,
    `Sections: ${state.sections.map((s, i) => `${s.name || `Section ${i + 1}`} ${s.minutes} min${s.playlist ? '' : ' (no playlist)'}`).join(', ')}`,
  ];
  if (result) {
    lines.push(`Result: ${clock(result.totalMs)}, ${offBy(result.offMs)}, ${result.plan.flat().length} songs, ${state.locked.size} locked, ${state.removed.size} swapped out`);
  }
  if (!$('message').hidden) lines.push(`Message showing: ${$('message').textContent}`);
  lines.push(`Window: ${innerWidth}×${innerHeight}`, `Browser: ${navigator.userAgent}`);
  return lines.join('\n');
}
const spotifyFade = () => (fadeSeconds() ? `${fadeSeconds()} second crossfade` : 'no crossfade');

// ---- Wiring ----

async function openBuilder(sample) {
  state.sample = sample;
  state.playlists = sample ? samplePlaylists : await spotify.myPlaylists();
  state.sections = sample ? DEFAULTS.map((s, i) => ({ ...s, playlist: samplePlaylists[i].id })) : load();
  state.result = null;
  $('result').hidden = true;
  const minutes = sectionMinutes();
  const preset = document.querySelector(`input[name=length][value="${minutes}"]`);
  (preset ?? document.querySelector('input[name=length][value=custom]')).checked = true;
  if (!preset) $('custom').value = minutes;
  $('custom-wrap').hidden = Boolean(preset);
  renderSections();
  show('builder');
  say(sample ? 'These are made-up songs, so nothing can be saved or played.' : '');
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
$('lengths').onchange = (e) => {
  if (e.target.name === 'length') $('custom-wrap').hidden = e.target.value !== 'custom';
  rescale();
};
$('fades').onchange = () => {
  localStorage.setItem('pb.fade', fadeSeconds());
  renderFade();
};
$('overflow').onchange = () => {
  localStorage.setItem('pb.overflow', $('overflow').checked ? 'on' : 'off');
  if (state.result) changeOverflow();
};
$('add-section').onclick = () => {
  state.sections.push({ name: '', minutes: 5, playlist: '' });
  remember();
  renderSections();
  $('sections').lastElementChild.querySelector('input').focus();
};
$('build').onclick = () => busy($('build'), 'Building…', build);
$('again').onclick = () => {
  say('');
  const fit = fitAround(isLocked);
  state.result.overflow = []; // new songs after class too
  setResult(fit);
};
$('save').onsubmit = (e) => {
  e.preventDefault();
  busy(e.submitter, 'Saving…', save);
};

setUpFeedback(describePage);

async function start() {
  const fade = document.querySelector(`input[name=fade][value="${Number(localStorage.getItem('pb.fade'))}"]`);
  if (fade) fade.checked = true;
  renderFade();
  $('overflow').checked = localStorage.getItem('pb.overflow') !== 'off';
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
