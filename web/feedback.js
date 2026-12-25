// The Feedback window: sends what someone types to the household server, which logs it as a ticket.
import { accessToken, isSignedIn } from './spotify.js';

// Where reports go, e.g. https://example.com/ask/playlist. Empty hides the window. The same
// address must also be in connect-src in index.html.
const ENDPOINT = 'https://catseye.taildbb43c.ts.net/ask/playlist';
const DRAFT = 'pb.feedback';
const TIMEOUT_MS = 60_000;
const OFFLINE = "Couldn't reach the feedback server. Your message is still here, so press Send again in a minute.";
const $ = (id) => document.getElementById(id);

let about = () => '';
let endpoint = ENDPOINT;
let asked = null; // the report a question was asked about; the next message answers it
let pending = null; // { id, text, report }: kept until it's sent, so sending again can't log it twice

function bubble(text, who) {
  const p = document.createElement('p');
  p.className = who;
  p.textContent = text.replace(/PDJ-[A-Z]+-\d+/g, (id) => id.replaceAll('-', '\u2011')); // never split a number across lines
  $('chat-log').append(p);
  p.scrollIntoView({ block: 'nearest' });
  return p;
}

/** Shown only when a report could be sent: there's a server, and Spotify can say who it's from. */
export function refreshFeedback() {
  $('chat-open').hidden = !endpoint || !isSignedIn() || $('chat').open;
}

async function send(e) {
  e.preventDefault();
  const box = $('chat-text');
  const text = box.value.trim();
  if (!text) return box.focus();
  if (pending?.text !== text || pending.report !== asked) pending = { id: crypto.randomUUID(), text, report: asked };
  const button = $('chat-send');
  button.disabled = true;
  box.readOnly = true;
  $('chat-status').textContent = 'Sending…';
  let problem = '';
  try {
    const token = await accessToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pending.id, text, ...(asked ? { report: asked } : { about: about() }) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      bubble(text, 'me');
      bubble([data.say, data.question].filter(Boolean).join(' '), 'them');
      asked = data.question ? data.report : null;
      pending = null;
      box.value = '';
      sessionStorage.removeItem(DRAFT);
    } else {
      if (res.status === 404) asked = null; // that report is gone: the next try is a new one
      problem = data.say || OFFLINE;
    }
  } catch (err) {
    problem = err.status === 401 ? 'Your Spotify sign-in has expired. Sign in again, then press Send. Your message is still here.' : OFFLINE;
  }
  $('chat-status').textContent = problem;
  button.disabled = false;
  box.readOnly = false;
  box.focus();
}

/** `describe` returns a few lines about what's on the page, sent along with a new report. */
export function setUpFeedback(describe, address = ENDPOINT) {
  about = describe;
  endpoint = address;
  const box = $('chat-text');
  box.value = sessionStorage.getItem(DRAFT) ?? '';
  box.oninput = () => sessionStorage.setItem(DRAFT, box.value);
  $('chat-open').onclick = () => {
    $('chat').show();
    refreshFeedback();
    box.focus();
  };
  const close = () => $('chat').close();
  $('chat-close').onclick = close;
  $('chat').onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('chat').onclose = () => {
    refreshFeedback();
    $('chat-open').focus();
  };
  $('chat-form').onsubmit = send;
  refreshFeedback();
}
