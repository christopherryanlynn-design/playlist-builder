// What was done on the page lately: each press, choice and message. A feedback message brings the latest, and
// each record for the server's log brings the ones since the last. Names read from Spotify are never in it.
import { withoutNames } from './names.js';

const KEY = 'pb.steps';
const TAKEN = 'pb.taken'; // when the last step that's in a record was taken
const MOST = 300; // steps kept
const LONGEST = 200; // characters in one

localStorage.removeItem('pb.log'); // steps from before Spotify's names were left out
let steps = [];
let last = ''; // as it was said, since two songs' steps can read the same without their names
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (Array.isArray(saved)) steps = saved;
} catch { /* unreadable: start again */ }

/** Adds a step, unless it only repeats the last one. */
export function note(text) {
  const said = withoutNames(text).slice(0, LONGEST);
  if (!said || last === text) return;
  last = text;
  steps = [...steps, [Math.max(Date.now(), (steps.at(-1)?.[0] ?? 0) + 1), said]].slice(-MOST); // no two at once, so one can be marked as the last taken
  try {
    localStorage.setItem(KEY, JSON.stringify(steps));
  } catch { /* storage is full or off: this visit's steps are still here */ }
}

/** The steps since the last time this was called, oldest first: [[when, text]]. */
export function newSteps() {
  const after = Number(localStorage.getItem(TAKEN)) || 0;
  const mine = steps.filter(([at]) => at > after);
  if (mine.length) localStorage.setItem(TAKEN, mine.at(-1)[0]);
  return mine;
}

/** The latest steps that fit in `room` characters, oldest first, one to a line. */
export function recent(room) {
  const lines = [];
  for (const [at, text] of steps.slice().reverse()) {
    const line = `${new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}: ${text}`;
    room -= line.length + 1;
    if (room < 0) break;
    lines.unshift(line);
  }
  return lines.join('\n');
}

/** The words in something, with a space between its parts, or a name could run into the word beside it and not be known. */
function textOf(e) {
  if (!e) return '';
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  const parts = [];
  while (walk.nextNode()) parts.push(walk.currentNode.data);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
/** What a button or box is called on the page. */
export function nameOf(e) {
  const by = e.getAttribute('aria-labelledby');
  const own = e.ariaLabel || (by && textOf(document.getElementById(by))) || textOf(e.labels?.[0]) || (e.matches('button') ? textOf(e) : '') || e.id;
  const group = e.type === 'radio' && e.closest('[role=radiogroup], fieldset');
  const groupName = group && (group.ariaLabel || textOf(group.querySelector('legend')));
  if (e.type === 'radio' && !groupName) return `${e.name}: ${own}`;
  return groupName ? `${groupName}: ${own}` : own;
}
/** One press or change, in words. */
export function stepOf(e) {
  if (e.matches('button')) {
    const shows = textOf(e);
    const name = nameOf(e);
    return `Pressed ${name}${/^\W*$/.test(shows) || name.startsWith(shows) ? '' : ` (it said ${shows})`}`; // Lock says Locked once it's on
  }
  if (e.type === 'radio') return `Chose ${nameOf(e)}`;
  if (e.type === 'checkbox') return `${e.checked ? 'Ticked' : 'Unticked'} ${nameOf(e)}`;
  if (e.type === 'file') return `Added ${e.files.length} picture${e.files.length === 1 ? '' : 's'}`;
  return `Set ${nameOf(e)} to ${e.matches('select') ? textOf(e.selectedOptions[0]) || 'nothing' : e.value || 'nothing'}`;
}

/** Starts watching the page. Nothing inside `leaveOut` is noted. `onError` is told, in words, when the page itself goes wrong. */
export function watchPage(leaveOut, onError) {
  const wrong = (text) => { note(text); onError(text); };
  // Caught on the way down, before the page answers by redrawing what was pressed.
  const see = (kind, what) => document.addEventListener(kind, (e) => {
    const on = e.target.closest?.(what);
    if (on && !on.closest(leaveOut)) note(stepOf(on));
  }, true);
  see('click', 'button');
  see('change', 'input, select, textarea');
  window.addEventListener('error', (e) => { if (e.message) wrong(`Page error: ${e.message} (${e.filename?.split('/').pop()}:${e.lineno})`); });
  window.addEventListener('unhandledrejection', (e) => wrong(`Page error: ${e.reason?.message ?? e.reason}`));
  note('Opened the page');
}
