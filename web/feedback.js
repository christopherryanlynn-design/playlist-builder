// The Feedback window: sends what someone types to the household server, which logs it as a ticket.
// Each ticket is a thread. What's typed in one is added to its ticket; a new message makes a new ticket.
import { pictureFromFile, pictureOfPage } from './screenshot.js';
import { accessToken, isSignedIn, signIn } from './spotify.js';

// Where reports go, e.g. https://example.com/ask/playlist. Empty hides the window. The same
// address must also be in connect-src in index.html.
const ENDPOINT = 'https://catseye.taildbb43c.ts.net/ask/playlist';
const DRAFT = 'pb.feedback';
const SEEN = 'pb.seen';
const PIN = 'pb.pin'; // 'open' or 'closed' when she's pinned the window to the side, else nothing
const ROOM = matchMedia('(min-width: 1100px)'); // wide enough for the page and the rail side by side
const READ_MS = 20_000;
const NOT_LOADED = 'Your messages couldn’t be loaded. You can still send a new one.';
const HELLO = 'What went wrong, or what would make this better?';
const TIMEOUT_MS = 60_000;
const OFFLINE = "Couldn't reach the feedback server. Your message is still here, so press Send again in a minute.";
const RETRY = 'Here’s the screenshot.'; // the message that goes with a second try
const $ = (id) => document.getElementById(id);

let about = () => '';
let details = () => '';
let endpoint = ENDPOINT;
let threads = []; // her tickets as last read: [{ report, title, done, at, todo: { text, closes }, messages: [{ who, text, reply, shots: [picture id] }] }]
const pictures = new Map(); // picture id -> its data URL, once loaded. One just sent is its own id.
let reading = 0; // counts reads, so an answer that a newer read or message has overtaken is dropped
let open = ''; // the ticket whose thread is on show, or '' for a new message
let shot = ''; // the screenshot to send, a JPEG data URL
let pending = null; // { id, text, report }: kept until it's sent, so sending again can't log it twice
const shots = new Map(); // ticket or '' -> a screenshot waiting there while another thread is on show

const read = (store, key, empty) => {
  try {
    return JSON.parse(store.getItem(key)) ?? empty;
  } catch {
    return empty;
  }
};
const nameOf = (t) => t?.title || 'Your message';
/** What a ticket waits on her for: { text, closes }. `closes` is false for a question, which only moves it on. */
const todoOf = (t) => (t && !t.done && t.todo) || null;
const stateOf = (t) => {
  if (t.done) return '✓ Done';
  const todo = todoOf(t);
  return todo ? (todo.closes ? 'Your turn' : 'Needs your answer') : 'Open';
};
/** What's left for her to do, in words. */
const waiting = () => {
  const n = threads.filter(todoOf).length;
  if (n) return `${n} ${n === 1 ? 'ticket needs' : 'tickets need'} something from you.`;
  return threads.every((t) => t.done) ? 'No open tickets.' : '';
};
const todoLabel = (todo) => (todo.closes ? 'To close this' : 'Please answer');
const find = (id) => threads.find((t) => t.report === id);
/** Ticket -> how many replies she has seen there. */
const seen = () => read(localStorage, SEEN, {});
const replies = (t) => t.messages.filter((m) => m.reply).length;

/** Posts to the household server. Also carries the style prompt (see styleIdeas in app.js). */
export async function ask(body, ms) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  return { status: res.status, ok: res.ok, data: await res.json().catch(() => ({})) };
}

/** Reads her tickets again. They live in Task Master; nothing is kept here but how many replies she's seen. */
async function readThreads() {
  const turn = ++reading;
  $('chat-list-status').textContent = threads.length ? waiting() : 'Loading your messages…';
  let problem = '';
  try {
    const { ok, data } = await ask({ threads: true }, READ_MS);
    if (turn !== reading) return;
    if (ok && data.ok) threads = data.threads;
    else problem = data.say || NOT_LOADED;
  } catch (err) {
    if (turn !== reading) return;
    problem = err.status === 401 ? 'Your Spotify sign-in has expired. Sign in again.' : NOT_LOADED;
  }
  $('chat-list-status').textContent = problem || (threads.length ? waiting() : 'Nothing sent yet.');
  if (!$('chat-threads').hidden) renderList();
  else if (!$('chat-form').hidden) label();
}
/** Ticket or '' -> words typed there and not sent yet. */
const drafts = () => read(sessionStorage, DRAFT, {});
const saveDraft = (id, text) => sessionStorage.setItem(DRAFT, JSON.stringify({ ...drafts(), [id]: text || undefined }));
const unbroken = (text) => text.replace(/PDJ-[A-Z]+-\d+/g, (id) => id.replaceAll('-', '\u2011')); // never split a number across lines

