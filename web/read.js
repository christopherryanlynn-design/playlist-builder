// Reads each song's time off pictures of a Spotify playlist, since Spotify doesn't give apps the times
// Mix leaves. The text reader (Tesseract, in vendor/) runs in this browser: pictures aren't sent anywhere.

const TIME = /^\D?(\d{1,2})[:.;](\d{2})\D?$/;
const plain = (text) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const pairs = (text) => new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, i) => text.slice(i, i + 2)));

/** How much of `text` can be found in `row`, from 0 to 1. Long names are cut short on screen, so only their start counts. */
function found(text, row) {
  const want = pairs(plain(text).slice(0, 18));
  if (!want.size) return plain(text) && row.text.includes(plain(text)) ? 1 : 0;
  return [...want].filter((p) => row.pairs.has(p)).length / want.size;
}

/** The times in the column that lists the songs' lengths, which leaves out the player's own clock. */
function timeColumn(times) {
  const columns = [];
  for (const t of times) {
    const near = columns.find((c) => Math.abs(c[0].right - t.right) < 2 * t.height);
    if (near) near.push(t);
    else columns.push([t]);
  }
  const longest = Math.max(0, ...columns.map((c) => c.length));
  if (longest < 3) return times;
  // If full and shortened times both have a column, the shortened ones add up to less.
  const mean = (c) => c.reduce((a, t) => a + t.ms, 0) / c.length;
  return columns.filter((c) => c.length > longest * 0.7).sort((a, b) => mean(a) - mean(b))[0];
}

/**
 * words: [{ text, x0, y0, x1, y1 }] read from one picture. Returns Map of song uri -> ms for the songs seen in it.
 * A time belongs to the song named level with it, and songs must come in playlist order. Times a song can't have are dropped.
 * A name that can't be read is worked out from the songs above and below it.
 */
export function matchTimes(words, tracks) {
  const all = words.map((w) => ({ text: w.text, x: w.x0, right: w.x1, y: (w.y0 + w.y1) / 2, height: w.y1 - w.y0 }));
  const times = all.flatMap((w) => {
    const [, m, s] = TIME.exec(w.text) ?? [];
    return m !== undefined && Number(s) < 60 ? [{ ...w, ms: (Number(m) * 60 + Number(s)) * 1000 }] : [];
  });
  const column = timeColumn(times);
  // The reader can miss a colon. Level with the other times, 312 is a time; anywhere else it's a BPM.
  if (column.length > 2) {
    for (const w of all) {
      const [, m, s] = /^(\d{1,2})([0-5]\d)$/.exec(w.text) ?? [];
      if (m && column.some((t) => Math.abs(t.right - w.right) < t.height / 2)) column.push({ ...w, ms: (Number(m) * 60 + Number(s)) * 1000 });
    }
  }
  const rows = column.sort((a, b) => a.y - b.y).map((t, i, list) => {
    const gap = Math.min(...[list[i - 1], list[i + 1]].filter(Boolean).map((o) => Math.abs(o.y - t.y)), t.height * 8);
    const text = all.filter((w) => w.x !== t.x && Math.abs(w.y - t.y) < gap / 2).sort((a, b) => a.y - b.y || a.x - b.x).map((w) => plain(w.text)).join('');
    return { ms: t.ms, y: t.y, text, pairs: pairs(text) };
  });
  const canBe = (row, track) => row.ms <= track.durationMs + 1500 && row.ms >= track.durationMs / 4;
  const score = (row, track) => {
    if (!canBe(row, track)) return 0;
    const name = found(track.name, row);
    return name < 0.6 ? 0 : name + found(track.artist, row) / 2;
  };
  // The best pairing of rows and songs that keeps both in order.
  const best = Array.from({ length: rows.length + 1 }, () => new Float64Array(tracks.length + 1));
  const scores = rows.map((row) => tracks.map((track) => score(row, track)));
  for (let r = rows.length - 1; r >= 0; r--) {
    for (let t = tracks.length - 1; t >= 0; t--) {
      best[r][t] = Math.max(best[r + 1][t], best[r][t + 1], scores[r][t] ? scores[r][t] + best[r + 1][t + 1] : 0);
    }
  }
  const pairsFound = []; // [row, track]
  for (let r = 0, t = 0; r < rows.length && t < tracks.length;) {
    if (scores[r][t] && best[r][t] === scores[r][t] + best[r + 1][t + 1]) pairsFound.push([r++, t++]);
    else if (best[r][t] === best[r + 1][t]) r++;
    else t++;
  }
  const got = new Map(pairsFound.map(([r, t]) => [tracks[t].uri, rows[r].ms]));
  // Between two songs it knows, as many evenly spaced rows as songs can only be those songs.
  pairsFound.slice(1).forEach(([r2, t2], i) => {
    const [r1, t1] = pairsFound[i];
    const step = (rows[r2].y - rows[r1].y) / (t2 - t1);
    if (r2 - r1 !== t2 - t1) return;
    for (let n = 1; n < t2 - t1; n++) {
      const row = rows[r1 + n];
      if (Math.abs(row.y - rows[r1].y - n * step) < step / 4 && canBe(row, tracks[t1 + n])) got.set(tracks[t1 + n].uri, row.ms);
    }
  });
  return got;
}

let reader = null;
function openReader() {
  const at = (file) => new URL(`vendor/tesseract/${file}`, import.meta.url).href;
  reader ??= (async () => {
    const { default: Tesseract } = await import('./vendor/tesseract/tesseract.esm.min.js');
    const worker = await Tesseract.createWorker('eng', 1, {
      workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').slice(0, -1), workerBlobURL: false,
    });
    await worker.setParameters({ tessedit_pageseg_mode: '11' }); // scattered text, not paragraphs
    return worker;
  })();
  reader.catch(() => { reader = null; }); // so the next try can load it again
  return reader;
}

const MAX_PIXELS = 12_000_000;
/** Dark text on white and enlarged, which is what the reader is good at. */
function prepare(source, width, height) {
  const scale = Math.min(3, Math.sqrt(MAX_PIXELS / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const draw = canvas.getContext('2d', { willReadFrequently: true });
  draw.imageSmoothingQuality = 'high';
  draw.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = draw.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  let light = 0;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    light += data[i];
  }
  if (light / (data.length / 4) < 128) for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255 - data[i];
  draw.putImageData(image, 0, 0);
  return canvas;
}

/** Song uri -> ms for the songs in one picture: anything a canvas can draw, with its size. */
export async function readTimes(source, width, height, tracks) {
  const worker = await openReader();
  const { data } = await worker.recognize(prepare(source, width, height), {}, { blocks: true, text: false });
  const words = (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words)
    .map((w) => ({ text: w.text, ...w.bbox }));
  return matchTimes(words, tracks);
}
