// A file holding everything this browser remembers about classes, to carry to another device.
// The Spotify sign-in, feedback and the page's log are never in it, and nor is a class that isn't saved yet.

const KEYS = ['class', 'exit', 'extra', 'length', 'past', 'fresh', 'learned', 'marks', 'went'].map((k) => `pb.${k}`); // kept per class type
const SHARED = ['types', 'type', 'fade', 'mixcut', 'overflow', 'clean', 'mix', 'radios'].map((k) => `pb.${k}`);
const PLAIN = ['pb.type', 'pb.overflow', 'pb.fade', 'pb.clean']; // the rest are JSON
const LISTS = ['pb.class', 'pb.past', 'pb.types'];
const APP = 'playlist-builder';
export const MOST_BYTES = 5_000_000;

const baseOf = (key) => key.split(':')[0];
export const isSetup = (key) => SHARED.includes(key) || KEYS.includes(baseOf(key));

/** Everything to carry, as the text of a file. */
export function toFile(store, now = new Date()) {
  const keys = Object.keys(store).filter(isSetup).sort();
  return JSON.stringify({ app: APP, version: 1, at: now.toISOString(), setup: Object.fromEntries(keys.map((k) => [k, store.getItem(k)])) });
}

/** What a file holds: { at, setup: { key: text } }. Throws, in words to show, when it isn't one of ours, before anything is changed. */
export function fromFile(text) {
  const bad = new Error('That isn’t a Playlist Builder setup file, so nothing was changed.');
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw bad;
  }
  if (file?.app !== APP || file.version !== 1 || typeof file.setup !== 'object' || !file.setup || !file.setup['pb.class']) throw bad;
  for (const [key, value] of Object.entries(file.setup)) {
    if (!isSetup(key) || typeof value !== 'string') throw bad;
    if (PLAIN.includes(key)) continue;
    let read;
    try {
      read = JSON.parse(value);
    } catch {
      throw bad;
    }
    if (read === null) throw bad;
    if (LISTS.includes(baseOf(key)) && !(Array.isArray(read) && read.every((x) => x && typeof x === 'object'))) throw bad;
  }
  return { at: new Date(file.at), setup: file.setup };
}

/** Puts a file's setup in place of the one here. */
export function replaceSetup(store, setup) {
  const old = Object.keys(store).filter((key) => isSetup(key) || baseOf(key) === 'pb.draft').map((key) => [key, store.getItem(key)]);
  const swap = (out, back) => {
    for (const key of out) store.removeItem(key);
    for (const [key, value] of back) store.setItem(key, value);
  };
  try {
    swap(old.map(([key]) => key), Object.entries(setup));
  } catch {
    swap(Object.keys(setup), old);
    throw new Error('This browser has no room for that setup, so nothing was changed.');
  }
}