function bubble(text, who) {
  const p = document.createElement('p');
  p.className = who;
  p.textContent = unbroken(text);
  $('chat-log').append(p);
  p.scrollIntoView({ block: 'nearest' });
  return p;
}

/** A message, and the screenshots sent with it. */
function message({ text, who, shots: sent = [] }) {
  bubble(text, who);
  for (const id of sent) showSent(id);
}

/** A screenshot she sent, as a small picture that opens big. */
async function showSent(id) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'sent-shot', disabled: true, textContent: 'Loading screenshot…' });
  $('chat-log').append(button);
  const url = id.startsWith('data:') ? id : pictures.get(id) ?? await loadPicture(id);
  if (!url) return void (button.textContent = 'Screenshot couldn’t be loaded');
  button.disabled = false;
  button.ariaLabel = 'Open the screenshot you sent';
  button.replaceChildren(Object.assign(document.createElement('img'), { src: url, alt: '' }));
  button.onclick = () => {
    $('shot-big-img').src = url;
    $('shot-big').showModal();
    $('shot-big-view').scrollTop = 0;
  };
}
async function loadPicture(id) {
  try {
    const { ok, data } = await ask({ picture: id }, READ_MS);
    if (!ok || !data.ok) return '';
    pictures.set(id, `data:image/jpeg;base64,${data.picture}`);
    return pictures.get(id);
  } catch {
    return '';
  }
}

