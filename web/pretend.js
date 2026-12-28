// The real page, with every server it talks to pretended, so tests can use it without signing in.
// Each page also gets its own storage, so a sign-in or setup kept in this browser is neither read nor changed.

const SPOTIFY = 'https://api.spotify.com/v1';
const SIGN_IN = 'https://accounts.spotify.com/api/token';
const SONG_SEARCH = 'https://musicbrainz.org/ws/2/recording';
const FEEDBACK = 'https://catseye.taildbb43c.ts.net/ask/playlist';
const TRIES = 200; // 10 seconds of waiting

/** The sections a new setup has. */
export const SECTIONS = ['Breathwork', 'Warm Up Flow', 'Progressive Build', 'Steady Flow', 'Final Push', 'Feet in Straps'];

export const assert = (ok, message) => { if (!ok) throw new Error(message); };
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
const wordsOf = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** 20 made-up songs that suit each section. Breathwork's are short. */
const songs = SECTIONS.flatMap((section, s) => Array.from({ length: 20 }, (_, i) => ({
  section,
  type: 'track',
  uri: `spotify:track:${s}x${i}`,
  name: `${section} Song ${i + 1}`,
  artists: [{ name: `${section} Band ${i + 1}` }],
  duration_ms: s ? 170_000 + ((s * 20 + i) * 7919) % 75_000 : 92_000 + (i * 7919) % 26_000,
  external_urls: { spotify: `https://open.spotify.com/track/${s}x${i}` },
})));

/** Canned replies for Spotify, MusicBrainz and the household server. It keeps the playlists the page saves. */
export class Servers {
  constructor() {
    this.access = 'access-1';
    this.refresh = 'refresh-1';
    this.playlists = [
      { id: 'all', name: 'Everything', uris: songs.map((t) => t.uri) }, // over 100, so it takes two requests to read
      { id: 'old', name: 'Signature 3', uris: SECTIONS.map((_, s) => `spotify:track:${s}x0`) }, // named for the class type, so its songs aren't repeated
    ];
    this.trouble = null; // 'offline', or { status, message }, for every call to Spotify
    this.asked = []; // what the household server was sent
    this.logged = []; // the records of its own the page sent there
    this.logDown = false; // the household server can't keep any
    this.tickets = [];
    this.unknown = []; // requests there's no reply for
  }

  /** Ends the sign-in, as removing the app in Spotify does. */
  revoke() {
    this.access = this.refresh = null;
  }
  playlist(id) {
    return this.playlists.find((p) => p.id === id);
  }
  songNamed(name) {
    return songs.find((t) => t.name === name);
  }
  /** The names of the songs a playlist holds. */
  names(id) {
    return this.playlist(id).uris.map((uri) => songs.find((t) => t.uri === uri).name);
  }

  async answer(address, { method = 'GET', headers = {}, body } = {}) {
    const url = new URL(address);
    const at = url.origin + url.pathname;
    const signedIn = this.access && headers.Authorization === `Bearer ${this.access}`;
    let answer;
    if (at === SIGN_IN) answer = this.signIn(body);
    else if (at === SONG_SEARCH) answer = this.songSearch(url.searchParams.get('query'));
    else if (at === FEEDBACK) answer = signedIn ? this.feedback(JSON.parse(body)) : reply({ ok: false }, 401);
    else if (at.startsWith(`${SPOTIFY}/`)) {
      if (this.trouble) answer = reply({ error: this.trouble }, this.trouble.status);
      else if (!signedIn) answer = reply({ error: { status: 401, message: 'The access token expired' } }, 401);
      else answer = this.spotify(method, at.slice(SPOTIFY.length), url, body && JSON.parse(body));
    }
    if (answer) return answer;
    this.unknown.push(`${method} ${address}`);
    return reply({}, 404);
  }

  signIn(params) {
    if (params.get('grant_type') !== 'refresh_token') return undefined;
    if (!this.refresh || params.get('refresh_token') !== this.refresh) return reply({ error: 'invalid_grant' }, 400);
    this.access = `${this.access}+`;
    return reply({ access_token: this.access, expires_in: 3600 });
  }

  spotify(method, path, url, body) {
    if (path === '/me/playlists' && method === 'GET') {
      return reply({ items: this.playlists.map(({ id, name, uris }) => ({ id, name, items: { total: uris.length }, owner: { id: 'me' } })), next: null });
    }
    if (path === '/me/playlists' && method === 'POST') {
      const made = { ...body, id: `made-${this.playlists.length}`, uris: [] };
      this.playlists.push(made);
      return reply({ id: made.id, name: made.name, external_urls: { spotify: `https://open.spotify.com/playlist/${made.id}` } }, 201);
    }
    if (path === '/search' && method === 'GET') {
      const words = wordsOf(url.searchParams.get('q').replace('artist:', ''));
      const items = songs.filter((t) => words.every((w) => wordsOf(`${t.name} ${t.artists[0].name}`).includes(w)));
      return reply({ tracks: { items: items.slice(0, Number(url.searchParams.get('limit'))) } });
    }
    const list = this.playlist(/^\/playlists\/([^/]+)\/items$/.exec(path)?.[1]);
    if (!list) return undefined;
    if (method === 'GET') {
      const from = Number(url.searchParams.get('offset'));
      const to = from + Number(url.searchParams.get('limit'));
      const next = new URL(url);
      next.searchParams.set('offset', to);
      return reply({ items: list.uris.slice(from, to).map((uri) => ({ item: songs.find((t) => t.uri === uri) })), next: to < list.uris.length ? next.href : null });
    }
    if (body.uris.length > 100) return reply({ error: { status: 400, message: 'Too many ids requested' } }, 400);
    if (method === 'POST') list.uris.push(...body.uris);
    else if (method === 'PUT') list.uris = body.uris;
    else return undefined;
    return reply({ snapshot_id: 'x' });
  }

