const audio = document.getElementById('audio');
const $ = id => document.getElementById(id);
const el = {
  vol: $('pVolume'), mute: $('pVol'),
  player: $('player'), pill: $('pill'), play: $('pPlay'), name: $('pName'), seek: $('pSeek'),
  cur: $('pCur'), dur: $('pDur'), a: $('pA'), b: $('pB'), loop: $('pLoop'), ab: $('abMark'),
};

let songs = [];
let cur = null;
let url = null;
let A = null, B = null;
let seeking = false;
let hooks = { onStart() {}, onTime() {} };
let toast;

// An external source (Spotify) replaces the local audio element while active.
// Adapter: { toggle(), next(), prev(), seek(sec), repeat(on) }
let ext = null;
let extState = { id: null, name: '', t: 0, d: 0, paused: true };

// Colours the played part of a slider's track.
function fillRange(input, pct) {
  const p = pct ?? (input.value - input.min) / (input.max - input.min) * 100;
  input.style.setProperty('--p', p + '%');
}

/* volume (0–1), shared by local files and Spotify */
const saved = (() => { try { return JSON.parse(localStorage.getItem('cp.volume')); } catch { return null; } })();
let volume = saved?.v ?? .8;
let muted = saved?.m ?? false;
let gain = null;
const level = () => muted ? 0 : volume;

function applyVolume() {
  // Once the visualizer's audio graph exists, volume is a gain after the analyser,
  // so the visualizer still sees the full signal at low volume.
  if (gain) { gain.gain.value = level(); audio.volume = 1; } else audio.volume = level();
  ext?.volume?.(level());
  el.vol.value = Math.round(volume * 100);
  fillRange(el.vol, muted ? 0 : null);
  el.mute.classList.toggle('muted', muted || volume === 0);
  el.mute.classList.toggle('low', !muted && volume > 0 && volume < .5);
  el.mute.title = muted ? 'Unmute' : 'Mute';
  el.mute.setAttribute('aria-label', el.mute.title);
  try { localStorage.setItem('cp.volume', JSON.stringify({ v: volume, m: muted })); } catch { /* storage unavailable */ }
}
el.vol.addEventListener('input', () => { volume = el.vol.value / 100; muted = false; applyVolume(); });
el.mute.onclick = () => { muted = !muted; if (!muted && volume === 0) volume = .5; applyVolume(); };
addEventListener('keydown', e => {
  const t = e.target;
  if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'm' || e.key === 'M') { muted = !muted; applyVolume(); }
});

const fmt = t => isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';
const pos = () => ext ? extState.t : audio.currentTime;
const dur = () => ext ? extState.d : audio.duration;
function seekTo(t) {
  if (ext) { extState.t = t; ext.seek(t); } else audio.currentTime = t;
}

export function init(h) { hooks = { ...hooks, ...h }; }
export function setToast(fn) { toast = fn; }

export function setSongs(list) {
  songs = list;
  if (cur && !songs.find(s => s.id === cur.id)) stop();
}

export const current = () => ext ? (extState.id ? { id: extState.id, name: extState.name } : null) : cur;
export const external = () => !!ext;
export const time = pos;
export const getVolume = level;

function render() {
  const t = pos(), d = dur(), paused = ext ? extState.paused : audio.paused;
  if (!seeking && d) el.seek.value = t / d * 1000;
  fillRange(el.seek);
  el.cur.textContent = fmt(t);
  el.dur.textContent = fmt(d);
  el.play.classList.toggle('playing', !paused);
  el.play.setAttribute('aria-label', paused ? 'Play' : 'Pause');
}

export function stop() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (url) URL.revokeObjectURL(url);
  url = null; cur = null; clearAB();
  if (!ext) { el.name.textContent = '—'; el.play.classList.remove('playing'); el.cur.textContent = el.dur.textContent = '0:00'; el.seek.value = 0; fillRange(el.seek); }
}

export async function load(id, at = 0, autoplay = true) {
  const song = songs.find(s => s.id === id);
  if (!song) return;
  if (ext) { toast?.('Switch back to local files in Music to play your songs'); return; }
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(song.blob);
  cur = song; clearAB();
  audio.src = url;
  el.name.textContent = song.name;
  show();
  const ok = await new Promise(r => {
    audio.addEventListener('loadedmetadata', () => r(true), { once: true });
    audio.addEventListener('error', () => r(false), { once: true });
  });
  if (!ok) { toast?.(`Can't play "${song.name}" in this browser`); return; }
  audio.currentTime = Math.min(at, audio.duration || 0);
  if (autoplay) await playNow();
}

