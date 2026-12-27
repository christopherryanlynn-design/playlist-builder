// What was done on the page lately: each press, choice and message, so a feedback message can show how
// it got there. Kept in this browser only, until a message is sent.

const KEY = 'pb.log';
const MOST = 300; // steps kept
const LONGEST = 200; // characters in one

let steps = [];
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (Array.isArray(saved)) steps = saved;
} catch { /* unreadable: start again */ }

/** Adds a step, unless it only repeats the last one. */
export function note(text) {
  const said = text.replace(/\s+/g, ' ').trim().slice(0, LONGEST);
  if (!said || steps.at(-1)?.[1] === said) return;
  steps = [...steps, [Date.now(), said]].slice(-MOST);
  try {
    localStorage.setItem(KEY, JSON.stringify(steps));
  } catch { /* storage is full or off: this visit's steps are still here */ }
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

const textOf = (e) => e?.textContent.replace(/\s+/g, ' ').trim() ?? '';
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

/** Starts watching the page. Nothing inside `leaveOut` is noted. */
export function watchPage(leaveOut) {
  // Caught on the way down, before the page answers by redrawing what was pressed.
  const see = (kind, what) => document.addEventListener(kind, (e) => {
    const on = e.target.closest?.(what);
    if (on && !on.closest(leaveOut)) note(stepOf(on));
  }, true);
  see('click', 'button');
  see('change', 'input, select, textarea');
  window.addEventListener('error', (e) => { if (e.message) note(`Page error: ${e.message} (${e.filename?.split('/').pop()}:${e.lineno})`); });
  window.addEventListener('unhandledrejection', (e) => note(`Page error: ${e.reason?.message ?? e.reason}`));
  note('Opened the page');
}
