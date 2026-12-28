// Tests that use the real page the way she does, with pretend servers (see pretend.js).
import { assert, SECTIONS, withPage } from './pretend.js';

const CLASS_MS = 50 * 60_000;
const swapButton = (song) => `[aria-label="Swap ${song}"]`;
const lockButton = (song) => `[aria-label="Lock ${song}"]`;
const same = (a, b) => a.join() === b.join();

/** Works out the length from the songs on show, not from what the page says about them. */
function checkClass(page, servers) {
  assert(page.shows('#result'), `no class on show. The page says: ${page.text('#message-text')}`);
  const inClass = SECTIONS.map((s) => page.songs(s));
  assert(inClass.every((names) => names.length), `a section has no songs: ${inClass.map((names) => names.length)}`);
  const off = inClass.flat().reduce((sum, name) => sum + servers.songNamed(name).duration_ms, 0) - CLASS_MS;
  assert(Math.abs(off) <= 1000, `class is ${off} ms off`);
  const all = page.songs();
  assert(new Set(all).size === all.length, `a song is there twice: ${all}`);
}

const foldOf = (section) => `#sections > li:nth-child(${SECTIONS.indexOf(section) + 1}) .fold`;
/** Puts sections on one of her playlists, unfolding each as she would. */
async function choosePlaylist(page, sections = SECTIONS) {
  for (const s of sections) {
    if (page.find(foldOf(s)).ariaExpanded !== 'true') await page.press(foldOf(s));
    await page.press(`[aria-label="Where ${s} gets its songs"] input[value="playlist"]`);
    page.choose(`[aria-label="Playlist for ${s}"]`, 'all');
  }
}
/** Builds a class from one of her playlists. */
async function buildFromPlaylist(page, servers) {
  await choosePlaylist(page);
  await page.press('#build');
  checkClass(page, servers);
}
async function saveClass(page, servers) {
  await page.press('#save-go');
  assert(page.text('#saved').startsWith('Saved.'), `not saved. The page says: ${page.text('#message-text')}`);
  return servers.playlists.at(-1);
}
/** Swaps a song for the first one offered, and returns that one's name. */
async function swapFirst(page, song) {
  await page.press(swapButton(song));
  const pick = page.text('.options div .song a');
  await page.press(`[aria-label="Use ${pick}"]`);
  return pick;
}

/** The message has to be on the screen, wherever the page is scrolled. */
function checkMessage(page, text) {
  assert(page.text('#message-text') === text, `the message is “${page.text('#message-text')}”`);
  const { top, bottom, height } = page.find('#message').getBoundingClientRect();
  assert(height > 0 && top >= 0 && bottom <= page.frame.clientHeight, `the message is off the screen, at ${top} to ${bottom}`);
}

