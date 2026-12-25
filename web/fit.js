// Picks whole songs so every section ends on a song change and the class lands on time.
// The class end is strict. Section changes inside it get more room, because whole songs often
// can't fill a short section exactly: a 5 minute cool-down is too long for one song, too short for two.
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

/** How far each section change (when its next song starts), and the class end, is from plan. */
export function measure(plan, targetsMs, fadeMs = 0) {
  let actual = 0;
  let planned = 0;
  const ends = plan.map((tracks, i) => {
    actual += sum(tracks, fadeMs);
    if (i === plan.length - 1) actual += fadeMs;
    planned += targetsMs[i];
    return { actualMs: actual, plannedMs: planned, offMs: actual - planned };
  });
  return {
    ends,
    totalMs: actual,
    offMs: actual - planned,
    ok: plan.every((t) => t.length)
      && Math.abs(actual - planned) <= CLASS_TOLERANCE_MS
      && ends.every((e) => Math.abs(e.offMs) <= SECTION_TOLERANCE_MS),
  };
}

/**
 * sections: [{ targetMs, pool, locked: [{ index, track }] }]
 * Returns { plan: [[track]], ...measure() }. When `ok` is false, it is the nearest fit found.
 * Settles for the first fit whose section changes are close; otherwise spends `polishMs` improving.
 */
export function fitClass(sections, { fadeMs = 0, exclude = new Set(), rng = Math.random, budgetMs = 1500, polishMs = 150 } = {}) {
  const targets = sections.map((s) => s.targetMs);
  const lockedUris = sections.flatMap((s) => (s.locked ?? []).map((l) => l.track.uri));
  const plannedEnds = targets.map((_, i) => targets.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const classMs = plannedEnds.at(-1);
  const room = sections.map((s) => s.targetMs - sum((s.locked ?? []).map((l) => l.track), fadeMs));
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
      const tracks = shuffle(pickSubset(pool, need, slackMs, rng, locked.length > 0), rng).map((p) => p.track);
      for (const l of locked) tracks.splice(Math.min(l.index, tracks.length), 0, l.track);
      tracks.forEach((t) => used.add(t.uri));
      plan[i] = tracks;
      return sum(tracks, fadeMs);
    };
    // Any close section will do, for variety. Allow more room only if that keeps failing.
    const slack = attempts++ < 5 ? SECTION_CLOSE_MS : SECTION_TOLERANCE_MS;

    // Work inwards from both ends of class, then let the roomiest section absorb what is left:
    // it has the most song combinations, so it can hit the class end almost exactly.
    // Each step aims at the running clock, not the section length, so small misses never add up.
    let before = 0;
    let after = fadeMs; // the last song has nothing to fade into
    for (let i = 0; i < roomiest; i++) before += fill(i, plannedEnds[i] - before, slack);
    for (let i = sections.length - 1; i > roomiest; i--) after += fill(i, classMs - plannedEnds[i - 1] - after, slack);
    fill(roomiest, classMs - before - after, 0);

    const result = { plan, ...measure(plan, targets, fadeMs) };
    result.score =
      Math.max(0, Math.abs(result.offMs) - CLASS_TOLERANCE_MS) * 1000 +
      result.ends.reduce((t, e) => t + Math.max(0, Math.abs(e.offMs) - SECTION_CLOSE_MS), 0) +
      plan.filter((t) => !t.length).length * 1e12;
    if (!best || result.score < best.score) best = result;
  } while (best.score > 0 && elapsed() < (best.ok ? polishMs : budgetMs));

  return best;
}

/** Replaces one song and leaves the rest alone. Null when no single song keeps the timing. */
export function swapOne(plan, sectionIndex, trackIndex, pool, targetsMs, { fadeMs = 0, exclude = new Set(), rng = Math.random } = {}) {
  const inUse = new Set(plan.flat().map((t) => t.uri));
  for (const track of shuffle(pool, rng)) {
    if (inUse.has(track.uri) || exclude.has(track.uri) || track.durationMs <= 3 * fadeMs) continue;
    const next = plan.map((tracks, i) =>
      i === sectionIndex ? tracks.map((t, j) => (j === trackIndex ? track : t)) : tracks);
    const measured = measure(next, targetsMs, fadeMs);
    if (measured.ok) return { plan: next, ...measured };
  }
  return null;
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
