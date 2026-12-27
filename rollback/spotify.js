// Stands in for Spotify and the song-ideas server, so the check needs no account and nothing leaves this computer.
// Loaded into each version's page before its own scripts. Playlists live in the page around it, so both versions share them.
(() => {
  const { playlists } = top.standIn;
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const page = (items) => reply({ items, next: null, total: items.length });
  const track = (uri, name, artist, ms) => ({ uri, name, type: 'track', artists: [{ name: artist }], duration_ms: ms, explicit: false, external_urls: { spotify: 'https://open.spotify.com/track/x' } });
  const known = (uri) => top.standIn.songs.get(uri);
  const listed = (p) => ({ id: p.id, name: p.name, items: { total: p.uris.length }, owner: { id: 'me' }, external_urls: { spotify: `https://open.spotify.com/playlist/${p.id}` } });

  window.fetch = async (address, { method = 'GET', body } = {}) => {
    const url = new URL(address, location.href);
    const sent = body ? JSON.parse(body) : {};
    if (url.pathname === '/ask/playlist') {
      if (!sent.ideas) return reply({ ok: true, threads: [] });
      return reply({ ok: true, asked: 'made up', ideas: sent.ideas.sections.map((s, i) => Array.from({ length: 24 }, (_, j) => ({ song: `Idea ${i} ${j}`, artist: `Artist ${i} ${j}` }))) });
    }
    const path = url.pathname.replace('/v1', '');
    if (path === '/me/playlists' && method === 'GET') return page([...playlists.values()].map(listed));
    if (path === '/me/playlists') {
      const made = { id: `made${playlists.size}`, name: sent.name, uris: [] };
      playlists.set(made.id, made);
      return reply(listed(made));
    }
    if (path === '/search') {
      const [, i, j] = /^Idea (\d+) (\d+) /.exec(url.searchParams.get('q')) ?? [];
      if (j === undefined) return reply({ tracks: { items: [] } });
      const found = track(`spotify:track:idea${i}x${j}`, `Idea ${i} ${j}`, `Artist ${i} ${j}`, 95_000 + ((Number(j) * 37 + Number(i) * 11) % 24) * 7_000);
      top.standIn.songs.set(found.uri, found);
      return reply({ tracks: { items: [found] } });
    }
    const list = playlists.get(/^\/playlists\/([^/]+)\/items$/.exec(path)?.[1]);
    if (!list) throw new Error(`The stand-in doesn't know ${method} ${url}`);
    if (method === 'GET') return page(list.uris.map((uri) => ({ item: known(uri) })));
    list.uris = method === 'PUT' ? sent.uris : [...list.uris, ...sent.uris];
    return reply({ snapshot_id: 'x' });
  };
})();