export const pageTests = {
  async 'page: name a song, build a class and save it to Spotify'() {
    await withPage(async (page, servers) => {
      page.type('[aria-label="Song for Breathwork"]', 'Holocene');
      await page.until(() => page.shows('.suggest li'), 'no songs listed');
      await page.press('.suggest li');
      assert(page.find('[aria-label="Song for Breathwork"]').value === 'Holocene by Bon Iver', 'the song chosen isn’t in the box');
      await page.press('#build');
      checkClass(page, servers);
      const onShow = page.songs();
      const old = servers.names('old');
      assert(!onShow.some((name) => old.includes(name)), 'repeated a song from a ticked playlist');

      // Spotify's policy: only what she typed goes to the AI model.
      const [{ ideas }] = servers.asked;
      assert(ideas.sections[0].like === '“Holocene by Bon Iver”', `asked for ${JSON.stringify(ideas.sections[0])}`);
      assert(ideas.sections.length === SECTIONS.length && ideas.sections.slice(1).every((s) => !s.like), 'the song went to sections that don’t name it');
      const sent = JSON.stringify(ideas);
      assert(![...old, ...servers.playlists.map((p) => p.name)].some((name) => sent.includes(name)), `sent something read from Spotify: ${sent}`);

      page.type('#name', 'Tuesday class');
      const saved = await saveClass(page, servers);
      assert(servers.playlists.length === 3 && saved.name === 'Tuesday class' && saved.public === false, `saved ${JSON.stringify(saved)}`);
      assert(same(servers.names(saved.id), onShow), `showed ${onShow}, saved ${servers.names(saved.id)}`);
      assert(page.find('#saved a').href === `https://open.spotify.com/playlist/${saved.id}`, 'no link to the playlist');
    });
  },

  async 'page: each section gets its songs from its own song, vibe, name or playlist, never another section’s'() {
    await withPage(async (page, servers) => {
      page.type('[aria-label="Song for Breathwork"]', 'Holocene');
      page.type('[aria-label="Vibe for Warm Up Flow"]', 'Easy groove');
      // Only this section's songs, so any elsewhere came from sharing it.
      servers.playlist('old').uris = [];
      servers.playlists.push({ id: 'steady', name: 'Steady favourites', uris: servers.playlist('all').uris.filter((_, i) => i >= 60 && i < 80) });
      await page.open();
      await choosePlaylist(page, ['Steady Flow']);
      page.choose('[aria-label="Playlist for Steady Flow"]', 'steady');
      const from = page.all('#sections .from').map((p) => p.textContent);
      const none = 'No song or vibe, so songs to suit its name';
      assert(same(from, ['Songs like “Holocene”', 'No song, so the vibe decides', none, 'From your playlist “Steady favourites”', none, none]), `says ${from}`);
      await page.press('#build');
      checkClass(page, servers);
      const { sections } = servers.asked.find((a) => a.ideas).ideas;
      assert(same(sections.map((s) => [s.name, s.like, s.vibe].join('|')), ['Breathwork|“Holocene”|', 'Warm Up Flow||Easy groove', 'Progressive Build||', 'Final Push||', 'Feet in Straps||']), JSON.stringify(sections));
      for (const s of SECTIONS) assert(page.songs(s).every((name) => name.startsWith(s)), `${s} has ${page.songs(s)}`);
    });
  },

  async 'page: a folded section shows its vibe, and its name unfolds the rest'() {
    await withPage(async (page) => {
      const name = '[aria-label="Name of section 2"]';
      const fold = foldOf('Warm Up Flow');
      assert(page.shows('[aria-label="Vibe for Warm Up Flow"]') && !page.shows(name), 'folded, it should show the vibe and not the rest');
      await page.press(fold);
      assert(page.shows(name) && page.shows('[aria-label="Vibe for Warm Up Flow"]'), 'it didn’t unfold');
      page.type(name, 'Flow');
      page.type('[aria-label="Number of songs in Warm Up Flow"]', '3');
      await page.press(fold);
      assert(!page.shows(name) && page.text(`${fold} b`) === 'Flow' && page.text(`${fold} .amount`) === '3 songs', `folded, it says ${page.text(fold)}`);

      // A section on a playlist with none chosen unfolds to ask for one.
      await page.press(fold);
      await page.press('[aria-label="Where Warm Up Flow gets its songs"] input[value="playlist"]');
      await page.press(fold);
      await page.press('#build');
      checkMessage(page, 'Choose a playlist for Flow, or choose Song or vibe for it.');
      assert(page.shows('[aria-label="Playlist for Warm Up Flow"]'), 'the list of playlists isn’t on show');
    });
  },

  async 'page: Build is on the screen from the start, and never over the class'() {
    await withPage(async (page, servers) => {
      const place = (selector) => page.find(selector).getBoundingClientRect();
      for (const width of ['1000px', '390px']) {
        page.frame.style.width = width;
        page.frame.contentWindow.scrollTo(0, 0);
        const { top, bottom } = place('#build');
        assert(top > 0 && bottom <= page.frame.clientHeight, `at ${width} it’s at ${top} to ${bottom}`);
        assert(page.find('html').scrollWidth <= page.frame.clientWidth, `at ${width} the page scrolls sideways`);
      }
      await buildFromPlaylist(page, servers);
      assert(place('#bar').bottom <= place('#result').top, 'it covers the class');
    });
  },

  async 'page: the timeline names each section and when it starts, and the exit song has no section’s colour'() {
    await withPage(async (page, servers) => {
      await buildFromPlaylist(page, servers);
      const all = (selector) => [...page.find('body').querySelectorAll(selector)];
      const groups = all('#tracks .group').slice(0, SECTIONS.length);
      const key = all('#timeline-key > div').map((row) => [...row.children].map((part) => part.textContent).join(' '));
      const expected = SECTIONS.map((name, i) => `${i + 1} ${name} ${groups[i].querySelector('.time').textContent}`);
      assert(same(key, expected), `says ${key}, not ${expected}`);
      const colorOf = (group) => group.style.getPropertyValue('--c');
      const exit = all('#tracks .group').find((group) => group.querySelector('h3').textContent.startsWith('Exit song'));
      assert(!groups.map(colorOf).includes(colorOf(exit)), `the exit song has a section’s colour, ${colorOf(exit)}`);
    });
  },

  async 'page: swap a song, then undo it'() {
    await withPage(async (page, servers) => {
      await buildFromPlaylist(page, servers);
      const before = page.songs();
      const old = page.songs('Progressive Build')[1];
      const pick = await swapFirst(page, old);
      checkClass(page, servers);
      assert(!page.songs().includes(old) && page.songs('Progressive Build').includes(pick), `${old} wasn’t swapped for ${pick}`);
      assert(page.text('#result-said').startsWith(`Swapped ${old} for ${pick}.`), page.text('#result-said'));
      await page.press('#undo');
      assert(same(page.songs(), before), `was ${before}, now ${page.songs()}`);
      assert(page.text('#result-said') === `Undid the swap. ${old} is back.`, page.text('#result-said'));
      assert(!page.shows('#undo'), 'there’s still something to undo');
    });
  },

  async 'page: lock a song, then build again'() {
    await withPage(async (page, servers) => {
      await buildFromPlaylist(page, servers);
      const before = page.songs();
      const song = page.songs('Progressive Build')[1];
      await page.press(lockButton(song));
      await page.press('#build');
      checkClass(page, servers);
      assert(page.songs('Progressive Build')[1] === song, `${song} moved or went: ${page.songs('Progressive Build')}`);
      assert(page.text(lockButton(song)) === 'Locked', 'it isn’t locked any more');
      assert(page.text('#result-said') === 'Kept your locked song.', page.text('#result-said'));
      assert(!same(page.songs(), before), 'the other songs didn’t change');
    });
  },

  async 'page: the next class skips songs used in a saved one, and explicit ones too'() {
    await withPage(async (page, servers) => {
      const explicit = SECTIONS.map((s) => servers.songNamed(`${s} Song 5`));
      for (const track of explicit) track.explicit = true;
      try {
        await buildFromPlaylist(page, servers);
        const { id } = await saveClass(page, servers);
        const barred = [...servers.names(id), ...servers.names('old'), ...explicit.map((t) => t.name)];
        if (!page.find('#clean').checked) page.find('#clean').click();
        for (let i = 0; i < 3; i++) {
          await page.press('#build');
          checkClass(page, servers);
          const again = page.songs().filter((name) => barred.includes(name));
          assert(!again.length, `used ${again}`);
        }
      } finally {
        for (const track of explicit) delete track.explicit; // the other tests share these songs
      }
    });
  },

  async 'page: a swap for a mixed class is never a song used before'() {
    await withPage(async (page, servers) => {
      // Everything her setup picks from has been used in Signature 3, except three songs.
      const fresh = ['Steady Flow Song 7', 'Final Push Song 9', 'Feet in Straps Song 11'].map((name) => servers.songNamed(name).uri);
      const mixed = servers.playlist('all').uris.slice(20, 36);
      servers.playlist('old').uris = servers.playlist('all').uris.filter((uri) => !fresh.includes(uri));
      servers.playlists.push({ id: 'mixed', name: 'Tuesday mix', uris: mixed });
      await page.open();
      await choosePlaylist(page);
      await page.press('#mix-open');
      page.choose('#mix-list', 'mixed');
      await page.until(() => page.shows('#mix-songs input'), 'the mixed playlist never loaded');
      for (const [i, box] of page.all('#mix-songs input').slice(0, 4).entries()) {
        const ms = servers.songNamed(servers.names('mixed')[i]).duration_ms - 25_000;
        box.value = `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await page.press('#mix-fix');
      const offered = page.all('#mix-swaps .song a').map((a) => a.textContent);
      assert(offered.length, `no swaps offered: ${page.text('#mix-fix-status')}`);
      const used = offered.filter((name) => !fresh.includes(servers.songNamed(name).uri));
      assert(!used.length, `offered ${used}`);
    });
  },

  async 'page: edit a class saved earlier and update the same playlist'() {
    await withPage(async (page, servers) => {
      await buildFromPlaylist(page, servers);
      const { id, name } = await saveClass(page, servers);
      const before = page.songs();
      const sections = SECTIONS.map((s) => page.songs(s).length);
      await page.open(); // another day
      await page.press('#past-open');
      page.choose('#past-list', id);
      await page.until(() => page.shows('#past-songs li') && !page.find('#past-edit').disabled, 'the class didn’t load with its sections marked');
      await page.press('#past-edit');
      assert(page.text('#result-said') === `Editing ${name}.`, `not opened. The page says: ${page.text('#message-text')}`);
      assert(same(page.songs(), before), `saved ${before}, opened ${page.songs()}`);
      assert(same(SECTIONS.map((s) => page.songs(s).length), sections), 'the sections start in different places');

      const old = page.songs('Progressive Build')[1];
      const pick = await swapFirst(page, old);
      checkClass(page, servers);
      assert(page.text('#save-go') === 'Update playlist', page.text('#save-go'));
      const onShow = page.songs();
      await page.press('#save-go');
      assert(page.text('#saved').startsWith('Updated.'), `not updated. The page says: ${page.text('#message-text')}`);
      assert(servers.playlists.length === 3, 'made another playlist');
      assert(same(servers.names(id), onShow) && onShow.includes(pick) && !onShow.includes(old), `showed ${onShow}, saved ${servers.names(id)}`);
    });
  },

  async 'page: an expired sign-in says so and offers to sign in again'() {
    const expired = 'Your Spotify sign-in has expired. Sign in again.';
    await withPage(async (page, servers) => {
      // An hour-old sign-in is renewed without a word.
      page.keepSignIn(Date.now() - 1);
      await page.open();
      assert(page.shows('#builder') && !page.shows('#message') && servers.access === 'access-1+', 'the sign-in wasn’t renewed');

      // One that Spotify has ended can't be, in the middle of a class or on opening the page.
      await choosePlaylist(page);
      const kept = page.storage.getItem('pb.token');
      servers.revoke();
      await page.press('#build');
      checkMessage(page, expired);
      assert(page.shows('#signin') && !page.shows('#builder'), 'no way to sign in again');
      page.storage.setItem('pb.token', kept);
      await page.open();
      checkMessage(page, expired);
      assert(page.shows('#signin') && !page.shows('#builder'), 'no way to sign in again after reopening');
    });
  },

  async 'page: a problem in the setup shows at its box, and goes once it’s fixed'() {
    await withPage(async (page, servers) => {
      const extra = '[aria-label="Number of extra songs"]';
      const marked = (selector, text) => {
        checkMessage(page, text);
        const box = page.find(selector);
        assert(page.text('#problem') === text && page.shows('#problem'), `beside the box it says “${page.text('#problem')}”`);
        assert(box.getAttribute('aria-invalid') === 'true' && box.getAttribute('aria-describedby') === 'problem', `${selector} isn’t marked`);
        const gap = page.find('#problem').getBoundingClientRect().top - box.getBoundingClientRect().bottom;
        assert(gap >= 0 && gap < 60, `it’s ${gap} pixels below ${selector}`);
      };
      const gone = () => assert(!page.shows('#message') && !page.all('#problem, [aria-invalid], [aria-describedby=problem]').length, 'it’s still there after the fix');

      // One of each kind: extra songs, the class length, a section's songs, a section's playlist.
      page.type(extra, '40');
      await page.press('#build');
      marked(extra, 'Choose from 1 to 20 extra songs.');
      page.type(extra, '3');
      gone();

      page.choose('#length', '5');
      await page.press('#build');
      marked('#length', 'Choose a class length from 10 to 180 whole minutes.');
      page.choose('#length', '50');
      gone();

      const count = '[aria-label="Number of songs in Progressive Build"]';
      page.type(count, 'x');
      await page.press('#build');
      marked(count, 'Give Progressive Build a number of songs, like 3.');
      page.type(count, '6');
      gone();

      await page.press(foldOf('Steady Flow'));
      await page.press('[aria-label="Where Steady Flow gets its songs"] input[value="playlist"]');
      await page.press('#build');
      const list = '[aria-label="Playlist for Steady Flow"]';
      marked(list, 'Choose a playlist for Steady Flow, or choose Song or vibe for it.');
      await page.press('#message-close');
      assert(!page.shows('#message') && page.shows('#problem'), 'closing the message should leave the mark');
      // Changes elsewhere redraw the sections, and the mark stays.
      await page.press('#add-section');
      assert(page.find(list).getAttribute('aria-invalid') === 'true' && page.shows('#problem'), 'the mark went before it was fixed');
      await page.press('[aria-label="Remove section: Section 7"]');
      await page.press('#sections .cut button');
      await page.press('[aria-label="Remove section: Section 7"]');
      page.choose(list, 'all');
      gone();
      assert(!servers.asked.some((a) => a.ideas), 'asked for songs before the setup was right');
      await page.press('#build');
      checkClass(page, servers);

      page.choose('#type', page.find('#type').lastElementChild.value);
      page.type('#type-name', 'reset');
      await page.press('#type-form .primary');
      marked('#type-name', 'There’s already a class type called Reset.');
      page.type('#type-name', 'Reset 2');
      gone();
    });
  },

  async 'page: a song chosen in two places, and nothing ticked, say so where they’re fixed'() {
    await withPage(async (page, servers) => {
      await choosePlaylist(page);
      const { uri, name } = servers.songNamed('Steady Flow Song 7');
      page.choose('[aria-label="Playlist for the exit song"]', 'all');
      for (const list of ['[aria-label="Last song of Steady Flow"]', '[aria-label="Exit song"]']) {
        await page.until(() => page.all(`${list} option`).length > 1, 'the songs never loaded');
        page.choose(list, uri);
      }
      await page.press('#build');
      checkMessage(page, `${name} is chosen in two places. Pick a different song for one of them.`);
      assert(page.find('[aria-label="Exit song"]').getAttribute('aria-invalid') === 'true', 'the exit song isn’t marked');
      page.choose('[aria-label="Last song of Steady Flow"]', '');
      assert(!page.shows('#message') && !page.shows('#problem'), 'it’s still there after the fix');

      await page.press('#fresh-count');
      const tick = () => page.all('#fresh-lists label').find((l) => l.textContent.startsWith('Signature 3')).firstChild.click(); // the list is redrawn
      tick();
      await page.press('#fresh-open');
      await page.press('#fresh-build');
      checkMessage(page, 'Tick at least one playlist whose songs you don’t want repeated.');
      assert(page.shows('#problem'), 'nothing beside the playlists');
      tick();
      assert(!page.shows('#message') && !page.shows('#problem'), 'it’s still there after ticking one');
    });
  },

  async 'page: the sample says why it can’t be saved'() {
    await withPage(async (page, servers) => {
      await page.press('#account');
      assert(page.text('#welcome').includes('a song, a vibe or one of your playlists'), page.text('#welcome'));
      await page.press('#sample');
      await page.press('#build');
      assert(page.find('#save-go').disabled && page.shows('#save-why'), 'no reason on show');
      servers.access = 'access-1';
      page.keepSignIn(Date.now() + 3_600_000);
      await page.open();
      await buildFromPlaylist(page, servers);
      assert(!page.shows('#save-why'), 'it says so for a real class too');
    });
  },

  async 'page: the past class panel is no wider than the page'() {
    await withPage(async (page) => {
      page.frame.style.width = '1400px';
      await page.press('#past-open');
      page.choose('#past-list', 'all');
      await page.until(() => page.shows('#past-songs li'), 'the class didn’t load');
      const wide = (selector) => page.find(selector).getBoundingClientRect().width;
      assert(wide('#past') <= wide('#builder'), `it’s ${wide('#past')} wide, the page ${wide('#builder')}`);
    });
  },

  async 'page: a Spotify error is shown in plain words and goes with feedback'() {
    await withPage(async (page, servers) => {
      await choosePlaylist(page);
      for (const [trouble, text] of [
        [{ status: 429, message: 'API rate limit exceeded' }, 'Spotify is limiting requests right now. Wait a minute and try again.'],
        ['offline', 'Couldn\'t reach Spotify. Check your internet connection and try again.'],
        [{ status: 500, message: 'Server error' }, 'Spotify said: Server error'],
      ]) {
        servers.trouble = trouble;
        await page.press('#build');
        checkMessage(page, text);
        assert(page.shows('#builder') && !page.shows('#result'), `${text}: the setup isn’t on show`);
      }

      await page.press('#chat-open');
      await page.press('#chat-new');
      page.type('#chat-text', 'It won’t build');
      await page.press('#chat-send');
      assert(page.text('#chat-log').endsWith('Logged as PDJ‑BUG‑1.'), `feedback says: ${page.text('#chat-log')} ${page.text('#chat-status')}`);
      const { about } = servers.asked.find((a) => a.text);
      assert(about.includes('Message showing: Spotify said: Server error'), about);

      servers.trouble = null;
      await page.press('#build');
      checkClass(page, servers);
      assert(!page.shows('#message'), 'the old message is still there');
    });
  },

  async 'page: builds, swaps, saves and problems are logged, with nothing read from Spotify'() {
    await withPage(async (page, servers) => {
      const said = () => servers.logged.map((r) => r.what).join();
      page.type('[aria-label="Song for Breathwork"]', 'Holocene');
      await page.press('#build');
      await page.until(() => said() === 'build', `logged ${said()}`);
      const [built] = servers.logged;
      assert(built.type === 'Signature' && built.minutes === 50 && built.setup.sections[0].like === 'Holocene', JSON.stringify(built.setup));
      assert(Math.abs(built.class.seconds - 3000) <= 1 && built.class.sections.every((s) => s.ideas.length === s.songs), JSON.stringify(built.class));
      assert(built.steps.some(([, text]) => text === 'Pressed Build playlist'), JSON.stringify(built.steps));

      await swapFirst(page, page.songs('Final Push')[0]);
      await saveClass(page, servers);
      await page.until(() => said() === 'build,swap,save', `logged ${said()}`);
      const [, , { class: kept, steps }] = servers.logged;
      assert(kept.saved && kept.swapped.length === 1 && kept.swapped[0].section === 'Final Push', JSON.stringify(kept));
      assert(!steps.some(([at]) => built.steps.some(([was]) => was === at)), 'a step was logged twice');

      // From one of her playlists nothing is a suggestion, so no song can be named.
      servers.logged = [];
      await choosePlaylist(page);
      await page.press('#build');
      const song = page.songs()[0];
      await page.press(lockButton(song));
      await swapFirst(page, page.songs('Steady Flow')[0]);
      servers.trouble = { status: 500, message: 'Server error' };
      await page.press('#save-go');
      await page.until(() => said() === 'build,swap,problem', `logged ${said()}`);
      assert(servers.logged[2].problem === 'Spotify said: Server error', JSON.stringify(servers.logged[2].problem));
      await page.press('#chat-open');
      await page.press('#chat-new');
      page.type('#chat-text', 'It won’t save');
      await page.press('#chat-send');
      const sent = JSON.stringify([servers.logged, servers.asked.filter((a) => a.text)]);
      const leaked = [...page.songs(), ...servers.playlists.map((p) => p.name), 'Band '].filter((name) => sent.includes(name));
      assert(!leaked.length, `sent ${leaked.join(', ')}`);
      assert(sent.includes('Pressed Lock [song]'), 'the lock wasn’t noted');
    });
  },

  async 'page: a log the server can’t take waits, and goes the next time the page opens'() {
    await withPage(async (page, servers) => {
      servers.logDown = true;
      await buildFromPlaylist(page, servers);
      assert(!page.shows('#message') && !servers.logged.length, page.text('#message-text'));
      servers.logDown = false;
      await page.open();
      await page.until(() => servers.logged.length === 1, 'it was never sent');
      assert(servers.logged[0].what === 'build' && !page.storage.getItem('pb.unsent'), 'it’s still waiting');
    });
  },
};