async function playNow() {
  viz.wake();
  try { await audio.play(); } catch { toast?.('Tap play to start the music'); }
}

export function toggle() {
  if (ext) { ext.toggle(); return; }
  if (!cur) { if (songs[0]) load(songs[0].id); return; }
  audio.paused ? playNow() : audio.pause();
}

function step(d) {
  if (ext) { d > 0 ? ext.next() : ext.prev(); return; }
  if (!songs.length) return;
  const i = cur ? songs.findIndex(s => s.id === cur.id) : -1;
  load(songs[(i + d + songs.length) % songs.length].id);
}
export const next = () => step(1);
export const prev = () => step(-1);

/* external source */

export function useExternal(adapter) {
  if (!audio.paused) audio.pause();
  ext = adapter;
  ext.volume?.(level());
  extState = { id: null, name: '', t: 0, d: 0, paused: true };
  clearAB(); viz.stop();
  el.loop.classList.remove('on');
  el.name.textContent = 'Spotify: waiting for a song…';
  render(); show();
}

export function useLocal() {
  if (!ext) return;
  ext = null;
  clearAB();
  el.name.textContent = cur?.name || '—';
  render();
  if (!cur) hide();
}

// Called by the adapter with fresh playback state about once a second.
export function extTick(s) {
  if (!ext) return;
  const prev = extState;
  extState = s;
  if (s.id !== prev.id) clearAB();
  if (s.id && !s.paused && (s.id !== prev.id || prev.paused)) hooks.onStart({ id: s.id, name: s.name });
  if (B != null && s.t >= B) seekTo(A);
  if (s.paused !== prev.paused) s.paused ? viz.stop() : viz.start();
  el.name.textContent = s.id ? s.name : 'Spotify: nothing playing';
  render(); drawAB();
}

/* A–B loop */

function clearAB() {
  A = B = null;
  el.a.classList.remove('on'); el.b.classList.remove('on');
  el.ab.style.width = '0';
}
function drawAB() {
  const d = dur();
  if (!d || A == null) { el.ab.style.width = '0'; return; }
  const end = B ?? d;
  el.ab.style.left = (A / d * 100) + '%';
  el.ab.style.width = ((end - A) / d * 100) + '%';
}
const hasTrack = () => ext ? !!extState.id : !!cur;

export function show() { el.player.hidden = false; el.pill.hidden = true; }
export function hide() { el.player.hidden = true; el.pill.hidden = !hasTrack() && !ext; }

el.play.onclick = toggle;
$('pNext').onclick = next;
$('pPrev').onclick = prev;
$('pBack').onclick = () => seekTo(Math.max(0, pos() - 10));
$('pFwd').onclick = () => seekTo(Math.min(dur() || 0, pos() + 10));
$('pMin').onclick = hide;
el.pill.onclick = show;
el.loop.onclick = () => {
  const on = !el.loop.classList.contains('on');
  el.loop.classList.toggle('on', on);
  ext ? ext.repeat(on) : (audio.loop = on);
};
el.a.onclick = () => {
  if (!hasTrack()) return;
  if (A != null) { clearAB(); return; }
  A = pos(); el.a.classList.add('on'); drawAB();
};
el.b.onclick = () => {
  if (!hasTrack() || A == null) return;
  if (B != null) { B = null; el.b.classList.remove('on'); drawAB(); return; }
  if (pos() <= A + .5) return;
  B = pos(); el.b.classList.add('on'); drawAB();
  seekTo(A);
};

el.seek.addEventListener('input', () => { seeking = true; fillRange(el.seek); });
el.seek.addEventListener('change', () => {
  if (dur()) seekTo(el.seek.value / 1000 * dur());
  seeking = false;
});

audio.addEventListener('play', () => { render(); hooks.onStart(cur); viz.start(); });
audio.addEventListener('pause', () => { render(); viz.stop(); });
audio.addEventListener('timeupdate', () => {
  if (ext) return;
  if (B != null && audio.currentTime >= B) audio.currentTime = A;
  render();
  hooks.onTime(cur, audio.currentTime);
});
audio.addEventListener('ended', () => { if (!audio.loop) next(); });

