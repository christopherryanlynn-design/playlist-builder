import { fillPools, fitClass, inOrder, keepLocked, measure, pickOverflow, pickSubset, splitClass, swapOptions, timesFromPast } from './fit.js';
import { artistsFrom, findNew, titleOf, Used } from './fresh.js';
import { neighbours, parsePlayed, swapsToFit, timeMix, usualCut } from './mix.js';
import { pack, unpack } from './draft.js';
import { fromFile, replaceSetup, toFile } from './move.js';
import { lastSaid, timesAfter } from './went.js';
import { note, recent, stepOf } from './log.js';
import { matchTimes } from './read.js';
import { queryFor, songsFrom } from './songs.js';
import { toTracks } from './spotify.js';
import { samplePlaylists } from './sample.js';
import { pageTests } from './pagetests.js';

const MIN = 60_000;
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const songs = (n, rng, prefix) => Array.from({ length: n }, (_, i) => ({
  uri: `${prefix}${i}`, name: `${prefix}${i}`, artist: 'x', durationMs: Math.round(150_000 + rng() * 150_000),
}));
const classOf = (minutes, n, rng) => minutes.map((m, i) => ({ targetMs: m * MIN, pool: songs(n, rng, `s${i}-`) }));
const assert = (ok, message) => { if (!ok) throw new Error(message); };

