// Records of what was built, saved, swapped or went wrong, for the household server's log (see logged in app.js).
// Each waits in this browser until the server has it, so nothing on the page waits for it or fails with it.

const KEY = 'pb.unsent';
const MOST = 20; // records kept while the server can't be reached, newest last
const SEND_MS = 20_000;
const REFUSED = [400, 403]; // a bad record, or an account that isn't logged: sending it again won't help

let sending = false;

const waiting = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
};
const keep = (records) => {
  if (records.length) localStorage.setItem(KEY, JSON.stringify(records));
  else localStorage.removeItem(KEY);
};

/** Adds a record to the ones waiting. */
export function addRecord(record) {
  try {
    keep([...waiting(), { id: crypto.randomUUID(), at: new Date().toISOString(), ...record }].slice(-MOST));
  } catch { /* storage is full or off: this one is lost */ }
}

/** Sends what's waiting, oldest first, with `ask` (see feedback.js). Stops at the first the server can't take now. */
export async function sendRecords(ask) {
  if (sending) return;
  sending = true;
  try {
    for (let next; (next = waiting()[0]);) {
      const { status, ok, data } = await ask({ log: next }, SEND_MS);
      if (!(ok && data.ok) && !REFUSED.includes(status)) return;
      keep(waiting().filter((r) => r.id !== next.id)); // read again: more may have been added meanwhile
    }
  } catch { /* offline: they go with the next one */ } finally {
    sending = false;
  }
}
