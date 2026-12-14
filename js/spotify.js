// Optional Spotify Premium connection. Each user registers their own Spotify app
// (Client ID) because Spotify caps shared developer apps at a handful of users.
// Desktop: the Web Playback SDK plays inside this tab. Phones: remote-controls the Spotify app.
import * as music from './music.js';

const AUTH = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('cp.sp.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('cp.sp.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  del(k) { try { localStorage.removeItem('cp.sp.' + k); } catch { /* storage unavailable */ } },
};

export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
export const clientId = () => store.get('clientId') || '';
export const connected = () => !!store.get('token');

let toast = () => {};
let onChange = () => {};
let player = null;
let deviceId = null;
let mode = null; // 'tab' | 'remote'
let poll = 0;

export function init(opts) { toast = opts.toast; onChange = opts.onChange; }

/* ---------- auth (Authorization Code with PKCE) ---------- */

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function connect(id) {
  id = id.trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) { toast('That doesn’t look like a Client ID (32 letters and numbers)'); return; }
  store.set('clientId', id);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  store.set('pkce', { verifier, state });
  location.href = AUTH + '?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(),
    scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state,
  });
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...params }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error_description || json.error || res.status);
  const old = store.get('token') || {};
  store.set('token', {
    access: json.access_token,
    refresh: json.refresh_token || old.refresh,
    expires: Date.now() + (json.expires_in - 60) * 1000,
  });
}

// Finishes the login when Spotify redirects back with ?code=.
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', redirectUri() + location.hash);
  const pkce = store.get('pkce');
  store.del('pkce');
  if (q.get('error')) { toast('Spotify login was cancelled'); return true; }
  if (!pkce || q.get('state') !== pkce.state) { toast('Spotify login didn’t match; try connecting again'); return true; }
  try {
    await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: pkce.verifier });
    toast('Spotify connected');
  } catch (e) {
    toast('Spotify login failed: ' + e.message);
  }
  return true;
}

async function accessToken() {
  const t = store.get('token');
  if (!t) throw new Error('not connected');
  if (Date.now() < t.expires) return t.access;
  await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh });
  return store.get('token').access;
}

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + await accessToken(), 'Content-Type': 'application/json', ...opts.headers },
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = json?.error?.reason || json?.error?.message || res.status;
    const err = new Error(reason);
    err.status = res.status; err.reason = json?.error?.reason;
    throw err;
  }
  return json;
}

export function disconnect() {
  stopUsing();
  store.del('token');
  onChange();
}

/* ---------- playback ---------- */

const isPhone = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

function report(err) {
  if (err.reason === 'NO_ACTIVE_DEVICE' || err.status === 404) toast('Open Spotify on your phone and start a song first');
  else if (err.reason === 'PREMIUM_REQUIRED' || err.status === 403) toast('Spotify says this needs Premium (or the app setup isn’t finished)');
  else if (err.status === 401) toast('Spotify login expired; reconnect in Music');
  else toast('Spotify: ' + err.message);
}

const call = (path, opts) => api(path, opts).catch(report);

function adapterFor(getDevice) {
  const dev = () => getDevice() ? `?device_id=${getDevice()}` : '';
  return {
    toggle: async () => {
      if (mode === 'tab' && player) { player.activateElement?.(); player.togglePlay(); return; }
      const st = await api('/me/player').catch(() => null);
      call(st?.is_playing ? '/me/player/pause' : '/me/player/play' + dev(), { method: 'PUT' });
    },
    next: () => mode === 'tab' && player ? player.nextTrack() : call('/me/player/next' + dev(), { method: 'POST' }),
    prev: () => mode === 'tab' && player ? player.previousTrack() : call('/me/player/previous' + dev(), { method: 'POST' }),
    seek: sec => mode === 'tab' && player
      ? player.seek(Math.round(sec * 1000))
      : call(`/me/player/seek?position_ms=${Math.round(sec * 1000)}`, { method: 'PUT' }),
    repeat: on => call(`/me/player/repeat?state=${on ? 'track' : 'off'}`, { method: 'PUT' }),
    volume: v => setVolume(v),
  };
}

