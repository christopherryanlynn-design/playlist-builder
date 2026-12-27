// What a section should be next time, going by how it went in class.
// Pure functions: lengths are minutes, as in the setup.

/** What can be said of a section after teaching it. */
export const WENT = { worked: 'Worked', long: 'Too long', short: 'Too short', feel: 'Wrong feel' };

const STEP = 0.5; // minutes it moves by, at least
const ROOM = 1; // minutes between the shortest and longest, so there are songs to choose from
const half = (minutes) => Math.round(minutes * 2) / 2;

/** New times, { minutes, max }, for a section that ran `ranMs` and was too long or too short: wholly on the other side of that. */
export function timesAfter(said, ranMs, { minutes, max } = {}) {
  const ran = half(ranMs / 60_000);
  if (said === 'long') {
    const most = Math.max(1, ran - STEP);
    return { minutes: Math.max(STEP, Math.min(minutes ?? Infinity, most - ROOM)), max: most };
  }
  const least = ran + STEP;
  return { minutes: least, max: Math.max(max ?? minutes ?? 0, least + ROOM) };
}

/** The class taught last that says something about each section: section id -> { said, ranMs, id }. `went` is playlist id -> { at, said, lengths, used }. */
export function lastSaid(went) {
  const out = new Map();
  for (const [id, { said, lengths, used = [] }] of Object.entries(went).sort((a, b) => a[1].at - b[1].at)) {
    for (const [section, what] of Object.entries(said)) {
      if (what === 'worked' || used.includes(section)) out.delete(section);
      else out.set(section, { said: what, ranMs: lengths?.[section] ?? 0, id });
    }
  }
  return out;
}
