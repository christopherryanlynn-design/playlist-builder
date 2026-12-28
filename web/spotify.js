// Spotify sign-in (Authorization Code with PKCE, so no client secret) and playlist calls.
import { fromSpotify } from './names.js';

const CLIENT_ID = '0b59b25f814140e2a85398fc26cdda83';
const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public';
const API = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const KEY = 'pb.token';
// The folder this page is served from, so it also works below a path like /playlist-builder/.
const HOME = new URL('./', import.meta.url).href;
// Must match an address registered in the Spotify dashboard exactly.
const redirectUri = () => (location.hostname === '127.0.0.1' ? `${HOME}callback` : HOME);

export class SpotifyError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

const readToken = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
export const isSignedIn = () => Boolean(readToken());
/** Whether there's a sign-in that works without asking Spotify to renew it. */
export const isFresh = () => (readToken()?.expiresAt ?? 0) > Date.now() + 60_000;
export const signOut = () => localStorage.removeItem(KEY);

export async function signIn() {
  const verifier = randomString();
  const state = randomString();
  sessionStorage.setItem('pb.verifier', verifier);
  sessionStorage.setItem('pb.state', state);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign(`https://accounts.spotify.com/authorize?${new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(digest)),
  })}`);
}

async function requestToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'invalid_grant') {
      signOut();
      throw new SpotifyError('Your Spotify sign-in has expired. Sign in again.', 401);
    }
    throw new SpotifyError(`Spotify sign-in failed (${data.error_description ?? res.status}). Try again.`, res.status);
  }
  const token = {
    access: data.access_token,
    refresh: data.refresh_token ?? params.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  localStorage.setItem(KEY, JSON.stringify(token));
  return token;
}

/** Finishes sign-in when Spotify has just sent the user back here. */
export async function completeSignIn() {
  const query = new URLSearchParams(location.search);
  if (!query.has('state') || !(query.has('code') || query.has('error'))) return;
  const verifier = sessionStorage.getItem('pb.verifier');
  const state = sessionStorage.getItem('pb.state');
  sessionStorage.removeItem('pb.verifier');
  sessionStorage.removeItem('pb.state');
  history.replaceState(null, '', HOME);
  if (query.get('error')) throw new SpotifyError('Spotify sign-in was cancelled.');
  if (!verifier || !state || query.get('state') !== state) {
    throw new SpotifyError('That sign-in link is no longer valid. Sign in again.');
  }
  await requestToken({
    grant_type: 'authorization_code',
    code: query.get('code') ?? '',
    redirect_uri: redirectUri(),
    code_verifier: verifier,
  });
}

let refreshing = null;
export async function accessToken(force = false) {
  const token = readToken();
  if (!token) throw new SpotifyError('Sign in to Spotify first.', 401);
  if (!force && token.expiresAt > Date.now() + 60_000) return token.access;
  // Share one refresh between parallel calls: Spotify may retire the old refresh token.
  refreshing ??= requestToken({ grant_type: 'refresh_token', refresh_token: token.refresh })
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}

async function call(path, { method = 'GET', body } = {}, retried = false) {
  const res = await fetch(path.startsWith('https://') ? path : API + path, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  if (res.ok) return res.json();
  if (res.status === 401 && !retried) {
    await accessToken(true);
    return call(path, { method, body }, true);
  }
  if (res.status === 429) {
    throw new SpotifyError('Spotify is limiting requests right now. Wait a minute and try again.', 429);
  }
  const data = await res.json().catch(() => ({}));
  throw new SpotifyError(`Spotify said: ${data.error?.message ?? `error ${res.status}`}`, res.status);
}

async function allPages(path) {
  const items = [];
  for (let next = path; next;) {
    const page = await call(next);
    items.push(...page.items);
    next = page.next;
  }
  return items;
}

export async function myPlaylists() {
  const lists = await allPages('/me/playlists?limit=50');
  fromSpotify('playlist', ...lists.filter(Boolean).map((p) => p.name));
  return lists.filter(Boolean).map((p) => ({ id: p.id, name: p.name, count: p.items?.total ?? null, bySpotify: p.owner?.id === 'spotify' }));
}

/** Turns Spotify's playlist entries into songs we can time: no podcasts, local files or duplicates. */
export function toTracks(entries) {
  const byUri = new Map();
  for (const entry of entries) {
    const t = entry?.item;
    if (!t || t.type !== 'track' || t.is_local || entry.is_local || t.is_playable === false || !t.duration_ms) continue;
    byUri.set(t.uri, {
      uri: t.uri,
      name: t.name,
      artist: (t.artists ?? []).map((a) => a.name).join(', '),
      artists: (t.artists ?? []).map((a) => a.name), // a name can have a comma in it
      durationMs: t.duration_ms,
      url: t.external_urls?.spotify,
      explicit: t.explicit, // undefined if Spotify doesn't say
    });
  }
  const tracks = [...byUri.values()];
  nameSongs(tracks);
  return tracks;
}
/** Songs that came from Spotify, now or in a class kept from before. */
export function nameSongs(tracks) {
  fromSpotify('song', ...tracks.map((t) => t.name));
  fromSpotify('artist', ...tracks.flatMap((t) => [t.artist, ...(t.artists ?? [])]));
}

/** Everything in a playlist, as Spotify lists it. */
export async function playlistEntries(id) {
  try {
    return await allPages(`/playlists/${encodeURIComponent(id)}/items?limit=100`);
  } catch (err) {
    if (err.status === 403 || err.status === 404) {
      throw new SpotifyError("Spotify won't share the songs in that playlist. Copy them into a playlist you own and use that instead.", err.status);
    }
    throw err;
  }
}

export const playlistTracks = async (id) => toTracks(await playlistEntries(id));

/** The songs that best match what was typed. */
export async function findSongs(text, limit = 5) {
  const { tracks } = await call(`/search?${new URLSearchParams({ q: text, type: 'track', limit })}`);
  return toTracks((tracks?.items ?? []).map((item) => ({ item })));
}

export const createPlaylist = (name, description) =>
  call('/me/playlists', { method: 'POST', body: { name, description, public: false } });

export const addTracks = (id, uris) =>
  call(`/playlists/${encodeURIComponent(id)}/items`, { method: 'POST', body: { uris } });

/** The most songs one call can put in a playlist. */
export const REPLACE_MOST = 100;
/** Puts these songs in a playlist in place of everything there. */
export const replaceTracks = (id, uris) =>
  call(`/playlists/${encodeURIComponent(id)}/items`, { method: 'PUT', body: { uris } });

/**
 * Puts one song in another's place and leaves every other entry alone, since replacing the whole list could lose
 * the transitions set in Spotify. `expected` is the songs the page has on show, to be sure it's still that playlist.
 */
export async function swapTrack(id, oldUri, newUri, expected) {
  const entries = await playlistEntries(id);
  const at = entries.flatMap((e, i) => (e?.item?.uri === oldUri ? [i] : []));
  if (at.length !== 1 || toTracks(entries).map((t) => t.uri).join() !== expected.join()) {
    throw new SpotifyError('This playlist changed in Spotify, so nothing was swapped. Press Reload songs from Spotify and try again.');
  }
  const path = `/playlists/${encodeURIComponent(id)}/items`;
  await call(path, { method: 'POST', body: { uris: [newUri], position: at[0] } });
  try {
    await call(path, { method: 'DELETE', body: { items: [{ uri: oldUri }] } });
  } catch {
    throw new SpotifyError('The new song went in, but Spotify wouldn’t take the old one out. Remove the old one in Spotify (it’s right after the new one), then press Reload songs from Spotify.');
  }
}