const tests = {
  '45, 60 and custom classes land within 1 second, sections within 30, with 20 songs per section'() {
    let worst = 0;
    let worstSection = 0;
    let impossible = 0;
    let slowest = 0;
    for (let seed = 1; seed <= 50; seed++) {
      for (const minutes of [[8, 32, 5], [10, 43, 7], [5, 20, 4], [15, 60, 15]]) {
        const rng = seeded(seed);
        const sections = classOf(minutes, 20, rng);
        // 60 and 90 minute classes need more main-work music than 20 short songs may hold.
        sections[1].pool = songs(Math.max(20, minutes[1]), rng, 's1-');
        const t0 = performance.now();
        const r = fitClass(sections, { rng, polishMs: 20, budgetMs: 300 });
        slowest = Math.max(slowest, performance.now() - t0);
        worst = Math.max(worst, Math.abs(r.offMs));
        worstSection = Math.max(worstSection, ...r.ends.map((e) => Math.abs(e.offMs)));
        const about = `seed ${seed}, ${minutes}: ends off by ${r.ends.map((e) => e.offMs)}`;
        assert(Math.abs(r.offMs) <= 1000, about);
        if (!r.ok) {
          // Only excusable when no one, two or three songs could have filled the first section.
          impossible++;
          const d = sections[0].pool.map((t) => t.durationMs);
          const sums = d.flatMap((a, i) => [a, ...d.slice(i + 1).flatMap((b, j) => [a + b, ...d.slice(i + j + 2).map((c) => a + b + c)])]);
          assert(minutes[0] === 5 && sums.every((s) => Math.abs(s - 5 * MIN) > 30_000), about);
        }
      }
    }
    return `200 classes, worst class end ${(worst / 1000).toFixed(1)}s off, worst section change ${(worstSection / 1000).toFixed(1)}s off, ${impossible} with a section no songs could fill, slowest ${Math.round(slowest)}ms`;
  },
  'a section with no playlist uses the others, without repeats'() {
    const [a, b] = [songs(30, seeded(1), 'a'), songs(30, seeded(2), 'b')];
    const pools = fillPools([undefined, a, [...b, a[0]], undefined]);
    assert(pools[1] === a && pools[0].length === 60 && pools[3].length === 60, 'pools');
    for (let seed = 1; seed <= 20; seed++) {
      const r = fitClass([8, 25, 12, 5].map((m, i) => ({ targetMs: m * MIN, pool: pools[i] })), { rng: seeded(seed), polishMs: 20 });
      const uris = r.plan.flat().map((t) => t.uri);
      assert(r.ok && new Set(uris).size === uris.length, `seed ${seed}`);
    }
  },
  'never repeats a song, even when sections share a playlist'() {
    for (let seed = 1; seed <= 50; seed++) {
      const rng = seeded(seed);
      const pool = songs(40, rng, 'a');
      const r = fitClass([8, 32, 5].map((m) => ({ targetMs: m * MIN, pool })), { rng, polishMs: 20 });
      const uris = r.plan.flat().map((t) => t.uri);
      assert(r.ok && new Set(uris).size === uris.length, `seed ${seed}`);
    }
  },
  'locked songs keep their place and timing still lands'() {
    for (let seed = 1; seed <= 50; seed++) {
      const rng = seeded(seed);
      const sections = classOf([8, 32, 5], 25, rng);
      const track = sections[1].pool[3];
      sections[1].locked = [{ index: 2, track }];
      const r = fitClass(sections, { rng, polishMs: 20 });
      assert(r.ok && r.plan[1][2] === track, `seed ${seed}`);
      assert(r.plan.flat().filter((t) => t === track).length === 1, 'locked song repeated');
    }
  },
  'with crossfade, a second-by-second playback ends on time'() {
    for (const fadeMs of [3000, 5000, 8000]) {
      for (let seed = 1; seed <= 15; seed++) {
        const rng = seeded(seed);
        const sections = classOf([8, 32, 5], 30, rng);
        const r = fitClass(sections, { rng, fadeMs, polishMs: 20 });
        // Work the clock out independently: each song starts one fade before the last one ends.
        let end = fadeMs;
        const starts = r.plan.map((tracks) => tracks.map((t) => {
          const start = end - fadeMs;
          end = start + t.durationMs;
          return start;
        }));
        const about = `fade ${fadeMs}, seed ${seed}`;
        assert(r.ok && end === r.totalMs && Math.abs(end - 45 * MIN) <= 1000, `${about}: ends ${end}`);
        assert(Math.abs(starts[1][0] - 8 * MIN) <= 30_000 && Math.abs(starts[2][0] - 40 * MIN) <= 30_000, `${about}: ${starts}`);
        const swapped = swapOptions(r.plan, 1, 0, sections[1].pool, sections.map((s) => s.targetMs), { fadeMs, rng })[0];
        assert(!swapped || Math.abs(swapped.offMs) <= 1000, `${about}: swap`);
      }
    }
  },
  'builds vary, so class does not open with the same songs every time'() {
    const openings = new Set();
    for (let seed = 1; seed <= 12; seed++) {
      const r = fitClass([8, 32, 5].map((m, i) => ({ targetMs: m * MIN, pool: samplePlaylists[i].tracks })), { rng: seeded(seed) });
      openings.add(r.plan[0].map((t) => t.uri).sort().join());
    }
    assert(openings.size >= 6, `only ${openings.size} different warm-ups in 12 builds`);
    return `${openings.size} different warm-ups in 12 builds`;
  },
  'removed songs stay out'() {
    const rng = seeded(3);
    const sections = classOf([8, 32, 5], 25, rng);
    const exclude = new Set(sections[1].pool.slice(0, 5).map((t) => t.uri));
    const r = fitClass(sections, { rng, exclude });
    assert(r.ok && r.plan.flat().every((t) => !exclude.has(t.uri)), 'removed song came back');
  },
  'swap changes one song and keeps the timing'() {
    let swapped = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const rng = seeded(seed);
      const sections = classOf([8, 32, 5], 60, rng);
      const targets = sections.map((s) => s.targetMs);
      const before = fitClass(sections, { rng, polishMs: 20 });
      const after = swapOptions(before.plan, 1, 0, sections[1].pool, targets, { rng })[0];
      if (!after) continue;
      swapped++;
      const changed = after.plan.flat().filter((t, i) => t !== before.plan.flat()[i]);
      assert(changed.length === 1 && measure(after.plan, targets).ok, `seed ${seed}`);
    }
    assert(swapped > 0, 'no swap was ever possible');
    return `${swapped} of 30 classes had a one-song swap`;
  },
  'says so when it cannot fit, and finishes quickly'() {
    const rng = seeded(1);
    const t0 = performance.now();
    const short = fitClass(classOf([8, 32, 5], 3, rng), { rng, budgetMs: 200 });
    const empty = fitClass([{ targetMs: MIN, pool: [] }], { rng, budgetMs: 50 });
    assert(!short.ok && short.offMs < 0 && !empty.ok, 'claimed a fit');
    assert(performance.now() - t0 < 1500, 'too slow');
  },
  'matches an exhaustive search on small pools'() {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const pool = songs(10, rng, 'b');
      const need = 12 * MIN;
      let best = Infinity;
      for (let mask = 1; mask < 1024; mask++) {
        const total = pool.reduce((t, s, i) => (mask >> i & 1 ? t + s.durationMs : t), 0);
        best = Math.min(best, Math.abs(total - need));
      }
      const got = Math.abs(pickSubset(pool, need, 0, rng, false).reduce((t, s) => t + s.durationMs, 0) - need);
      assert(got - best <= 1000, `seed ${seed}: best ${best}, got ${got}`);
    }
  },
  'skips podcasts, local files, unplayable songs and duplicates'() {
    const item = { type: 'track', uri: 'u1', name: 'A', artists: [{ name: 'B' }, { name: 'C' }], duration_ms: 1000 };
    const got = toTracks([
      { item }, { item }, { item: null }, null,
      { item: { ...item, uri: 'u2', type: 'episode' } },
      { item: { ...item, uri: 'u3', is_local: true } },
      { item: { ...item, uri: 'u4', is_playable: false } },
    ]);
    assert(got.length === 1 && got[0].artist === 'B, C' && got[0].durationMs === 1000, JSON.stringify(got));
  },
  'a section with a range stays inside it and class still ends on time'() {
    const R = (min, max) => ({ min: min * MIN, max: max * MIN });
    const classes = [
      [50, [R(1.5, 2), 42, 6]],
      [50, [R(1.5, 2), R(35, 43), R(5, 8)]],
      [50, [R(1.5, 2), 9, R(30, 34), 6]],
      [45, [R(1.5, 2), 37, R(5, 7)]],
    ];
    let builds = 0;
    for (const fadeMs of [0, 5000]) {
      for (let seed = 1; seed <= 15; seed++) {
        for (const [minutes, targets] of classes) {
          const rng = seeded(seed);
          const sections = targets.map((t, i) => ({ targetMs: t.max ? t : t * MIN, pool: songs(40, rng, `s${i}-`) }));
          sections[0].pool.forEach((t, i) => { t.durationMs = 60_000 + i * 3000; }); // short breathwork tracks
          const classMs = minutes * MIN;
          const r = fitClass(sections, { rng, fadeMs, classMs, polishMs: 20 });
          const about = `fade ${fadeMs}, seed ${seed}, ${JSON.stringify(targets)}: ${JSON.stringify(r.ends)}`;
          // Work each section's length out independently: from its first song to the next section's.
          const lengths = r.plan.map((tracks, i) => tracks.reduce((t, x) => t + x.durationMs - fadeMs, 0) + (i === r.plan.length - 1 ? fadeMs : 0));
          assert(r.ok && Math.abs(lengths.reduce((a, b) => a + b, 0) - classMs) <= 1000, about);
          targets.forEach((t, i) => assert(!t.max || (lengths[i] >= t.min - 1000 && lengths[i] <= t.max + 1000), about));
          const swapped = swapOptions(r.plan, r.plan.length - 1, 0, sections.at(-1).pool, sections.map((s) => s.targetMs), { fadeMs, classMs, rng })[0];
          assert(!swapped || Math.abs(swapped.offMs) <= 1000, `${about}: swap`);
          builds++;
        }
      }
    }
    const rng = seeded(1);
    const long = fitClass([{ targetMs: R(1.5, 2), pool: songs(20, rng, 'a') }, { targetMs: 48 * MIN, pool: songs(40, rng, 'b') }], { rng, classMs: 50 * MIN, budgetMs: 100 });
    assert(!long.ok && !long.ends[0].ok && long.ends[0].offMs > 0, 'claimed a 2:30 song fits 1:30 to 2');
    return `${builds} classes`;
  },
  'a class set by song counts has them, ends on its peak song, and ends on time'() {
    const count = (min, max = min) => ({ count: { min, max } });
    const classMs = 50 * MIN;
    const any = { min: 0, max: classMs };
    const targets = [{ min: 1.5 * MIN, max: 2 * MIN }, { ...any, ...count(1) }, { ...any, ...count(6) },
      { ...any, ...count(3, 4) }, { ...any, ...count(2, 3) }, { min: 3 * MIN, max: 5 * MIN, ...count(1) }];
    let slowest = 0;
    const builds = new Set();
    for (const fadeMs of [0, 5000]) {
      for (const shared of [false, true]) { // a playlist per section, or one for everything but breathwork
        for (let seed = 1; seed <= 12; seed++) {
          const rng = seeded(seed);
          const one = songs(60, rng, 'one');
          const sections = targets.map((targetMs, i) => ({ targetMs, pool: shared ? one : songs(20, rng, `s${i}-`) }));
          sections[0].pool = songs(12, rng, 'breath').map((t, i) => ({ ...t, durationMs: 80_000 + i * 5000 }));
          const peak = sections[4].pool[7];
          sections[4].locked = [{ index: Infinity, track: peak }];
          const t0 = performance.now();
          const r = fitClass(sections, { rng, fadeMs, classMs, polishMs: 20 });
          slowest = Math.max(slowest, performance.now() - t0);
          const about = `fade ${fadeMs}, shared ${shared}, seed ${seed}: ${r.plan.map((t) => t.length)} ${JSON.stringify(r.ends)}`;
          const uris = r.plan.flat().map((t) => t.uri);
          assert(r.ok && Math.abs(r.totalMs - classMs) <= 1000 && new Set(uris).size === uris.length, about);
          targets.forEach(({ count: c }, i) => assert(!c || (r.plan[i].length >= c.min && r.plan[i].length <= c.max), about));
          assert(r.plan[4].at(-1) === peak, `${about}: peak isn't last`);
          builds.add(uris.join());
        }
      }
    }
    const few = fitClass([{ targetMs: { ...any, ...count(4) }, pool: songs(2, seeded(1), 'f') }], { rng: seeded(1), classMs, budgetMs: 50 });
    assert(!few.ok && few.ends[0].songsOff === -2, 'claimed 4 songs from a playlist of 2');
    return `${builds.size} different classes, slowest ${Math.round(slowest)}ms`;
  },
  'a past class splits where its sections start'() {
    const tracks = songs(9, seeded(2), 'p');
    const got = splitClass(tracks, new Map([[7, 'c'], [1, 'a'], [2, 'b']])); // marked out of order, first song unmarked
    assert(got.map((p) => `${p.section}${p.songs}`).join() === 'a1,b5,c2', JSON.stringify(got));
    assert(got[1].lengthMs === tracks.slice(2, 7).reduce((t, x) => t + x.durationMs, 0), 'wrong length');
    assert(splitClass(tracks, new Map()).length === 0, 'no marks should give no sections');
  },
  'past classes give section times that add up to a class of any length'() {
    const past = [{ breath: 2, warm: 3.6, build: 23.3, steady: 10.9, push: 7, straps: 3 }, { breath: 1.5, warm: 4, build: 19, steady: 14.2, push: 11, straps: 5 }]
      .map((c) => Object.fromEntries(Object.entries(c).map(([id, m]) => [id, m * MIN])));
    const learn = ['build', 'steady', 'push'];
    const set = { breath: 1.75 * MIN, straps: 4 * MIN };
    let builds = 0;
    let slowest = 0;
    for (const classes of [past.slice(0, 1), past]) {
      for (const minutes of [45, 50, 55]) {
        const classMs = minutes * MIN;
        const t = timesFromPast(classes, learn, set, classMs);
        const spans = learn.map((id) => t[id]);
        const least = spans.reduce((a, x) => a + x.min, 9.4 * MIN);
        const most = spans.reduce((a, x) => a + x.max, 9.4 * MIN);
        assert(least < classMs && most > classMs, `${minutes} min: ${least / MIN} to ${most / MIN}`);
        const n = (min, max) => ({ count: { min, max } });
        const targets = [{ min: 1.5 * MIN, max: 2 * MIN }, { min: 0, max: classMs, ...n(1, 1) }, { ...t.build, ...n(5, 6) }, { ...t.steady, ...n(3, 4) }, { ...t.push, ...n(2, 3) }, { min: 3 * MIN, max: 5 * MIN, ...n(1, 1) }];
        for (const fadeMs of [0, 5000]) {
          for (let seed = 1; seed <= 6; seed++) {
            const rng = seeded(seed);
            const sections = targets.map((targetMs, i) => ({ targetMs, pool: i ? songs(24, rng, `p${i}-`) : songs(12, rng, 'b').map((x, j) => ({ ...x, durationMs: 80_000 + j * 5000 })) }));
            const t0 = performance.now();
            const r = fitClass(sections, { rng, fadeMs, classMs, polishMs: 20 });
            slowest = Math.max(slowest, performance.now() - t0);
            assert(r.ok, `${minutes} min, ${classes.length} classes, fade ${fadeMs}, seed ${seed}: ${JSON.stringify(r.ends)}`);
            builds++;
          }
        }
      }
    }
    const partial = timesFromPast([{ build: 20 * MIN }], learn, set, 50 * MIN);
    assert(partial.build.min === 19 * MIN && partial.build.max === 21 * MIN && !partial.steady, JSON.stringify(partial));
    return `${builds} classes, slowest ${Math.round(slowest)}ms`;
  },
  'overflow covers 2 minutes past the end, with no repeats and one song when one is enough'() {
    for (const fadeMs of [0, 8000]) {
      for (let seed = 1; seed <= 30; seed++) {
        const rng = seeded(seed);
        const sections = classOf([9, 35, 6], 40, rng);
        const { plan, totalMs, offMs } = fitClass(sections, { rng, fadeMs, polishMs: 20 });
        const need = 2 * MIN - offMs + fadeMs;
        const over = pickOverflow(plan, sections[2].pool, need, { fadeMs, rng });
        const about = `fade ${fadeMs}, seed ${seed}`;
        assert(over.length === 1 && !plan.flat().includes(over[0]), about);
        assert(totalMs - fadeMs + over[0].durationMs >= 52 * MIN, `${about}: too short`);
      }
    }
    const short = [50_000, 60_000, 70_000].map((durationMs, i) => ({ uri: `t${i}`, durationMs }));
    assert(pickOverflow([[]], short, 2 * MIN).length === 2, 'two short songs should cover it');
    assert(pickOverflow([[short[2]]], short, 2 * MIN).length === 0, 'claimed cover it does not have');
    assert(pickOverflow([[]], short, 2 * MIN, { exclude: new Set(['t0', 't1']) }).length === 0, 'removed song came back');
  },
  'a mixed playlist adds up typed times, finds the class end and flags moved songs'() {
    for (const [text, s] of [['2:58', 178], ['258', 178], [' 12:05 ', 725], ['0:45', 45], ['2:75', 0], ['3', 0], ['', 0], ['abc', 0]]) {
      assert(parsePlayed(text) === s * 1000, `${text} gave ${parsePlayed(text)}`);
    }
    const tracks = ['a', 'b', 'c', 'd'].map((uri) => ({ uri, durationMs: 200_000 }));
    const times = Object.fromEntries(tracks.slice(0, 3).map((t, i) => [t.uri, { ms: 180_000, by: neighbours(tracks, i) }]));
    const whole = timeMix(tracks, times, 9 * MIN);
    assert(whole.end === 2 && whole.offMs === 0 && !whole.untimed && !whole.moved, JSON.stringify(whole));
    assert(whole.guessed && whole.rows[3].startMs === 9 * MIN && whole.rows[3].playedMs === 180_000, 'untimed song should lose as much as the others');
    assert(timeMix(tracks, { a: times.a }, 9 * MIN).rows[3].playedMs === 200_000, 'one typed time is too few to estimate from');
    const chosen = timeMix(tracks, times, 9 * MIN, 'd');
    assert(chosen.end === 3 && chosen.offMs === 180_000 && chosen.untimed === 1, JSON.stringify(chosen));
    // Swapping the last two changes what's next to b, c and d; a's transitions are untouched.
    const swapped = timeMix([tracks[0], tracks[1], tracks[3], tracks[2]], times, 9 * MIN, 'c');
    assert(swapped.rows.map((r) => r.moved).join() === 'false,true,false,true', JSON.stringify(swapped.rows));
    assert(timeMix(tracks, { a: { ms: 528_000, by: ['', 'b'] } }, 9 * MIN).rows[0].long, 'typo not flagged');
    assert(timeMix([], {}, 9 * MIN).totalMs === 0, 'empty playlist');
  },
  'times read from a picture go to the right songs'() {
    const tracks = ['Midnight City', 'Go!', 'Mr. Brightside', 'Young Folks', 'Midnight City'].map((name, i) => ({ uri: `t${i}`, name, artist: `Artist ${i}`, durationMs: 220_000 }));
    const word = (text, x1, y) => ({ text, x0: x1 - text.length * 10, x1, y0: y - 8, y1: y + 8 });
    const row = (i, time, y) => [word(tracks[i].name, 300, y - 10), word(tracks[i].artist, 280, y + 10), word('128', 700, y), word(time, 900, y)];
    // 312 lost its colon, 9:58 is longer than its song, and the last line is the player, with another song's clock.
    const words = [...row(0, '3:01', 50), ...row(1, '3:02', 110), ...row(2, '312', 170), ...row(3, '9:58', 230), ...row(4, '2:47', 290), word('Go!', 100, 350), word('3:40', 600, 350)];
    const got = [...matchTimes(words, tracks)].join(' ');
    assert(got === 't0,181000 t1,182000 t2,192000 t4,167000', got);
    assert(matchTimes([], tracks).size === 0, 'nothing read');
    // A name it can't read is the song between its neighbours, unless a row is missing there too.
    const odd = (time, y) => [word('~~', 300, y - 10), word(time, 900, y)];
    const filled = [...matchTimes([...row(0, '3:01', 50), ...odd('3:02', 110), ...row(2, '3:12', 170), ...row(3, '2:58', 230)], tracks)].join(' ');
    assert(filled.includes('t1,182000') && filled.split(' ').length === 4, filled);
    const gap = matchTimes([...row(0, '3:01', 50), ...odd('3:02', 110), ...row(3, '2:58', 230), ...row(4, '2:47', 290)], tracks);
    assert(gap.size === 3 && !gap.has('t1') && !gap.has('t2'), 'guessed at a gap');
  },
  'sample playlists fit the default 50 minute class, and 45 and 60'() {
    for (const minutes of [[9, 35, 6], [8, 32, 5], [11, 42, 7]]) {
      const r = fitClass(minutes.map((m, i) => ({ targetMs: m * MIN, pool: samplePlaylists[i].tracks })), { rng: seeded(7) });
      assert(r.ok, `${minutes}: ${r.offMs}`);
    }
  },

  'another version of a song is a repeat, a cover or a different song is not'() {
    const used = new Used([{ name: 'Déjà Vu (feat. JAY-Z)', artists: ['Beyoncé', 'JAY-Z'] }, { name: '愛', artists: ['林'] }, { name: '(Untitled)', artists: ['X'] }]);
    for (const [name, artist, expected] of [['Deja Vu - 2011 Remaster', 'Beyoncé', true], ['Déjà vu [Live]', 'JAY-Z, Beyoncé', true], ['Deja Vu', 'Olivia Rodrigo', false],
      ['Halo', 'Beyoncé', false], ['愛', '林', true], ['愛情', '林', false], ['(Other)', 'X', false]]) {
      assert(used.has({ name, artists: artist.split(', ') }) === expected, `${name} by ${artist}`);
    }
    assert(titleOf('(Untitled)') === 'untitled', 'a title all in brackets keeps its words');
  },

  'artists are sorted by the section they were played in'() {
    const tracks = [['A', 'Z'], ['B'], ['C'], ['A']].map((artists, i) => ({ name: `${i}`, artists }));
    const { all, bySection } = artistsFrom([{ tracks, starts: [[1, 'warm'], [3, 'cool']] }, { tracks: [{ name: 'n', artists: ['D'] }], starts: [] }]);
    assert(all.join() === 'A,B,C,D' && bySection.get('warm').join() === 'B,C' && bySection.get('cool').join() === 'A' && bySection.size === 2, 'wrong sections');
  },

  async 'an artist with a comma in the name is one artist'() {
    const by = (id, name, ...artists) => toTracks([{ item: { type: 'track', uri: id, name, artists: artists.map((a) => ({ name: a })), duration_ms: 200_000 } }])[0];
    const { all } = artistsFrom([{ tracks: [by('1', 'September', 'Earth, Wind & Fire', 'The Emotions')] }]);
    assert(all.join('|') === 'Earth, Wind & Fire', `got ${all.join('|')}`);
    const spot = [by('2', 'Fantasy', 'Earth, Wind & Fire'), by('3', 'Old Man Gloom', 'Earth'), by('4', 'EARFQUAKE', 'Tyler, The Creator')];
    const section = { min: 0, max: 3_000_000, songs: 1, ideas: [], artists: [] };
    const pools = await findNew([{ ...section, ideas: [{ song: 'Earfquake', artist: 'Tyler, The Creator' }] }], new Used(), async () => spot);
    assert(pools[0].pool.map((t) => t.uri).join() === '4', 'the idea was dropped');
    const theirs = await findNew([{ ...section, artists: all }], new Used(), async () => spot);
    assert(theirs[0].pool.map((t) => t.uri).join() === '2', 'songs by a different artist');
  },

  async 'new songs are never repeats, never twice, and short sections get songs that fit'() {
    let running = 0;
    let most = 0;
    const search = async (text) => {
      most = Math.max(most, ++running);
      await null;
      running--;
      const artist = /artist:"(.*)"/.exec(text)?.[1] ?? text.split(' ').at(-1);
      return [...Array.from({ length: 10 }, (_, i) => ({ uri: `${artist}${i}`, name: `Song ${artist}${i}`, artists: [artist], durationMs: i === 9 ? 100_000 : 200_000 + i })),
        { uri: 'k', name: 'Karaoke', artists: ['Someone else'], durationMs: 100_000 }];
    };
    const used = new Used([{ name: 'Song A9 - Live', artists: ['A'] }, { name: 'Song Idea1', artists: ['Idea'] }]);
    const artists = ['A', 'B', 'C', 'D', 'E'];
    const [short, long] = await findNew([
      { min: 90_000, max: 120_000, songs: 0, ideas: [], artists },
      { min: 0, max: 3_000_000, songs: 3, ideas: [{ song: 'Song Idea2', artist: 'Idea' }, { song: 'Song Idea1', artist: 'Idea' }], artists },
    ], used, search);
    const found = [...short.pool, ...long.pool];
    assert(short.pool.filter((t) => t.durationMs === 100_000).length >= 3, 'too few songs short enough');
    assert(new Set(found.map((t) => t.uri)).size === found.length, 'a song twice');
    assert(!found.some((t) => used.has(t) || t.uri === 'k'), 'a repeat, or another artist');
    assert(long.pool[0].uri === 'Idea2' && long.pool[1].artists[0] === 'Idea' && long.byArtists && long.pool.length >= 9, 'ideas come first, artists fill in');
    const few = await findNew([1, 1, 1].map(() => ({ min: 0, max: 3_000_000, songs: 1, ideas: [], artists: ['A'] })), used, search);
    assert(few.every((s) => s.pool.length >= 4), 'a section was left with no songs');
    assert(most <= 4, `${most} searches at once`);
  },

  'a section with a vibe plays in the order suggested, around locked songs'() {
    const t = (uri) => ({ uri });
    const order = new Map([['a', 0], ['b', 1], ['c', 2], ['d', 3]]);
    const mixed = ['d', 'x', 'c', 'a'].map(t);
    assert(inOrder(mixed, order).map((s) => s.uri).join('') === 'axcd', 'wrong order');
    assert(inOrder(mixed, order, [mixed[0]]).map((s) => s.uri).join('') === 'dxac', 'a locked song moved');
    const rng = seeded(4);
    const sections = classOf([8, 32, 5], 24, rng);
    sections[1].order = new Map(sections[1].pool.map((s, i) => [s.uri, i]));
    const r = fitClass(sections, { rng });
    const places = r.plan[1].map((s) => sections[1].order.get(s.uri));
    assert(r.ok && places.every((p, i) => !i || p > places[i - 1]), `ok ${r.ok}, places ${places}`);
  },

  'every swap offered keeps the timing, and ones that suit the spot come first'() {
    const same = (uri) => ({ uri, durationMs: 200_000 });
    const plan = [[same('a'), same('b'), same('c')]];
    const pool = [...plan[0], same('late'), { uri: 'long', durationMs: 300_000 }, same('mid'), same('unknown'), same('out')];
    const order = new Map([['a', 0], ['mid', 1], ['b', 2], ['c', 3], ['late', 4]]);
    const options = swapOptions(plan, 0, 1, pool, [600_000], { order, exclude: new Set(['out']), rng: seeded(1) });
    assert(options[0].track.uri === 'mid' && options.length === 3 && options.every((o) => o.ok && o.plan[0][1] === o.track), options.map((o) => o.track.uri).join());
  },

  async 'new songs say which suggestion they came from'() {
    const search = async (text) => (text.startsWith('Known') ? [{ uri: 'k', name: 'Known - Live', artists: ['A'], durationMs: 200_000 }] : [{ uri: 'o', name: 'Other', artists: ['B'], durationMs: 200_000 }]);
    const ideas = [{ song: 'Known', artist: 'A' }, { song: 'Missing', artist: 'B' }];
    const [{ picks }] = await findNew([{ min: 0, max: 3_000_000, songs: 1, ideas, artists: [], vibe: true }], new Used(), search);
    assert(picks.get('k').idea === ideas[0] && picks.get('o').at === 1 && !picks.get('o').idea, 'wrong idea');
  },

  'song search asks for each word, and lists each song once with the best known first'() {
    assert(queryFor('h') === '' && queryFor('!!! ??') === '', 'searched for too little');
    assert(queryFor('Holocene by Bon I') === '(recording:"Holocene"^4 OR artist:"Holocene") AND (recording:"Bon"^4 OR artist:"Bon") AND (recording:"I"^4 OR artist:"I" OR recording:I*^4 OR artist:I*)', queryFor('Holocene by Bon I'));
    const on = (title, name, score, releases, more) => ({ title, score, releases: Array(releases).fill({}), 'artist-credit': [{ name, joinphrase: ' & ' }, { name: 'Z' }], ...more });
    const songs = songsFrom([on('Halo (live)', 'Cover', 100, 1), on('Halo', 'Star', 95, 30), on('Halo (remix)', 'Star', 100, 2), on('Halo', 'Film', 100, 40, { video: true }), { title: 'No artist' }]);
    assert(JSON.stringify(songs) === JSON.stringify([{ song: 'Halo', artist: 'Star & Z' }, { song: 'Halo (live)', artist: 'Cover & Z' }]), JSON.stringify(songs));
    assert(songsFrom(undefined).length === 0, 'no recordings');
  },

  async 'a section with its own song shares only with others on that song'() {
    const search = async (text) => [{ uri: text, name: text, artists: [text.split(' ')[1]], durationMs: 200_000 }];
    const section = (song, like) => ({ min: 0, max: 3_000_000, songs: 1, ideas: song ? [{ song, artist: `${song}s` }] : [], artists: [], like });
    const found = await findNew([section('a', 'one'), section('b', 'two'), section('c', 'one'), section('d'), section('', 'three')], new Used(), search);
    const got = found.map((s) => s.pool.map((t) => t.name[0]).sort().join(''));
    assert(got.join() === 'ac,b,ac,abcd,abcd', got.join());
  },

  async 'a mixed playlist and a past class list their songs before any class is built'() {
    const frame = document.createElement('iframe');
    frame.src = 'index.html';
    document.body.append(frame);
    try {
      await new Promise((done) => { frame.onload = done; });
      const $ = (id) => frame.contentDocument.getElementById(id);
      const until = async (ready, what) => {
        for (let i = 0; !ready(); i++) {
          assert(i < 100, what);
          await new Promise((done) => { setTimeout(done, 50); });
        }
      };
      $('sample').click(); // made-up songs, so it works signed in or out and saves nothing
      await until(() => !$('builder').hidden, 'the page did not open');
      for (const [panel, songs] of [['mix', 'mix-songs'], ['past', 'past-songs']]) {
        $(`${panel}-open`).click();
        const list = $(`${panel}-list`);
        list.value = samplePlaylists[1].id;
        list.dispatchEvent(new Event('change'));
        await until(() => $(songs).children.length === samplePlaylists[1].tracks.length, `${panel}: no songs listed`);
      }
    } finally {
      frame.remove();
    }
  },

  'a swap for a mixed class is offered only if it gets nearer, best first, and counts what Mix takes'() {
    const t = (uri, seconds) => ({ uri, durationMs: seconds * 1000 });
    const tracks = ['a', 'b', 'c', 'after'].map((uri) => t(uri, 200));
    const times = Object.fromEntries(['a', 'b', 'c'].map((uri) => [uri, { ms: 190_000, by: ['', ''] }]));
    const mixed = timeMix(tracks, times, 600_000, 'c'); // 9:30 against 10:00
    assert(mixed.cutMs === 10_000 && mixed.offMs === -30_000, `cut ${mixed.cutMs}, off ${mixed.offMs}`);
    const pool = [t('exact', 230), t('near', 225), t('shorter', 150), t('far', 300), t('after', 230)];
    const options = swapsToFit(tracks, mixed, () => pool);
    assert(options.map((o) => `${o.track.uri}:${o.offMs}:${o.totalMs}`).join() === 'exact:0:600000,near:-5000:595000', JSON.stringify(options));
    assert(options[0].index !== options[1].index, 'two swaps for one spot');
    assert(usualCut({ x: { cutMs: 4000 }, y: {}, z: { cutMs: 9000 }, w: { cutMs: 6000 } }) === 6000 && usualCut({}) === 0, 'wrong usual cut');
  },

  'a class planned for Mix lands on time once every song loses that much'() {
    const cutMs = 6_500;
    const rng = seeded(9);
    const r = fitClass(classOf([8, 32, 10], 24, rng), { fadeMs: cutMs, rng });
    const tracks = r.plan.flat();
    const mixed = timeMix(tracks, Object.fromEntries(tracks.map((x) => [x.uri, { ms: x.durationMs - cutMs, by: ['', ''] }])), 50 * MIN, tracks.at(-1).uri);
    assert(r.ok && Math.abs(mixed.offMs + cutMs) <= 1000, `off ${mixed.offMs}`); // the last song's own cut is the start of the next one
  },

  'a class kept through a reload comes back the same'() {
    const [a, b, c] = ['a', 'b', 'c'].map((uri) => ({ uri, name: uri, artists: [uri], durationMs: 200_000 }));
    const idea = { song: 'a', artist: 'a' };
    const work = {
      locked: new Set(['a']), removed: new Set(['c']), swapped: new Map([['c', 'one']]), editing: null, unsaved: { playlist: { id: 'p' }, done: 0 }, name: 'Mine',
      result: { plan: [[a, b]], ends: [{ ok: true }], totalMs: 400_000, overflow: [c], extras: [{ track: c, name: 'One' }], exit: { pool: [b, c], song: c }, extra: { songs: 1 }, added: new Set(['b']), choosing: { uri: 'a' },
        setup: [{ id: 'one', targetMs: { min: 1, max: 2 }, pool: [a, b, c], last: b, picks: new Map([['a', { at: 0, idea }]]), order: new Map([['a', 0]]), byHand: true }] },
    };
    const back = unpack(JSON.parse(JSON.stringify(pack(work))));
    const { result } = back;
    const [s] = result.setup;
    assert(result.plan[0][1] === s.last && result.exit.song === result.overflow[0] && result.extras[0].track === s.pool[2], 'the same song came back as two');
    assert(back.locked.has('a') && back.removed.has('c') && back.swapped.get('c') === 'one' && back.unsaved.playlist.id === 'p' && back.name === 'Mine', 'something was lost');
    assert(s.picks.get('a').idea.song === 'a' && s.order.get('a') === 0 && s.byHand && !result.choosing && !result.added.size && result.extra.pool === undefined, 'the setup changed');
    assert(unpack({ version: 0 }) === null && unpack(null) === null, 'read something that is not a class');
  },

  'how class went moves a section the right way, and the newest class counts'() {
    const span = (t) => `${t.minutes}-${t.max}`;
    assert(span(timesAfter('long', 20 * MIN, { minutes: 19.5, max: 22 })) === '18.5-19.5', 'long, a range');
    assert(span(timesAfter('short', 4 * MIN, {})) === '4.5-5.5' && span(timesAfter('short', 4 * MIN, { minutes: 3, max: 6 })) === '4.5-6', 'short');
    const tiny = timesAfter('long', 40_000, {});
    assert(tiny.minutes >= 0.5 && tiny.max > tiny.minutes, 'a very short section');
    const went = { new: { at: 2, said: { a: 'worked', b: 'short', d: 'feel' }, lengths: { b: 5 }, used: ['d'] }, old: { at: 1, said: { a: 'long', b: 'long', c: 'feel' }, lengths: { b: 9 } } };
    const said = lastSaid(went);
    assert(!said.has('a') && !said.has('d') && said.get('b').said === 'short' && said.get('b').ranMs === 5 && said.get('c').id === 'old', JSON.stringify([...said]));
  },

  'a setup file carries everything but the sign-in, and a bad one changes nothing'() {
    const storeOf = (items) => Object.defineProperties({ ...items }, Object.fromEntries(Object.entries({
      getItem(k) { return this[k] ?? null; }, setItem(k, v) { if (v === 'too big') throw new Error('full'); this[k] = v; }, removeItem(k) { delete this[k]; },
    }).map(([k, value]) => [k, { value }])));
    const from = storeOf({ 'pb.class': '[{"id":"x"}]', 'pb.class:reset': '[]', 'pb.fade': 'mix', 'pb.token': 'secret', 'pb.log': '[]', 'pb.draft': '{}', other: '1' });
    const text = toFile(from);
    assert(!text.includes('secret') && !text.includes('pb.log') && !text.includes('pb.draft') && !text.includes('other'), text);
    const to = storeOf({ 'pb.token': 'mine', 'pb.class': '[]', 'pb.learned': '{}', 'pb.draft:reset': '{}' });
    replaceSetup(to, fromFile(text).setup);
    assert(JSON.stringify(Object.entries(to).sort()) === JSON.stringify([['pb.class', '[{"id":"x"}]'], ['pb.class:reset', '[]'], ['pb.fade', 'mix'], ['pb.token', 'mine']]), JSON.stringify(to));
    const file = (setup) => JSON.stringify({ app: 'playlist-builder', version: 1, setup });
    for (const bad of ['', '{}', 'null', file({}), file({ 'pb.class': '{}' }), file({ 'pb.class': '[null]' }), file({ 'pb.class': '[]', 'pb.token': '{}' }), file({ 'pb.class': '[]', 'pb.mix': 'null' })]) {
      let said = '';
      try { fromFile(bad); } catch (err) { said = err.message; }
      assert(said.includes('nothing was changed'), `took ${bad}`);
    }
    const before = JSON.stringify(to);
    try { replaceSetup(to, { 'pb.class': '[]', 'pb.mix': 'too big' }); } catch { /* expected */ }
    assert(JSON.stringify(Object.entries(to).sort()) === JSON.stringify(Object.entries(JSON.parse(before)).sort()), 'a setup that did not fit was half loaded');
  },

  async 'a song moves within its section and Undo puts it back'() {
    const frame = document.createElement('iframe');
    frame.src = 'index.html';
    document.body.append(frame);
    try {
      await new Promise((done) => { frame.onload = done; });
      const page = frame.contentDocument;
      const until = async (ready, what) => {
        for (let i = 0; !ready(); i++) {
          assert(i < 100, what);
          await new Promise((done) => { setTimeout(done, 50); });
        }
      };
      page.getElementById('sample').click();
      await until(() => !page.getElementById('builder').hidden, 'the page did not open');
      page.getElementById('build').click();
      await until(() => !page.getElementById('result').hidden, 'no class was built');
      const names = () => [...page.querySelectorAll('#tracks .group')].map((g) => [...g.querySelectorAll('.song')].map((s) => s.textContent.replace(s.querySelector('.at')?.textContent ?? '', '')).join('|')); // without when it starts, which moves
      const title = page.getElementById('result-title').textContent;
      const before = names();
      page.querySelectorAll('#tracks .group')[2].querySelector('.move:not(:disabled)').click();
      const after = names();
      const [first, second] = before[2].split('|');
      assert(after[2].startsWith(`${second}|${first}|`) && after.every((g, i) => i === 2 || g === before[i]), 'the wrong song moved');
      assert(page.getElementById('result-title').textContent === title, 'the length changed');
      page.getElementById('undo').click();
      assert(names().join() === before.join(), 'Undo did not put it back');
    } finally {
      frame.remove();
    }
  },

  async 'Undo brings back the class from before a build, and a length out of reach is said first'() {
    const frame = document.createElement('iframe');
    frame.src = 'index.html';
    document.body.append(frame);
    try {
      await new Promise((done) => { frame.onload = done; });
      const page = frame.contentDocument;
      const $ = (id) => page.getElementById(id);
      const until = async (ready, what) => {
        for (let i = 0; !ready(); i++) {
          assert(i < 100, what);
          await new Promise((done) => { setTimeout(done, 50); });
        }
      };
      $('sample').click();
      await until(() => !$('builder').hidden, 'the page did not open');
      const setLength = (n) => { $('length').value = n; $('length').dispatchEvent(new Event('change')); };
      assert(!$('length-note').textContent, 'warned about a length that works');
      setLength(20);
      assert($('length-note').textContent.includes('Class is 20'), 'no warning at 20 min');
      setLength(150);
      assert($('length-note').textContent.includes('at most'), 'no warning at 150 min');
      setLength(50);
      const names = () => [...page.querySelectorAll('#tracks .song a, #tracks .song')].map((s) => s.firstChild.textContent).join('|');
      $('build').click();
      await until(() => !$('result').hidden, 'no class was built');
      page.querySelector('[data-lock]').click();
      const [first, name] = [names(), $('name').value = 'Mine'];
      $('build').click();
      await until(() => names() !== first && !$('build').disabled, 'no second class was built');
      assert($('undo').textContent === 'Undo build', $('undo').textContent);
      $('undo').click();
      assert(names() === first && $('name').value === name && page.querySelectorAll('[data-lock][aria-pressed=true]').length === 1, 'the first class came back changed');
    } finally {
      frame.remove();
    }
  },

  'locked songs are kept for a new class where they still fit'() {
    const t = (uri, minutes) => ({ uri, durationMs: minutes * 60_000 });
    const range = (min, max, count) => ({ min: min * 60_000, max: max * 60_000, timed: true, count });
    const lock = (id, track) => ({ id, index: 0, track });
    const sections = [
      { id: 'one', targetMs: range(3, 5, { min: 1, max: 1 }) },
      { id: 'two', targetMs: range(0, 50, { min: 2, max: 2 }), last: t('last', 4) },
      { id: 'fixed', targetMs: 5 * 60_000 },
    ];
    const run = (locks, options) => {
      const { kept, lost } = keepLocked(locks, sections, { classMs: 50 * 60_000, ...options });
      return [...kept.map((l) => l.track.uri), ...lost.map((l) => `${l.track.uri}:${l.why}`)].join();
    };
    assert(run([lock('one', t('a', 4)), lock('two', t('b', 3)), lock('fixed', t('c', 5))]) === 'a,b,c', 'a song that fits was let go');
    assert(run([lock('gone', t('a', 4)), lock('one', t('b', 4))], { taken: new Set(['b']) }) === 'a:section,b:taken', 'wrong reasons');
    assert(run([lock('one', t('a', 6)), lock('one', t('b', 2)), lock('fixed', t('c', 6))]) === 'a:room,b:room,c:room', 'a song of the wrong length was kept');
    assert(run([lock('two', t('a', 3)), lock('two', t('b', 3))]) === 'a,b:room', 'too many songs, or the last one was not counted');
    assert(run([lock('one', t('a', 4)), lock('two', t('b', 3))], { classMs: 10 * 60_000 }) === 'a,b:room', 'locked songs longer than class');
  },
  'the log names what was pressed, and keeps the newest steps that fit'() {
    const box = document.createElement('div');
    box.innerHTML = '<button aria-label="Lock Song A">Locked</button><button aria-label="Remove Core">✕</button><button>Build playlist</button><label><input type="checkbox" checked> Exit song</label><input aria-label="Vibe for Core" value="calm"><select aria-label="Playlist for Core"><option>Mine (3)</option></select><div role="radiogroup" aria-label="Where Core gets its songs"><label><input type="radio"> Radio</label></div>';
    document.body.append(box); // a box off the page has no label
    const said = [...box.querySelectorAll('button, input, select')].map(stepOf).join('|');
    box.remove();
    assert(said === 'Pressed Lock Song A (it said Locked)|Pressed Remove Core|Pressed Build playlist|Ticked Exit song|Set Vibe for Core to calm|Set Playlist for Core to Mine (3)|Chose Where Core gets its songs: Radio', said);
    const before = localStorage.getItem('pb.log');
    for (const text of ['one', 'two', 'two', 'three']) note(text);
    const lines = recent(10_000).split('\n').slice(-3).map((l) => l.split(': ').pop()).join();
    const short = recent(60).split('\n');
    if (before === null) localStorage.removeItem('pb.log');
    else localStorage.setItem('pb.log', before);
    assert(lines === 'one,two,three', lines);
    assert(short.length < 3 && short.at(-1).endsWith('three'), 'the newest step was dropped, or too many were kept');
  },
};

const attempt = async ([name, run]) => {
  try {
    return { name, pass: true, note: (await run()) ?? '' };
  } catch (err) {
    return { name, pass: false, note: err.message };
  }
};
const results = await Promise.all(Object.entries(tests).map(attempt));
// One at a time: only one page can have the keyboard, and losing it closes things.
for (const test of Object.entries(pageTests)) results.push(await attempt(test));
window.testResults = results;
document.querySelector('#out').textContent = results
  .map((r) => `${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.note ? `  (${r.note})` : ''}`).join('\n');
document.title = results.every((r) => r.pass) ? 'All tests pass' : 'Tests failing';
