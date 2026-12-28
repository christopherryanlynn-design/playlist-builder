// Goes through a rollback: the released page, then the new one, then the released one again, all in one browser with one saved setup.
const results = [];
const frame = document.createElement('iframe');
frame.style.cssText = 'width:1280px;height:900px';
document.body.append(frame);

const songs = new Map();
const playlists = new Map();
for (const [id, name, count] of [['lista', 'Slow songs', 30], ['listb', 'Strong songs', 40]]) {
  const uris = Array.from({ length: count }, (_, i) => {
    const uri = `spotify:track:${id}${i}`;
    songs.set(uri, { uri, name: `${name} ${i}`, type: 'track', artists: [{ name: `${name} artist ${i}` }], duration_ms: 90_000 + ((i * 53) % 40) * 4_500, explicit: false, external_urls: {} });
    return uri;
  });
  playlists.set(id, { id, name, uris });
}
window.standIn = { songs, playlists };

const OLD = '/old/';
const NEW = '/new/';
// Not setup: the sign-in, the page's log and what's waiting to be sent of it, which feedback was seen, and whether its window is pinned.
const NOT_SETUP = ['pb.token', 'pb.log', 'pb.steps', 'pb.taken', 'pb.unsent', 'pb.seen', 'pb.pin', 'pb.threads'];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const doc = () => frame.contentDocument;
const $ = (id) => doc().getElementById(id) ?? fail(`#${id} isn't on the page`);
const fail = (why) => { throw new Error(why); };
async function until(ready, what) {
  for (let i = 0; i < 300; i++) {
    try { if (ready()) return; } catch { /* not there yet */ }
    await wait(50);
  }
  fail(`waited too long for ${what}`);
}
let errors = [];
async function open(version) {
  errors = [];
  frame.src = 'about:blank'; // leaving first lets the page keep its class, as closing it does
  await until(() => frame.contentWindow.location.href === 'about:blank', 'the last page to close');
  frame.src = version;
  await until(() => frame.contentWindow.location.pathname === version && !$('builder').hidden, `${version} to open signed in`);
  frame.contentWindow.addEventListener('error', (e) => errors.push(e.message));
  frame.contentWindow.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  await wait(500);
}
/** Everything saved, with JSON read so that only its meaning is compared. */
const saved = () => Object.fromEntries(Object.keys(localStorage).filter((k) => !NOT_SETUP.includes(k)).sort().map((k) => {
  try { return [k, JSON.parse(localStorage.getItem(k))]; } catch { return [k, localStorage.getItem(k)]; }
}));
const ordered = (x) => (Array.isArray(x) ? x.map(ordered) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordered(x[k])])) : x);
const same = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
/** Fails, naming what differs, unless both are the same. */
function match(before, after) {
  const off = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !same(before[k], after[k]));
  if (off.length) fail(`changed: ${off.map((k) => `${k} from ${JSON.stringify(before[k])?.slice(0, 160)} to ${JSON.stringify(after[k])?.slice(0, 160)}`).join('; ')}`);
}
function type(box, text) {
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  box.dispatchEvent(new Event('change', { bubbles: true }));
}
const byLabel = (label) => doc().querySelector(`[aria-label="${label}"]`) ?? fail(`nothing on the page is called "${label}"`);
async function buildAndWait() {
  const before = localStorage.getItem('pb.draft');
  $('build').click();
  await until(() => localStorage.getItem('pb.draft') !== before && !$('result').hidden && !$('build').disabled, `the class to build (the page says: ${$('message').textContent.trim()})`);
}
async function save() {
  const count = playlists.size;
  $('save-go').click();
  await until(() => playlists.size === count + 1 && $('saved').textContent.startsWith('Saved'), 'the class to save');
  await wait(400);
}
/** The page has to show the class and setup it has saved, not only keep them. */
function shows() {
  const sections = JSON.parse(localStorage.getItem('pb.class'));
  for (const [i, s] of sections.entries()) {
    const name = byLabel(`Name of section ${i + 1}`).value;
    if (name !== s.name) fail(`section ${i + 1} is shown as "${name}", not "${s.name}"`);
    const vibe = byLabel(`Vibe for ${s.name}`).value;
    if (vibe !== (s.vibe ?? '')) fail(`the vibe for ${s.name} is shown as "${vibe}", not "${s.vibe}"`);
  }
  if ($('length').value !== localStorage.getItem('pb.length')) fail('the class length is wrong');
  const draft = JSON.parse(localStorage.getItem('pb.draft')) ?? fail('no class was kept');
  const text = $('tracks').textContent;
  for (const i of draft.result.plan.flat()) if (!text.includes(draft.songs[i].name)) fail(`${draft.songs[i].name} isn't shown in the class`);
  if ($('result').hidden) fail('the class is hidden');
  if (errors.length) fail(`the page had errors: ${errors.join('; ')}`);
}
/** The setup file from one version, read by the other. */
async function fileReads(from, to) {
  const [a, b] = await Promise.all([import(`${from}move.js`), import(`${to}move.js`)]);
  const file = a.toFile(localStorage);
  const { setup } = b.fromFile(file);
  const store = new Map();
  const like = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); like[k] = v; }, removeItem: (k) => { store.delete(k); delete like[k]; } };
  for (const f of ['getItem', 'setItem', 'removeItem']) Object.defineProperty(like, f, { enumerable: false });
  b.replaceSetup(like, setup);
  const kept = Object.fromEntries(Object.keys(localStorage).filter(a.isSetup).map((k) => [k, localStorage.getItem(k)]));
  match(kept, Object.fromEntries(store));
}