  songSearch(query) {
    if (!/holocene/i.test(query)) return reply({ recordings: [] });
    return reply({ recordings: [
      { title: 'Holocene', score: 100, releases: [{}, {}, {}], 'artist-credit': [{ name: 'Bon Iver' }] },
      { title: 'Holocene', score: 90, releases: [{}], 'artist-credit': [{ name: 'A Cover Band' }] },
    ] });
  }

  feedback(sent) {
    if (sent.log) {
      if (this.logDown) return reply({ ok: false }, 503);
      this.logged.push(sent.log);
      return reply({ ok: true });
    }
    this.asked.push(sent);
    if (sent.ideas) {
      return reply({
        ok: true,
        asked: 'The whole prompt.',
        ideas: sent.ideas.sections.map(({ name }) => songs.filter((t) => t.section === name).map((t) => ({ song: t.name, artist: t.artists[0].name }))),
      });
    }
    if (sent.threads) return reply({ ok: true, threads: this.tickets });
    if (!sent.text) return undefined;
    const report = `PDJ-BUG-${this.tickets.length + 1}`;
    const say = `Logged as ${report}.`;
    this.tickets.unshift({ report, title: 'A short name', done: false, at: new Date().toISOString(), messages: [{ who: 'me', text: sent.text }, { who: 'them', text: say }] });
    return reply({ ok: true, report, say });
  }
}

/** Stands in for localStorage and sessionStorage. */
class PretendStorage {
  kept = new Map();
  getItem(key) { return this.kept.get(key) ?? null; }
  setItem(key, value) { this.kept.set(key, String(value)); }
  removeItem(key) { this.kept.delete(key); }
}

class Page {
  constructor(servers) {
    this.servers = servers;
    this.storage = new PretendStorage();
    this.errors = [];
    this.keepSignIn(Date.now() + 3_600_000);
  }
  keepSignIn(expiresAt) {
    this.storage.setItem('pb.token', JSON.stringify({ access: this.servers.access, refresh: this.servers.refresh, expiresAt }));
  }

  /** Opens the page, or opens it again as a reload would. */
  async open() {
    this.close();
    const html = await (await fetch('index.html')).text();
    this.frame = document.createElement('iframe');
    this.frame.style.cssText = 'width: 1000px; height: 800px';
    document.body.append(this.frame);
    const win = this.frame.contentWindow;
    // An empty frame that index.html is then written into, because these have to be in place before its scripts run.
    Object.defineProperty(win, 'localStorage', { value: this.storage });
    Object.defineProperty(win, 'sessionStorage', { value: new PretendStorage() });
    win.fetch = async (address, options) => {
      if (this.servers.trouble === 'offline') throw new win.TypeError('Failed to fetch');
      return this.servers.answer(address, options);
    };
    let seed = 1; // the same songs are picked each run, so a failure can be seen again
    win.Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    win.document.open();
    win.addEventListener('error', (e) => this.errors.push(e.message));
    win.addEventListener('unhandledrejection', (e) => this.errors.push(String(e.reason)));
    win.document.write(html);
    win.document.close();
    await this.until(() => win.document.readyState === 'complete' && (this.shows('#builder') || this.shows('#welcome')), 'the page did not open');
  }
  close() {
    this.frame?.remove();
  }

  all(selector) {
    return [...this.frame.contentDocument.querySelectorAll(selector)];
  }
  find(selector) {
    const [found] = this.all(selector);
    assert(found, `${selector} isn’t on the page`);
    return found;
  }
  /** Whether it can be seen, not only that it isn't marked hidden. */
  shows(selector) {
    return this.all(selector).some((e) => e.getClientRects().length > 0);
  }
  text(selector) {
    return this.find(selector).textContent;
  }
  async until(ready, what) {
    for (let i = 0; !ready(); i++) {
      assert(i < TRIES, `${what}${this.shows('#message') ? `. The page says: ${this.text('#message-text')}` : ''}`);
      await new Promise((done) => { setTimeout(done, 50); });
    }
  }

  /** Presses a button and waits for its work to finish. */
  async press(selector) {
    const button = this.find(selector);
    assert(this.shows(selector) && !button.disabled, `${selector} can’t be pressed`);
    button.click();
    await this.until(() => !button.disabled, `${selector} never finished`);
  }
  type(selector, text) {
    const box = this.find(selector);
    box.focus();
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  choose(selector, value) {
    const list = this.find(selector);
    list.value = value;
    assert(list.value === value, `${selector} has no ${value}`);
    list.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** The names of the songs on show, in one section or in all, with the exit and extra songs last. */
  songs(section = '') {
    return this.all('#tracks .group').filter((g) => g.querySelector('h3').textContent.includes(section))
      .flatMap((g) => [...g.querySelectorAll('li:not(.options) .song')].map((s) => s.firstChild.textContent));
  }
}

/** Opens the page signed in, with its own pretend servers, and hands it to `run`. */
export async function withPage(run) {
  const servers = new Servers();
  const page = new Page(servers);
  try {
    await page.open();
    await run(page, servers);
    assert(!servers.unknown.length, `the page asked for something there’s no pretend reply for: ${servers.unknown.join(', ')}`);
    assert(!page.errors.length, `the page had an error: ${page.errors.join(', ')}`);
  } finally {
    page.close();
  }
}
