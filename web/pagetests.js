// Tests that use the real page the way she does, with pretend servers (see pretend.js).
import { assert, SECTIONS, withPage } from './pretend.js';

const CLASS_MS = 50 * 60_000;
const PENCIL = '#sections li .edit'; // opens the first section's songs, time and source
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

/** Builds a class from one of her playlists. */
async function buildFromPlaylist(page, servers) {
  await page.press(PENCIL);
  await page.press('#sections li input[value="playlist"]');
  page.choose('[aria-label="Playlist for Breathwork"]', 'all');
  await page.press('#build');
  checkClass(page, servers);
}
async function saveClass(page, servers) {
  await page.press('#save-go');
  assert(page.text('#saved').startsWith('Saved in Spotify: '), `not saved. The page says: ${page.text('#message-text')}`);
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
      await page.press(PENCIL);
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
      assert(ideas.style.includes('Holocene by Bon Iver'), `asked for ${ideas.style}`);
      const sent = JSON.stringify(ideas);
      assert(![...old, ...servers.playlists.map((p) => p.name)].some((name) => sent.includes(name)), `sent something read from Spotify: ${sent}`);

      page.type('#name', 'Tuesday class');
      const saved = await saveClass(page, servers);
      assert(servers.playlists.length === 3 && saved.name === 'Tuesday class' && saved.public === false, `saved ${JSON.stringify(saved)}`);
      assert(same(servers.names(saved.id), onShow), `showed ${onShow}, saved ${servers.names(saved.id)}`);
      assert(page.find('#saved a').href === `https://open.spotify.com/playlist/${saved.id}`, 'no link to the playlist');
    });
  },

  async 'page: when song ideas are paused, it says trying again won’t help'() {
    await withPage(async (page, servers) => {
      servers.paused = true;
      await page.press(PENCIL);
      page.type('[aria-label="Song for Breathwork"]', 'Holocene');
      page.find('#build').click();
      await page.until(() => page.shows('#message'), 'no message');
      checkMessage(page, 'Song ideas are paused for now, so trying again won’t help. To build without them, choose playlists for your sections.');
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

  async 'page: another class can’t be put on show while one is being saved'() {
    await withPage(async (page, servers) => {
      await buildFromPlaylist(page, servers);
      const first = page.songs();
      await page.press('#build');
      const second = page.songs();
      page.find('#save-go').click();
      const open = ['#undo', '#build', '#again', '#type'].filter((b) => !page.find(b).disabled);
      assert(!open.length, `can still be used: ${open}`);
      await page.until(() => !page.find('#save-go').disabled, 'never saved');
      assert(same(servers.names(servers.playlists.at(-1).id), second), 'saved other songs');
      await page.press('#undo');
      assert(same(page.songs(), first) && page.text('#save-go') === 'Save to Spotify', `the class before it would replace the one saved: ${page.text('#save-go')}`);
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
      await page.press(PENCIL);
      await page.press('#sections li input[value="playlist"]');
      page.choose('[aria-label="Playlist for Breathwork"]', 'all');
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
      page.type('.vibe input', 'calm');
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

      // These songs weren't chosen for a vibe typed since, so it isn't shown or saved with them.
      page.type('.vibe input', 'disco');
      const vibe = () => page.text('#tracks .head em');
      assert(vibe() === 'calm', `the class’s vibe became “${vibe()}”`);

      const old = page.songs('Progressive Build')[1];
      const pick = await swapFirst(page, old);
      checkClass(page, servers);
      assert(page.text('#save-go') === 'Update playlist', page.text('#save-go'));
      const onShow = page.songs();
      await page.press('#save-go');
      assert(page.text('#saved').startsWith('Updated in Spotify: '), `not updated. The page says: ${page.text('#message-text')}`);
      assert(servers.playlists.length === 3, 'made another playlist');
      assert(same(servers.names(id), onShow) && onShow.includes(pick) && !onShow.includes(old), `showed ${onShow}, saved ${servers.names(id)}`);
      assert(vibe() === 'calm', `saved the vibe “${vibe()}”`);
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
      await page.press(PENCIL);
  await page.press('#sections li input[value="playlist"]');
      page.choose('[aria-label="Playlist for Breathwork"]', 'all');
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

  async 'page: a Spotify error is shown in plain words and goes with feedback'() {
    await withPage(async (page, servers) => {
      await page.press(PENCIL);
  await page.press('#sections li input[value="playlist"]');
      page.choose('[aria-label="Playlist for Breathwork"]', 'all');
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
};