// In the tab the SDK sets volume directly; remote devices get a debounced API call
// (some, like many phones, don't allow it, and keep their own volume buttons).
let volT, volWarned = false;
function setVolume(v) {
  if (mode === 'tab' && player) { player.setVolume(Math.max(0, Math.min(1, v))).catch(() => {}); return; }
  clearTimeout(volT);
  volT = setTimeout(() => api(`/me/player/volume?volume_percent=${Math.round(v * 100)}`, { method: 'PUT' }).catch(e => {
    if (!volWarned && (e.reason === 'VOLUME_CONTROL_DISALLOW' || e.status === 403)) {
      volWarned = true;
      toast('This Spotify device controls its own volume; use its buttons instead');
    }
  }), 250);
}

function tick(s) {
  music.extTick(s);
}

async function pollRemote() {
  try {
    const st = await api('/me/player');
    const item = st?.item;
    tick(item
      ? { id: 'sp:' + item.id, name: `${item.name} · ${item.artists.map(a => a.name).join(', ')}`, t: st.progress_ms / 1000, d: item.duration_ms / 1000, paused: !st.is_playing }
      : { id: null, name: '', t: 0, d: 0, paused: true });
  } catch (e) {
    if (e.status === 401) { clearInterval(poll); report(e); }
  }
}

function loadSdk() {
  if (window.Spotify) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.onerror = reject;
    document.head.append(s);
    setTimeout(() => reject(new Error('timeout')), 12000);
  });
}

async function startTab() {
  await loadSdk();
  player = new Spotify.Player({
    name: 'Chroma Quill',
    getOAuthToken: cb => accessToken().then(cb).catch(() => toast('Spotify login expired; reconnect in Music')),
    volume: music.getVolume(),
  });
  const ready = new Promise((resolve, reject) => {
    player.addListener('ready', ({ device_id }) => resolve(device_id));
    for (const ev of ['initialization_error', 'authentication_error', 'account_error']) {
      player.addListener(ev, ({ message }) => reject(new Error(message)));
    }
    setTimeout(() => reject(new Error('timeout')), 12000);
  });
  if (!await player.connect()) throw new Error('could not connect');
  deviceId = await ready;
  await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play: false }) });
  player.addListener('player_state_changed', st => {
    const tr = st?.track_window?.current_track;
    tick(tr
      ? { id: 'sp:' + tr.id, name: `${tr.name} · ${tr.artists.map(a => a.name).join(', ')}`, t: st.position / 1000, d: st.duration / 1000, paused: st.paused }
      : { id: null, name: '', t: 0, d: 0, paused: true });
  });
  // The SDK only reports on changes, so poll for a smooth progress bar.
  poll = setInterval(async () => {
    const st = await player.getCurrentState();
    const tr = st?.track_window?.current_track;
    if (tr) tick({ id: 'sp:' + tr.id, name: `${tr.name} · ${tr.artists.map(a => a.name).join(', ')}`, t: st.position / 1000, d: st.duration / 1000, paused: st.paused });
  }, 1000);
}

export async function use() {
  if (!connected()) return;
  stopUsing();
  if (!isPhone()) {
    try {
      mode = 'tab';
      music.useExternal(adapterFor(() => deviceId));
      await startTab();
      toast('Spotify is playing in this tab. Pick a song in any Spotify app, or press play.');
      onChange();
      return;
    } catch (e) {
      player?.disconnect(); player = null; deviceId = null;
      toast('Couldn’t play in this browser, so Chroma Quill will control your Spotify app instead');
    }
  }
  mode = 'remote';
  music.useExternal(adapterFor(() => null));
  poll = setInterval(pollRemote, 1500);
  pollRemote();
  onChange();
}

export function stopUsing() {
  clearInterval(poll); poll = 0;
  player?.disconnect(); player = null; deviceId = null;
  mode = null;
  music.useLocal();
  onChange();
}

export const active = () => !!mode;
export const activeMode = () => mode;
