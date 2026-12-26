// The Feedback window: sends what someone types to the household server, which logs it as a ticket.
// Each ticket is a thread. What's typed in one is added to its ticket; a new message makes a new ticket.
import { pictureFromFile, pictureOfPage } from './screenshot.js';
import { accessToken, isSignedIn } from './spotify.js';

// Where reports go, e.g. https://example.com/ask/playlist. Empty hides the window. The same
// address must also be in connect-src in index.html.
const ENDPOINT = 'https://catseye.taildbb43c.ts.net/ask/playlist';
const DRAFT = 'pb.feedback';
const THREADS = 'pb.threads';
const MOST_THREADS = 50;
const HELLO = 'What went wrong, or what would make this better?';
const TIMEOUT_MS = 60_000;
const OFFLINE = "Couldn't reach the feedback server. Your message is still here, so press Send again in a minute.";
const RETRY = 'Here’s the screenshot.'; // the message that goes with a second try
const $ = (id) => document.getElementById(id);

let about = () => '';
let endpoint = ENDPOINT;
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
/** Newest first: [{ id, at, messages: [{ who, text }] }]. Read each time, as another tab may have added to them. */
const threads = () => read(localStorage, THREADS, []);
function keep(id, messages) {
  const all = threads();
  const before = all.find((t) => t.id === id)?.messages ?? [];
  const next = [{ id, at: Date.now(), messages: [...before, ...messages] }, ...all.filter((t) => t.id !== id)];
  try {
    localStorage.setItem(THREADS, JSON.stringify(next.slice(0, MOST_THREADS)));
  } catch { /* storage is full: the ticket is logged either way */ }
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

function showList() {
  shots.set(open, shot);
  $('chat-list').replaceChildren(...threads().map(({ id, at, messages }) => {
    const button = document.createElement('button');
    const day = new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    for (const [tag, text] of [['b', unbroken(id)], ['span', messages[0].text.split('\n')[0]], ['small', day]]) {
      button.append(Object.assign(document.createElement(tag), { textContent: text }));
    }
    button.dataset.id = id;
    button.onclick = () => showThread(id);
    const li = document.createElement('li');
    li.append(button);
    return li;
  }));
  $('chat-threads').hidden = false;
  $('chat-log').hidden = $('chat-form').hidden = $('chat-back').hidden = true;
  $('chat-title').textContent = 'Feedback';
}

/** One ticket's thread, or a new message (''). */
function showThread(id) {
  open = id;
  $('chat-threads').hidden = true;
  $('chat-log').hidden = $('chat-form').hidden = false;
  $('chat-log').replaceChildren();
  for (const { who, text } of threads().find((t) => t.id === id)?.messages ?? [{ who: 'them', text: HELLO }]) bubble(text, who);
  $('chat-text').value = drafts()[id] ?? '';
  setShot(shots.get(id) ?? '');
  $('chat-status').textContent = '';
  label();
  $('chat-text').focus();
}

/** Says which ticket the next message goes to. */
function label() {
  $('chat-title').textContent = open ? unbroken(open) : 'Feedback';
  $('chat-note').textContent = open ? `Adds to ${unbroken(open)}.` : 'Your class setup is sent too.';
  $('chat-back').hidden = !threads().length;
}

/** Shown only when a report could be sent: there's a server, and Spotify can say who it's from. */
export function refreshFeedback() {
  $('chat-open').hidden = !endpoint || !isSignedIn() || $('chat').open;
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
    setShot(await pictureOfPage('#chat, #chat-open'));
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
    const token = await accessToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pending.id, text, ...(open ? { report: open } : { about: about() }), ...(shot && { screenshot: shot.slice(shot.indexOf(',') + 1) }) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      const said = [{ who: 'me', text }, { who: 'them', text: [data.say, data.question].filter(Boolean).join(' ') }];
      for (const m of said) bubble(m.text, m.who);
      keep(data.report, said);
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
    } else {
      if (res.status === 404 && open) { // that ticket is gone: the next try is a new one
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

/** `describe` returns a few lines about what's on the page, sent along with a new report. */
export function setUpFeedback(describe, address = ENDPOINT) {
  about = describe;
  endpoint = address;
  const box = $('chat-text');
  box.oninput = () => saveDraft(open, box.value);
  $('chat-open').onclick = () => {
    $('chat').show();
    refreshFeedback();
    if ($('chat-send').disabled) return; // still sending: leave it on show
    shots.set(open, shot);
    // Go back to unsent words. Otherwise start from the list, so a new problem gets its own ticket.
    if (box.value.trim() || shot) showThread(open);
    else if (threads().length && !drafts()['']) {
      showList();
      $('chat-new').focus();
    } else showThread('');
  };
  $('chat-new').onclick = () => showThread('');
  $('chat-back').onclick = () => {
    showList();
    ($('chat-list').querySelector(`[data-id="${CSS.escape(open)}"]`) ?? $('chat-new')).focus();
  };
  const close = () => $('chat').close();
  $('chat-close').onclick = close;
  $('chat').onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('chat').onclose = () => {
    refreshFeedback();
    $('chat-open').focus();
  };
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