function showList() {
  shots.set(open, shot);
  $('chat-threads').hidden = false;
  $('chat-log').hidden = $('chat-form').hidden = $('chat-back').hidden = $('chat-ref').hidden = true;
  $('chat-title').textContent = 'Feedback';
  renderList();
  readThreads();
}
const inList = (id) => $('chat-threads').querySelector(`[data-id="${CSS.escape(id)}"]`);
function renderList() {
  const focused = $('chat-threads').contains(document.activeElement) && document.activeElement.dataset.id;
  const had = seen();
  const hasNew = (t) => replies(t) > (had[t.report] ?? 0);
  // The ones waiting on her come first; otherwise the server's order, newest first.
  const inOrder = [...threads.filter(todoOf), ...threads.filter((t) => !todoOf(t))];
  const row = (t) => {
    const button = document.createElement('button');
    const day = new Date(t.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const isNew = hasNew(t);
    const note = [unbroken(t.report), stateOf(t), isNew && 'New reply', day].filter(Boolean).join(' · ');
    const todo = todoOf(t);
    const step = todo && `${todoLabel(todo)}: ${unbroken(todo.text)}`;
    for (const [tag, text] of [['b', nameOf(t)], ['small', note], step && ['span', step]].filter(Boolean)) {
      button.append(Object.assign(document.createElement(tag), { textContent: text }));
    }
    button.classList.toggle('new', isNew);
    button.dataset.id = t.report;
    button.onclick = () => showThread(t.report);
    const li = document.createElement('li');
    li.append(button);
    return li;
  };
  // Done ones are folded away, once she's seen every reply there.
  const away = (t) => t.done && !hasNew(t);
  const done = inOrder.filter(away);
  $('chat-list').replaceChildren(...inOrder.filter((t) => !away(t)).map(row));
  $('chat-done-list').replaceChildren(...done.map(row));
  $('chat-done').hidden = !done.length;
  $('chat-done-count').textContent = `Done (${done.length})`;
  if (focused) inList(focused)?.focus();
}

/** One ticket's thread, or a new message (''). */
function showThread(id) {
  open = id;
  $('chat-threads').hidden = true;
  $('chat-log').hidden = $('chat-form').hidden = false;
  $('chat-log').replaceChildren();
  const thread = find(id);
  for (const m of thread?.messages ?? [{ who: 'them', text: HELLO }]) message(m);
  $('chat-log').scrollTop = $('chat-log').scrollHeight;
  if (thread) localStorage.setItem(SEEN, JSON.stringify({ ...seen(), [id]: replies(thread) }));
  $('chat-text').value = drafts()[id] ?? '';
  setShot(shots.get(id) ?? '');
  $('chat-status').textContent = '';
  label();
  $('chat-text').focus();
}

/** Says which ticket the next message goes to: its name, with the number in small print. */
function label() {
  const thread = find(open);
  $('chat-title').textContent = open ? nameOf(thread) : 'New message';
  $('chat-ref').hidden = !open;
  $('chat-ref').textContent = [unbroken(open), thread && stateOf(thread)].filter(Boolean).join(' · ');
  const todo = todoOf(thread);
  $('chat-todo').hidden = !todo;
  $('chat-todo-label').textContent = todo ? todoLabel(todo) : '';
  $('chat-todo-text').textContent = todo ? unbroken(todo.text) : '';
  $('chat-todo-next').hidden = !todo?.closes;
  $('chat-state').textContent = thread?.done ? 'This one is marked done. Writing here opens it again.' : '';
  $('chat-note').textContent = `${open ? 'Adds to this ticket. ' : ''}Your setup, songs and latest steps on the page are sent too.`;
  $('chat-back').hidden = false;
}

/** The button is there whenever there's a server, and says so when nobody is signed in. */
export function refreshFeedback() {
  $('chat-open').hidden = !endpoint || $('chat').open;
  $('chat-open').textContent = isSignedIn() ? 'Feedback' : 'Feedback (not signed in)';
  if (localStorage.getItem(PIN) === 'open' && ROOM.matches && isSignedIn() && !$('chat').open && endpoint) {
    const at = document.activeElement;
    openChat(); // it was on show at the side last time
    at?.focus?.();
    if (document.activeElement !== at) document.activeElement?.blur();
  }
  layOut();
  if ($('chat').open && !isSignedIn() && !$('chat-send').disabled) showSignIn();
}

/** Pinned, the window is a rail down the right side. Without room for one, it floats as usual. */
function layOut() {
  const pinned = Boolean(localStorage.getItem(PIN));
  document.documentElement.classList.toggle('pinned', pinned && ROOM.matches && $('chat').open);
  $('chat-pin').hidden = !ROOM.matches;
  $('chat-pin').textContent = pinned ? 'Unpin' : 'Pin to side';
}
function togglePin() {
  if (localStorage.getItem(PIN)) localStorage.removeItem(PIN);
  else localStorage.setItem(PIN, 'open');
  layOut();
}

function openChat() {
  $('chat').show();
  if (localStorage.getItem(PIN)) localStorage.setItem(PIN, 'open');
  refreshFeedback();
  if ($('chat-send').disabled) return; // still sending: leave it on show
  if (!isSignedIn()) return $('chat-signin-go').focus();
  shots.set(open, shot);
  // Go back to unsent words. Otherwise start from the list, so a new problem gets its own ticket.
  if ($('chat-text').value.trim() || shot) showThread(open);
  else {
    showList();
    $('chat-new').focus();
  }
}

/** Nothing can be sent until Spotify can say who it's from. Unsent words wait in the drafts. */
function showSignIn() {
  $('chat-title').textContent = 'Feedback';
  $('chat-threads').hidden = $('chat-log').hidden = $('chat-form').hidden = $('chat-back').hidden = $('chat-ref').hidden = true;
  $('chat-signin').hidden = false;
}

function setShot(url) {
  shot = url;
  $('chat-shot-box').hidden = !url;
  $('chat-shot-img').src = url || 'data:,';
  $('chat-shot-add').hidden = Boolean(url);
  $('chat-shot-pick').hidden = true;
}

async function takeShot() {
  const button = $('chat-shot-add');
  button.disabled = true;
  $('chat-status').textContent = '';
  try {
    setShot(await pictureOfPage('#chat, #chat-open, #shot-big'));
    $('chat-shot-remove').focus();
  } catch {
    $('chat-status').textContent = 'This browser can’t take one here. Take a screenshot on your device, then choose it below.';
    $('chat-shot-pick').hidden = false;
  }
  button.disabled = false;
}

async function pickShot(e) {
  const [file] = e.target.files;
  if (!file) return;
  try {
    setShot(await pictureFromFile(file));
    $('chat-status').textContent = '';
  } catch {
    $('chat-status').textContent = 'That picture couldn’t be opened. Try a different one.';
  }
  e.target.value = '';
}

function dropShot() {
  setShot('');
  const box = $('chat-text');
  if (box.value === RETRY) {
    box.value = '';
    saveDraft(open, '');
  }
  $('chat-status').textContent = '';
  $('chat-shot-add').focus();
}

/** The page's own record. A message is never held up by it. */
function readDetails() {
  try {
    return details();
  } catch (err) {
    return `The page couldn’t describe itself: ${err.message}`;
  }
}

async function send(e) {
  e.preventDefault();
  const box = $('chat-text');
  const text = box.value.trim();
  if (!text) return box.focus();
  if (pending?.text !== text || pending.report !== open) pending = { id: crypto.randomUUID(), text, report: open };
  const button = $('chat-send');
  button.disabled = true;
  $('chat-shot-remove').disabled = $('chat-back').disabled = true;
  box.readOnly = true;
  $('chat-status').textContent = 'Sending…';
  let problem = '';
  try {
    const { status, ok, data } = await ask({ id: pending.id, text, ...(open ? { report: open } : { about: about() }), details: readDetails(), ...(shot && { screenshot: shot.slice(shot.indexOf(',') + 1) }) }, TIMEOUT_MS);
    if (ok && data.ok) {
      const said = [{ who: 'me', text, shots: data.shot ? [shot] : [] }, { who: 'them', text: [data.say, data.question].filter(Boolean).join(' ') }];
      said.forEach(message);
      reading++; // an answer already on its way won't have this message
      const thread = find(data.report);
      if (thread) {
        thread.messages.push(...said);
        thread.done = false; // the server reopens it
        thread.todo = null; // she's answered, so it isn't waiting on her
      } else threads.unshift({ report: data.report, title: text.split('\n')[0], done: false, at: new Date().toISOString(), messages: said });
      saveDraft(open, '');
      shots.delete(open);
      open = data.report; // whatever is typed next belongs to this ticket
      label();
      pending = null;
      box.value = '';
      if (data.shot === false) {
        // The words are in. Sending again adds the picture to the same ticket.
        box.value = RETRY;
        problem = 'Press Send to try the screenshot again, or remove it.';
      } else setShot('');
      if (!thread) readThreads(); // the server gave it a short name
    } else {
      if (status === 404 && open) { // that ticket is gone: the next try is a new one
        saveDraft(open, '');
        open = '';
        saveDraft(open, text);
        label();
      }
      problem = data.say || OFFLINE;
    }
  } catch (err) {
    problem = err.status === 401 ? 'Your Spotify sign-in has expired. Sign in again, then press Send. Your message is still here.' : OFFLINE;
  }
  $('chat-status').textContent = problem;
  button.disabled = false;
  $('chat-shot-remove').disabled = $('chat-back').disabled = false;
  box.readOnly = false;
  box.focus();
}

/** `describe` returns a few lines about what's on the page, sent along with a new report. `detail` returns the page's full record, sent with every message. */
export function setUpFeedback(describe, detail, address = ENDPOINT) {
  about = describe;
  details = detail;
  endpoint = address;
  localStorage.removeItem('pb.threads'); // the copies kept here before tickets could be read
  const box = $('chat-text');
  box.oninput = () => saveDraft(open, box.value);
  $('chat-open').onclick = openChat;
  $('chat-pin').onclick = togglePin;
  ROOM.onchange = layOut;
  $('chat-signin-go').onclick = signIn;
  $('chat-new').onclick = () => showThread('');
  $('chat-back').onclick = () => {
    showList();
    const row = inList(open);
    if (!row) $('chat-new').focus();
    else if ($('chat-done-list').contains(row) && !$('chat-done').open) $('chat-done-count').focus();
    else row.focus();
  };
  const close = () => {
    if (localStorage.getItem(PIN)) localStorage.setItem(PIN, 'closed'); // reopens at the side, but not by itself
    $('chat').close();
  };
  $('chat-close').onclick = close;
  $('chat').onkeydown = (e) => { if (e.key === 'Escape' && !document.documentElement.classList.contains('pinned')) close(); };
  $('chat').onclose = () => {
    refreshFeedback();
    $('chat-open').focus({ preventScroll: true }); // it's at the top, and she may be anywhere on the page
  };
  $('shot-big-close').onclick = () => $('shot-big').close();
  $('shot-big').onclick = (e) => { if (e.target === $('shot-big')) $('shot-big').close(); };
  $('shot-big').onclose = () => { $('shot-big-img').src = 'data:,'; };
  $('chat-shot-add').onclick = takeShot;
  $('chat-shot-file').onchange = pickShot;
  $('chat-shot-remove').onclick = dropShot;
  $('chat-form').onsubmit = send;
  box.onkeydown = (e) => {
    if (e.key !== 'Enter' || !e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat) $('chat-send').click(); // does nothing while a message is already sending
  };
  refreshFeedback();
}
