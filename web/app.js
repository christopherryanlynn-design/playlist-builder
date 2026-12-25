import { CLASS_TOLERANCE_MS, fitClass, pickOverflow, swapOne } from './fit.js';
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
const RADIO = '+radio'; // the choice in a section's list that opens the Radio steps
const $ = (id) => document.getElementById(id);

const state = {
  sample: false,
  playlists: [],
  sections: load(),
  tracks: new Map(), // playlist id -> songs
  result: null, // { plan, ends, ..., setup, fadeMs, classMs, overflow }: setup is the sections it was built from
  radio: null, // the section waiting for a playlist made from a song's Radio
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
  if (state.sample) return;
  localStorage.setItem('pb.sections', JSON.stringify(state.sections));
  localStorage.setItem('pb.length', classMinutes());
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
const sectionTime = (s) => showSpan(s.minutes, s.max);
const labelOf = (s) => s.name || `Section ${state.sections.indexOf(s) + 1}`;
const total = (sections, of) => sections.reduce((t, s) => t + Math.round(of(s) * 60), 0) / 60;
const least = () => total(state.sections, (s) => s.minutes);
const most = () => total(state.sections, (s) => (isRange(s) ? s.max : s.minutes));

/** Stretches the fixed sections to a new class length; the longest one takes up the rounding. */
function rescale() {
  const length = classMinutes();
  const fixed = state.sections.filter((s) => !isRange(s));
  const ranges = state.sections.filter(isRange);
  const current = total(fixed, (s) => s.minutes);
  const min = length - total(ranges, (s) => s.max);
  const max = length - total(ranges, (s) => s.minutes);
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

function setupProblem() {
  const length = classMinutes();
  if (!Number.isInteger(length) || length < 10 || length > 180) return 'Choose a class length from 10 to 180 whole minutes.';
  for (const s of state.sections) {
    if (!(s.minutes > 0)) return `Give ${labelOf(s)} a time, like 5 or 1:30.`;
    if (s.max !== undefined && !(s.max >= s.minutes)) return `${labelOf(s)}: the second time should be longer than the first, like 1:30 to 2.`;
  }
  if (length < least() || length > most()) return `Sections add up to ${showSpan(least(), most())}, but class is ${length} min.`;
  return '';
}

function renderSum() {
  const problem = setupProblem();
  $('sum').textContent = problem || `${showSpan(least(), most())} in total`;
  $('sum').classList.toggle('bad', Boolean(problem));
}

function renderSections() {
  $('sections').replaceChildren(...state.sections.map((section, i) => {
    const label = labelOf(section);
    const pick = (e) => {
      if (e.target.value === RADIO) {
        e.target.value = section.playlist;
        if (e.target.selectedIndex < 0) e.target.value = '';
        return openRadio(section);
      }
      section.playlist = e.target.value;
      remember();
    };
    const time = (key, props) => el('input', { type: 'text', autocomplete: 'off', maxLength: 6, value: showTime(section[key]), ...props });
    const select = el('select', { ariaLabel: `Playlist for ${label}`, onchange: pick },
      el('option', { value: '', textContent: 'Choose a playlist' }),
      ...state.playlists.map((p) => el('option', { value: p.id, textContent: p.count == null ? p.name : `${p.name} (${p.count})` })),
      ...(state.sample ? [] : [el('option', { value: RADIO, textContent: '+ Make one from a song’s Radio' })]));
    select.value = section.playlist;
    if (select.selectedIndex < 0) select.value = '';
    return el('li', { style: { '--c': color(i) } },
      el('input', { type: 'text', value: section.name, maxLength: 40, ariaLabel: `Name of section ${i + 1}`, oninput: (e) => { section.name = e.target.value; remember(); } }),
      el('span', { className: 'minutes' },
        time('minutes', { ariaLabel: `Time for ${label}, or the shortest it can be`, oninput: (e) => { section.minutes = parseTime(e.target.value); remember(); renderSum(); } }), ' to ',
        time('max', { placeholder: 'max', ariaLabel: `Longest ${label} can be, if it can vary`, oninput: (e) => { section.max = e.target.value.trim() ? parseTime(e.target.value) : undefined; remember(); renderSum(); } }), ' min'),
      select,
      el('button', { className: 'icon quiet', textContent: '✕', ariaLabel: `Remove ${label}`, title: 'Remove section', disabled: state.sections.length === 1, onclick: () => { if (state.radio === section) closeRadio(); state.sections.splice(i, 1); remember(); renderSections(); } }));
  }));
  renderSum();
}

// ---- A playlist from a song's Radio ----
// Spotify doesn't let apps read Radio or recommend songs, so she saves the Radio as her own playlist
// in Spotify and this page picks it up.

function openRadio(section) {
  state.radio = section;
  $('radio-title').textContent = `${labelOf(section)}: start from a song’s Radio`;
  $('radio').hidden = false;
  $('radio-title').focus();
}
function closeRadio() {
  state.radio = null;
  $('radio').hidden = true;
}

let looking = null;
/** Looks for a playlist made since the list was last read, and gives it to the waiting section. */
function findRadio(asked) {
  looking ??= (async () => {
    const had = new Set(state.playlists.map((p) => p.id));
    const lists = await spotify.myPlaylists();
    const section = state.radio;
    if (!section || state.sample) return;
    const added = lists.filter((p) => !had.has(p.id));
    const mine = added.filter((p) => !p.bySpotify);
    if (added.length) {
      state.playlists = lists;
      state.tracks.clear();
      if (mine.length === 1) section.playlist = mine[0].id;
      remember();
      renderSections();
    }
    if (mine.length === 1) {
      closeRadio();
      say(`${labelOf(section)} now uses ${mine[0].name}.`);
    } else if (mine.length) {
      closeRadio();
      say(`Found ${mine.length} new playlists. Choose one for ${labelOf(section)}.`);
    } else if (added.length) {
      say(`${added[0].name} still belongs to Spotify, so its songs can’t be read. Copy it into a new playlist of your own (step 2).`, true);
    } else if (asked) {
      say('No new playlist yet. Spotify can take a few seconds, so try again.');
    }
  })().finally(() => { looking = null; });
  return looking;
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
  if (missing >= 0) throw new Error(`Choose a playlist for ${labelOf(state.sections[missing])}.`);
  const setup = [];
  const ms = (minutes) => Math.round(minutes * MIN);
  for (const s of state.sections) {
    const targetMs = isRange(s) ? { min: ms(s.minutes), max: ms(s.max) } : ms(s.minutes);
    setup.push({ name: labelOf(s), targetMs, pool: await tracksFor(s.playlist) });
  }
  state.locked.clear();
  state.removed.clear();
  const fadeMs = fadeSeconds() * 1000;
  state.result = null;
  const classMs = ms(classMinutes());
  setResult(fitClass(setup, { fadeMs, classMs }), { setup, fadeMs, classMs });
  $('name').value = `${classMinutes()} min class, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  $('result').hidden = false;
  $('result-title').focus();
}

function setResult(fit, { setup, fadeMs, classMs } = state.result) {
  const before = state.result?.overflow ?? [];
  state.result = { ...fit, setup, fadeMs, classMs };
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
  const { plan, setup, fadeMs, classMs } = state.result;
  return fitClass(setup.map((s, i) => ({
    ...s,
    locked: plan[i].map((track, index) => ({ track, index })).filter((l) => keep(l.track, i)),
  })), { fadeMs, classMs, exclude: state.removed, ...options });
}
const isLocked = (track) => state.locked.has(track.uri);

function swap(sectionIndex, trackIndex) {
  const { plan, setup, fadeMs, classMs } = state.result;
  const old = plan[sectionIndex][trackIndex];
  state.removed.add(old.uri);
  state.locked.delete(old.uri);
  const one = swapOne(plan, sectionIndex, trackIndex, setup[sectionIndex].pool, setup.map((s) => s.targetMs),
    { fadeMs, classMs, exclude: state.removed });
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

/** A range shows its length, since that's what the studio sets; a fixed section shows when it ends. */
function sectionNote({ actualMs, lengthMs, offMs, ok }, { targetMs }) {
  if (!targetMs.max) return `ends ${clock(actualMs)}, ${offBy(offMs)}`;
  return `${clock(lengthMs)} long, ${ok ? `within ${clock(targetMs.min)} to ${clock(targetMs.max)}` : offBy(offMs)}`;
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
    const off = !ends[i].ok || !tracks.length;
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
      el('h3', {}, setup[i].name, el('small', { className: off ? 'off' : '', textContent: tracks.length ? sectionNote(ends[i], setup[i]) : 'no songs available' })),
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
    `Sections: ${state.sections.map((s) => `${labelOf(s)} ${sectionTime(s)}${s.playlist ? '' : ' (no playlist)'}`).join(', ')}`,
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
  const minutes = (!sample && Number(localStorage.getItem('pb.length'))) || Math.round(least()) || 50;
  closeRadio();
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
$('radio-check').onclick = () => busy($('radio-check'), 'Looking…', () => findRadio(true));
$('radio-close').onclick = closeRadio;
// Back from Spotify: look without being asked. A failure here can wait for the button.
const cameBack = () => { if (state.radio && !document.hidden) findRadio(false).catch(() => {}); };
document.addEventListener('visibilitychange', cameBack);
window.addEventListener('focus', cameBack);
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
