// Made-up songs, so the app can be tried without a Spotify account.
const A = ['Quiet', 'Golden', 'Paper', 'Silver', 'Slow', 'Velvet', 'Open', 'Distant'];
const B = ['Harbor', 'Morning', 'Lanterns', 'Tide'];
const ARTISTS = ['The Sample Band', 'Nora Example', 'Test Pressing', 'Placeholder Trio', 'June Demo'];

function make(id, name, count, shortest, spread) {
  const tracks = Array.from({ length: count }, (_, i) => ({
    uri: `sample:${id}:${i}`,
    name: `${A[i % A.length]} ${B[Math.floor(i / A.length) % B.length]}`,
    artist: ARTISTS[(i * 3 + id.length) % ARTISTS.length],
    durationMs: shortest + ((i * 7919 + 1301) * 37) % spread,
  }));
  return { id, name, count, tracks };
}

export const samplePlaylists = [
  make('warm', 'Sample: Warm-up', 24, 170_000, 110_000),
  make('main', 'Sample: Main work', 32, 165_000, 95_000),
  make('cool', 'Sample: Cool-down', 24, 130_000, 170_000),
  make('breath', 'Sample: Breathwork', 12, 85_000, 40_000),
  make('steady', 'Sample: Steady', 24, 180_000, 70_000),
  make('push', 'Sample: Final push', 20, 175_000, 80_000),
  make('exit', 'Sample: Exit songs', 10, 200_000, 100_000),
];