// Visualizer: an analyser sits between the audio element and the speakers.
export const viz = (() => {
  const cv = $('viz');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let ac, an, raf = 0, type = 'off', color = '#ffffff';
  const data = new Uint8Array(1024), wave = new Uint8Array(2048);

  // Spotify's audio is protected and can't be analysed, so it gets an ambient stand-in:
  // a slow, gently pulsing spectrum that doesn't follow the actual song.
  function ambient() {
    const t = performance.now() / 1000;
    const beat = .55 + .45 * Math.pow(Math.max(0, Math.sin(t * Math.PI * 1.8)), 6);
    for (let i = 0; i < data.length; i++) {
      const fall = Math.max(0, 1 - i / (data.length * .55));
      const drift = (Math.sin(t * .9 + i * .045) + Math.sin(t * 1.7 - i * .021) + 2) / 4;
      data[i] = 255 * fall * (.25 + .75 * drift) * (i < 40 ? beat : .7 + .3 * beat);
    }
    for (let i = 0; i < wave.length; i++) {
      const x = i / wave.length;
      wave[i] = 128 + 60 * beat * (Math.sin(x * 18 + t * 2.4) * .6 + Math.sin(x * 41 - t * 3.1) * .25) * Math.sin(x * Math.PI);
    }
  }
  function freq() { ext ? ambient() : an.getByteFrequencyData(data); }
  function timeDomain() { ext ? ambient() : an.getByteTimeDomainData(wave); }

  function wake() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      const src = ac.createMediaElementSource(audio);
      an = ac.createAnalyser();
      an.fftSize = 2048; an.smoothingTimeConstant = .82;
      gain = ac.createGain();
      src.connect(an); an.connect(gain); gain.connect(ac.destination);
      applyVolume();
    }
    if (ac.state === 'suspended') ac.resume();
  }
  function size() {
    const r = devicePixelRatio || 1;
    cv.width = innerWidth * r; cv.height = innerHeight * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  function bars(w, h) {
    freq();
    const n = 64, gap = 3, bw = (w - gap * (n - 1)) / n;
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      // log-spaced bins so bass doesn't hog the whole row
      const bi = Math.floor(Math.pow(i / n, 2) * (data.length * .6)) + 1;
      const v = data[bi] / 255;
      const bh = v * h * .35;
      ctx.globalAlpha = .25 + v * .5;
      ctx.fillRect(i * (bw + gap), h - bh, bw, bh);
    }
  }
  function waveLine(w, h) {
    timeDomain();
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.globalAlpha = .7;
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.beginPath();
    const step = w / wave.length;
    for (let i = 0; i < wave.length; i++) {
      const y = h * .78 + (wave[i] - 128) / 128 * h * .12;
      i ? ctx.lineTo(i * step, y) : ctx.moveTo(0, y);
    }
    ctx.stroke(); ctx.shadowBlur = 0;
  }
  function rings(w, h) {
    freq();
    let bass = 0, mid = 0;
    for (let i = 1; i < 12; i++) bass += data[i];
    for (let i = 20; i < 120; i++) mid += data[i];
    bass /= 11 * 255; mid /= 100 * 255;
    const cx = w / 2, cy = h / 2, base = Math.min(w, h) * .32;
    ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 20;
    for (let k = 0; k < 3; k++) {
      ctx.globalAlpha = (.5 - k * .14) * (.4 + bass);
      ctx.lineWidth = 2 + bass * 6 - k;
      ctx.beginPath();
      ctx.arc(cx, cy, base * (1 + k * .18) * (.9 + bass * .35 + mid * .1), 0, 6.283);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }
  // Draws in the writing area between the docked panels, so the panels don't hide it.
  const stage = $('stage');
  function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const r = stage.getBoundingClientRect();
    ctx.save();
    ctx.beginPath(); ctx.rect(r.left, r.top, r.width, r.height); ctx.clip();
    ctx.translate(r.left, r.top);
    if (type === 'bars') bars(r.width, r.height);
    else if (type === 'wave') waveLine(r.width, r.height);
    else if (type === 'rings') rings(r.width, r.height);
    ctx.restore();
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() {
    const playing = ext ? !extState.paused : an && !audio.paused;
    if (raf || type === 'off' || !playing || reduce.matches) return;
    size(); raf = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(raf); raf = 0;
    ctx.clearRect(0, 0, cv.width, cv.height);
  }
  addEventListener('resize', () => raf && size());
  return {
    wake, start, stop,
    set(t, c) { type = t; color = c; stop(); start(); },
  };
})();

applyVolume();