/** What was typed in the new page, wherever that page keeps it. */
const EDITS = { 'Vibe for Breathwork': 'bright and open', 'Name of section 5': 'Last Climb' };
function hasEdits() {
  for (const [label, text] of Object.entries(EDITS)) if (byLabel(label).value !== text) fail(`${label} is shown as "${byLabel(label).value}", not the "${text}" typed in the new page`);
}

let was;
let backup;
const steps = {
  async 'The live page: make a full setup, build, save, and say how class went'() {
    localStorage.clear();
    localStorage.setItem('pb.token', JSON.stringify({ access: 'x', refresh: 'x', expiresAt: Date.now() + 9e9 }));
    localStorage.setItem('pb.radios', JSON.stringify({ lista: 'A song' }));
    await open(OLD);
    type(byLabel('Name of section 3'), 'Climb');
    type(byLabel('Vibe for Breathwork'), 'calm and spacious');
    byLabel('Save this vibe for Breathwork').click();
    const row = (i) => $('sections').querySelectorAll('li')[i];
    row(2).querySelector('input[value=playlist]').click();
    type(row(2).querySelector('select'), 'listb');
    type(byLabel('Vibe for Warm Up Flow'), 'easy groove');
    $('clean').click();
    $('overflow').click();
    doc().querySelector('input[name=fade][value="3"]').click();
    await buildAndWait();
    $('tracks').querySelector('[data-lock]').click();
    await save();
    $('went-open').click();
    doc().querySelector('#went-sections input[value=worked]').click();
    $('went-form').requestSubmit();
    $('mix-open').click();
    type($('mix-list'), 'lista');
    await until(() => $('mix-songs').querySelector('input'), 'the mixed playlist');
    type($('mix-songs').querySelector('input'), '1:40');
    type($('type'), 'reset'); // a second class type, with a setup of its own
    await wait(300);
    type(byLabel('Vibe for Breathwork'), 'soft start');
    type($('length'), '45');
    type($('type'), 'signature');
    await open(OLD); // settles anything the page tidies as it opens
    was = saved();
    const needed = ['pb.class', 'pb.class:reset', 'pb.clean', 'pb.draft', 'pb.exit', 'pb.extra', 'pb.fade', 'pb.learned', 'pb.length:reset', 'pb.marks', 'pb.mix', 'pb.overflow', 'pb.past', 'pb.radios', 'pb.types', 'pb.type', 'pb.went'];
    const missing = needed.filter((k) => !(k in was));
    if (missing.length) fail(`the setup isn't full, so this proves too little. Missing: ${missing.join(', ')}`);
    shows();
    backup = JSON.stringify(was);
  },
  async 'The new page: opening it loses and changes nothing'() {
    await open(NEW);
    match(was, saved());
    shows();
  },
  async 'Straight back to the live page: everything is still there'() {
    await open(OLD);
    match(was, saved());
    shows();
  },
  async 'A backup file from the live page loads in the new one'() { await fileReads(OLD, NEW); },
  async 'The new page: change the setup, build and save another class'() {
    await open(NEW);
    for (const [label, text] of Object.entries(EDITS)) type(byLabel(label), text);
    await buildAndWait();
    await save();
    await open(NEW);
    was = saved();
    if (JSON.stringify(was) === backup) fail('nothing changed, so this proves nothing');
    shows();
  },
  async 'Back on the live page after using the new one: nothing is lost, and it all shows'() {
    await open(OLD);
    match(was, saved());
    shows();
    hasEdits();
  },
  async 'The live page can still build and save from it'() {
    await buildAndWait();
    await save();
    shows();
  },
  async 'A backup file from the new page loads in the live one'() { await fileReads(NEW, OLD); },
};
for (const [name, step] of Object.entries(steps)) {
  try {
    await step();
    results.push({ name, pass: true, note: '' });
  } catch (err) {
    results.push({ name, pass: false, note: err.message });
    break; // each step starts where the last one ended
  }
}
await fetch('/results', { method: 'POST', body: JSON.stringify(results) });
