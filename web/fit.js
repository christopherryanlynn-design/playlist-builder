// Picks whole songs so every section ends on a song change and the class lands on time.
// The class end is strict. Section changes inside it get more room, because whole songs often
// can't fill a short section exactly: a 5 minute cool-down is too long for one song, too short for two.
// A section's target is a length in ms, or { min, max } when the studio allows a range.
// With `count: { min, max }` on it, the section also has that many songs.
// Pure functions, no Spotify knowledge: a track is { uri, name, artist, durationMs }.

const BUCKET_MS = 100;
export const CLASS_TOLERANCE_MS = 1_000;
export const SECTION_TOLERANCE_MS = 30_000;
// Closer than this earns nothing: chasing the last second would pick the same songs every time.
const SECTION_CLOSE_MS = 15_000;
const MAX_POOL = 80; // songs considered per section per attempt; keeps each attempt fast

export function shuffle(list, rng = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * With crossfade, each song starts `fadeMs` before the one before it ends, so it only moves the
 * clock on by its length minus the fade. The last song has nothing after it and plays in full.
 */
const sum = (tracks, fadeMs) => tracks.reduce((t, s) => t + s.durationMs - fadeMs, 0);

/**
 * Chooses songs from `pool` totalling as close as possible to `needMs`.
 * Within `slackMs` any total is equally good, so one is picked at random for variety.
 * Subset-sum over 100 ms buckets; each bucket keeps its exact total, so nothing drifts.
 */
export function pickSubset(pool, needMs, slackMs, rng, allowEmpty) {
  if (!pool.length || (needMs <= 0 && allowEmpty)) return [];
  const longest = Math.max(...pool.map((t) => t.durationMs));
  const limit = Math.floor((Math.max(needMs, 0) + longest) / BUCKET_MS) + 1;
  const total = new Float64Array(limit + 1).fill(-1);
  const via = new Int16Array(limit + 1).fill(-1);
  const from = new Int32Array(limit + 1).fill(-1);
  total[0] = 0;
  let top = 0;
  pool.forEach((track, i) => {
    // Walk downwards so a song can never be added to a total that already contains it.
    for (let b = top; b >= 0; b--) {
      if (total[b] < 0) continue;
      const next = total[b] + track.durationMs;
      const nb = Math.floor(next / BUCKET_MS);
      if (nb > limit || total[nb] >= 0) continue;
      total[nb] = next;
      via[nb] = i;
      from[nb] = b;
      if (nb > top) top = nb;
    }
  });

  const good = [];
  let best = -1;
  for (let b = allowEmpty ? 0 : 1; b <= top; b++) {
    if (total[b] < 0) continue;
    const miss = Math.abs(total[b] - needMs);
    if (miss <= slackMs) good.push(b);
    if (best < 0 || miss < Math.abs(total[best] - needMs)) best = b;
  }
  let b = good.length ? good[Math.floor(rng() * good.length)] : best;
  const picked = [];
  while (b > 0) {
    picked.push(pool[via[b]]);
    b = from[b];
  }
  return picked;
}

/**
 * Like pickSubset, but with a number of songs in `count`. Wide slack is met by drawing songs at
 * random, which varies more than the search; the search is for exact totals and tight spots.
 */
export function pickCounted(pool, needMs, slackMs, count, rng) {
  const most = Math.min(count.max, pool.length);
  const fewest = Math.min(count.min, most);
  if (most <= 0) return [];
  if (slackMs > 0) {
    for (let i = 0; i < 60; i++) {
      const picked = shuffle(pool, rng).slice(0, fewest + Math.floor(rng() * (most - fewest + 1)));
      if (picked.length && Math.abs(picked.reduce((t, s) => t + s.durationMs, 0) - needMs) <= slackMs) return picked;
    }
  }
  const width = Math.floor((Math.max(needMs, 0) + Math.max(...pool.map((t) => t.durationMs))) / BUCKET_MS) + 2;
  // Row n holds the totals that n songs can make.
  const total = new Float64Array((most + 1) * width).fill(-1);
  const via = new Int16Array(total.length).fill(-1);
  const from = new Int32Array(total.length).fill(-1);
  const top = new Int32Array(most + 1).fill(-1);
  total[0] = 0;
  top[0] = 0;
  pool.forEach((track, i) => {
    // Most songs first, so a song can never be added to a total that already contains it.
    for (let n = Math.min(i, most - 1); n >= 0; n--) {
      for (let b = 0; b <= top[n]; b++) {
        const at = n * width + b;
        if (total[at] < 0) continue;
        const next = total[at] + track.durationMs;
        const nb = Math.floor(next / BUCKET_MS);
        const to = (n + 1) * width + nb;
        if (nb >= width || total[to] >= 0) continue;
        total[to] = next;
        via[to] = i;
        from[to] = at;
        if (nb > top[n + 1]) top[n + 1] = nb;
      }
    }
  });
  let best = -1;
  for (let n = fewest; n <= most; n++) {
    for (let at = n * width; at <= n * width + top[n]; at++) {
      if (total[at] >= 0 && (best < 0 || Math.abs(total[at] - needMs) < Math.abs(total[best] - needMs))) best = at;
    }
  }
  // Too little time for that many songs: the shortest ones are the nearest there is.
  if (best < 0) return [...pool].sort((a, b) => a.durationMs - b.durationMs).slice(0, fewest);
  const picked = [];
  for (; via[best] >= 0; best = from[best]) picked.push(pool[via[best]]);
  return picked;
}

/** Each section's songs. A section without its own (undefined) can use any song from the others, once each. */
export function fillPools(pools) {
  const all = [...new Map(pools.flatMap((p) => p ?? []).map((t) => [t.uri, t])).values()];
  return pools.map((p) => p ?? all);
}

/** Puts the songs `order` (uri -> place) knows in that order, in the spots they have between them. The rest, and any in `stay`, keep theirs. */
export function inOrder(tracks, order, stay = []) {
  const moves = (t) => order.has(t.uri) && !stay.includes(t);
  const sorted = tracks.filter(moves).sort((a, b) => order.get(a.uri) - order.get(b.uri));
  return tracks.map((t) => (moves(t) ? sorted.shift() : t));
}

const isRange = (target) => typeof target === 'object';
/** The lengths a section can be expected to have. For a song count, that depends on its songs. */
function expected({ targetMs, pool }, fadeMs) {
  if (!isRange(targetMs)) return { min: targetMs, max: targetMs };
  const { min, max, count } = targetMs;
  if (!count || !pool.length) return { min, max };
  const lengths = pool.map((t) => t.durationMs - fadeMs).sort((a, b) => a - b);
  const quarter = Math.floor(lengths.length / 4);
  const lo = Math.max(min, count.min * lengths[quarter]);
  const hi = Math.min(max, count.max * lengths[lengths.length - 1 - quarter]);
  return lo <= hi ? { min: lo, max: hi } : { min, max };
}
const add = (list) => list.reduce((a, b) => a + b, 0);

/**
 * Which locked songs a new class can keep. `locks`: [{ id, index, track }], the section each is in and its place there.
 * `sections`: [{ id, targetMs, last }]. `taken`: songs already chosen elsewhere, by uri.
 * Returns { kept, lost }, where each lost one says `why`: 'section' (it's gone), 'taken' or 'room'.
 */
export function keepLocked(locks, sections, { fadeMs = 0, classMs, taken = new Set() }) {
  const kept = [];
  const lost = [];
  const length = (t) => t.durationMs - fadeMs;
  const held = new Map(sections.map((s) => [s.id, s.last ? [s.last] : []]));
  for (const lock of locks) {
    const { track } = lock;
    const section = sections.find((s) => s.id === lock.id);
    const why = () => {
      if (!section) return 'section';
      if (taken.has(track.uri)) return 'taken';
      if (track.durationMs <= 3 * fadeMs) return 'room';
      const songs = [...held.get(section.id), track];
      const lengthMs = add(songs.map(length));
      const { targetMs } = section;
      const most = isRange(targetMs) ? targetMs.max + CLASS_TOLERANCE_MS : targetMs + SECTION_TOLERANCE_MS;
      const { count } = targetMs;
      // A full section can't be topped up, so it has to be long enough already.
      if (lengthMs > most || (count && (songs.length > count.max || (songs.length === count.max && lengthMs < targetMs.min - fadeMs - CLASS_TOLERANCE_MS)))) return 'room';
      return add([...held.values()].flat().map(length)) + length(track) > classMs + CLASS_TOLERANCE_MS ? 'room' : '';
    };
    const reason = why();
    if (reason) lost.push({ ...lock, why: reason });
    else {
      kept.push(lock);
      held.get(section.id).push(track);
    }
  }
  return { kept, lost };
}

/**
 * How far each section, and the class end, is from plan. A fixed section is judged by when it ends,
 * so small misses never add up. A range is judged by its own length, and what follows starts afresh.
 */
export function measure(plan, targets, fadeMs = 0, classMs = add(targets)) {
  let actual = 0;
  let planned = 0;
  const ends = plan.map((tracks, i) => {
    const started = actual;
    actual += sum(tracks, fadeMs);
    if (i === plan.length - 1) actual += fadeMs;
    const lengthMs = actual - started;
    const target = targets[i];
    if (isRange(target)) {
      planned = actual;
      const offMs = lengthMs - Math.min(target.max, Math.max(target.min, lengthMs));
      const { count } = target;
      const songsOff = count ? tracks.length - Math.min(count.max, Math.max(count.min, tracks.length)) : 0;
      return { actualMs: actual, lengthMs, offMs, songsOff, ok: Math.abs(offMs) <= CLASS_TOLERANCE_MS && !songsOff };
    }
    planned += target;
    const offMs = actual - planned;
    return { actualMs: actual, lengthMs, offMs, ok: Math.abs(offMs) <= SECTION_TOLERANCE_MS };
  });
  return {
    ends,
    totalMs: actual,
    offMs: actual - classMs,
    ok: plan.every((t) => t.length)
      && Math.abs(actual - classMs) <= CLASS_TOLERANCE_MS
      && ends.every((e) => e.ok),
  };
}

/**
 * sections: [{ targetMs, pool, locked: [{ index, track }] }]. With ranges, give `classMs` too.
 * A locked song with index Infinity stays last in its section. A section can have an `order` its songs play in (see inOrder).
 * Returns { plan: [[track]], ...measure() }. When `ok` is false, it is the nearest fit found.
 * Settles for the first fit whose section changes are close; otherwise spends `polishMs` improving.
 */
export function fitClass(sections, { fadeMs = 0, exclude = new Set(), rng = Math.random, budgetMs = 1500, polishMs = 150, classMs = add(sections.map((s) => s.targetMs)) } = {}) {
  const targets = sections.map((s) => s.targetMs);
  const lockedUris = sections.flatMap((s) => (s.locked ?? []).map((l) => l.track.uri));
  const spans = sections.map((s) => expected(s, fadeMs));
  const room = sections.map((s, i) => spans[i].max - sum((s.locked ?? []).map((l) => l.track), fadeMs));
  const roomiest = room.indexOf(Math.max(...room));
  const started = performance.now();
  const elapsed = () => performance.now() - started;
  let best = null;
  let attempts = 0;

  do {
    const used = new Set([...exclude, ...lockedUris]);
    const plan = [];
    const fill = (i, roomMs, slackMs) => {
      const locked = [...(sections[i].locked ?? [])].sort((a, b) => a.index - b.index);
      const pool = shuffle(sections[i].pool.filter((t) => !used.has(t.uri) && t.durationMs > 3 * fadeMs), rng)
        .slice(0, MAX_POOL).map((track) => ({ track, durationMs: track.durationMs - fadeMs }));
      const need = roomMs - sum(locked.map((l) => l.track), fadeMs);
      const { count } = targets[i];
      const picked = count
        ? pickCounted(pool, need, slackMs, { min: Math.max(0, count.min - locked.length), max: count.max - locked.length }, rng)
        : pickSubset(pool, need, slackMs, rng, locked.length > 0);
      const tracks = shuffle(picked, rng).map((p) => p.track);
      for (const l of locked) tracks.splice(Math.min(l.index, tracks.length), 0, l.track);
      tracks.forEach((t) => used.add(t.uri));
      plan[i] = sections[i].order ? inOrder(tracks, sections[i].order, locked.map((l) => l.track)) : tracks;
      return sum(tracks, fadeMs);
    };
    // Any close section will do, for variety. Allow more room only if that keeps failing.
    const slack = attempts++ < 5 ? SECTION_CLOSE_MS : SECTION_TOLERANCE_MS;

    // How long a range may be this time, leaving the sections still to fill room to finish on time.
    const lengths = [];
    const windowFor = (i) => {
      const { min, max } = targets[i];
      const left = classMs - add(lengths.filter((l) => l !== undefined));
      const others = spans.filter((_, j) => j !== i && lengths[j] === undefined);
      const give = isRange(targets[roomiest]) ? 0 : SECTION_CLOSE_MS;
      const lo = Math.max(min, left - add(others.map((o) => o.max)) - give);
      const hi = Math.min(max, left - add(others.map((o) => o.min)) + give);
      return lo <= hi ? { lo, hi } : { lo: min, hi: max };
    };
    /** Fills an outer section. `behindMs`: how far the clock is behind plan where it joins the class. */
    const fillOuter = (i, behindMs) => {
      const tail = i === sections.length - 1 ? fadeMs : 0; // the last song has nothing to fade into
      let ms;
      if (isRange(targets[i])) {
        const { lo, hi } = windowFor(i);
        ms = fill(i, (lo + hi) / 2 - tail, (hi - lo) / 2);
      } else {
        ms = fill(i, targets[i] + behindMs - tail, slack);
      }
      lengths[i] = ms + tail;
      return isRange(targets[i]) ? 0 : behindMs + targets[i] - lengths[i];
    };

    // Work inwards from both ends of class, then let the roomiest section absorb what is left:
    // it has the most song combinations, so it can hit the class end almost exactly.
    // Each step makes up for the last one's miss, so small misses never add up.
    let behind = 0;
    for (let i = 0; i < roomiest; i++) behind = fillOuter(i, behind);
    behind = 0;
    for (let i = sections.length - 1; i > roomiest; i--) behind = fillOuter(i, behind);
    const tail = roomiest === sections.length - 1 ? fadeMs : 0;
    fill(roomiest, classMs - add(lengths.filter((l) => l !== undefined)) - tail, 0);

    const result = { plan, ...measure(plan, targets, fadeMs, classMs) };
    result.score =
      Math.max(0, Math.abs(result.offMs) - CLASS_TOLERANCE_MS) * 1000 +
      result.ends.reduce((t, e, i) => t + Math.max(0, Math.abs(e.offMs) - (isRange(targets[i]) ? CLASS_TOLERANCE_MS : SECTION_CLOSE_MS)) + Math.abs(e.songsOff ?? 0) * 60_000, 0) +
      plan.filter((t) => !t.length).length * 1e12;
    if (!best || result.score < best.score) best = result;
  } while (best.score > 0 && elapsed() < (best.ok ? polishMs : budgetMs));

  return best;
}

/**
 * Every song that could replace one and keep the timing, with the rest left alone: [{ track, plan, ...measure() }], in random order.
 * With an `order` (see inOrder), songs that suit that spot come first.
 */
export function swapOptions(plan, sectionIndex, trackIndex, pool, targets, { fadeMs = 0, exclude = new Set(), rng = Math.random, classMs = add(targets), order } = {}) {
  const inUse = new Set(plan.flat().map((t) => t.uri));
  const options = [];
  for (const track of shuffle(pool, rng)) {
    if (inUse.has(track.uri) || exclude.has(track.uri) || track.durationMs <= 3 * fadeMs) continue;
    const next = plan.map((tracks, i) =>
      i === sectionIndex ? tracks.map((t, j) => (j === trackIndex ? track : t)) : tracks);
    const measured = measure(next, targets, fadeMs, classMs);
    if (measured.ok) options.push({ track, plan: next, ...measured });
  }
  if (!order) return options;
  const places = (tracks) => tracks.map((t) => order.get(t.uri)).filter((p) => p !== undefined);
  const after = Math.max(-1, ...places(plan[sectionIndex].slice(0, trackIndex)));
  const before = Math.min(Infinity, ...places(plan[sectionIndex].slice(trackIndex + 1)));
  const suits = ({ track }) => order.get(track.uri) >= after && order.get(track.uri) <= before;
  return [...options.filter(suits), ...options.filter((o) => !suits(o))];
}

/**
 * Songs to follow the class, so there's music until `needMs` after its last song starts to hand over.
 * One long enough song if there is one (no change while people are still in the room), else as few
 * as possible. Empty when the pool can't cover it: a gap partway would be no better than silence.
 */
export function pickOverflow(plan, pool, needMs, { fadeMs = 0, exclude = new Set(), rng = Math.random } = {}) {
  const inUse = new Set(plan.flat().map((t) => t.uri));
  const free = shuffle(pool, rng).filter((t) => !inUse.has(t.uri) && !exclude.has(t.uri) && t.durationMs > 3 * fadeMs);
  const one = free.find((t) => t.durationMs >= needMs);
  if (one) return [one];
  const picked = [];
  for (const track of free.sort((a, b) => b.durationMs - a.durationMs)) {
    picked.push(track);
    if (sum(picked, fadeMs) + fadeMs >= needMs) return picked;
  }
  return [];
}

/**
 * Splits a past class where its sections start. starts: Map of song index -> section.
 * Each section runs to the next start, or the end; songs before the first start belong to none.
 */
export function splitClass(tracks, starts) {
  const at = [...starts.keys()].sort((a, b) => a - b);
  return at.map((from, i) => {
    const part = tracks.slice(from, at[i + 1]);
    return { section: starts.get(from), songs: part.length, lengthMs: sum(part, 0) };
  });
}

const PAST_ROOM_MS = 60_000; // either side of what past classes did, so there are songs to choose from
const HALF_MINUTE_MS = 30_000;
/**
 * How long sections should be, going by past classes: { id: { min, max } } in ms, for the ids in `learn`.
 * classes: [{ id: lengthMs }]. `set` holds the length of sections whose time she chose herself.
 * Each class is stretched to `classMs` around those, so the sections still add up to a whole class.
 */
export function timesFromPast(classes, learn, set, classMs) {
  const seen = {};
  for (const lengths of classes) {
    const mine = learn.filter((id) => lengths[id]);
    const rest = Object.entries({ ...lengths, ...set }).filter(([id]) => !learn.includes(id)).map(([, ms]) => ms);
    const left = classMs - add(rest);
    // A class without all the sections doesn't say how they'd share the time, so it isn't stretched.
    const stretch = mine.length === learn.length && left > 0 ? left / add(mine.map((id) => lengths[id])) : 1;
    for (const id of mine) (seen[id] ??= []).push(lengths[id] * stretch);
  }
  return Object.fromEntries(Object.entries(seen).map(([id, ms]) => [id, {
    min: Math.max(1, Math.floor((Math.min(...ms) - PAST_ROOM_MS) / HALF_MINUTE_MS)) * HALF_MINUTE_MS,
    max: Math.ceil((Math.max(...ms) + PAST_ROOM_MS) / HALF_MINUTE_MS) * HALF_MINUTE_MS,
  }]));
}
