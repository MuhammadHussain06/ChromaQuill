const audio = document.getElementById('audio');
const $ = id => document.getElementById(id);
const el = {
  player: $('player'), pill: $('pill'), play: $('pPlay'), name: $('pName'), seek: $('pSeek'),
  time: $('pTime'), a: $('pA'), b: $('pB'), loop: $('pLoop'), ab: $('abMark'),
};

let songs = [];
let cur = null;
let url = null;
let A = null, B = null;
let seeking = false;
let hooks = { onStart() {}, onTime() {} };

const fmt = t => isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';

export function init(h) { hooks = { ...hooks, ...h }; }

export function setSongs(list) {
  songs = list;
  if (cur && !songs.find(s => s.id === cur.id)) stop();
}

export const current = () => cur;
export const playing = () => !audio.paused;

export function stop() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (url) URL.revokeObjectURL(url);
  url = null; cur = null; clearAB();
  el.name.textContent = '—'; el.play.textContent = '▶';
}

export async function load(id, at = 0, autoplay = true) {
  const song = songs.find(s => s.id === id);
  if (!song) return;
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
  if (!cur) { if (songs[0]) load(songs[0].id); return; }
  audio.paused ? playNow() : audio.pause();
}

function step(d) {
  if (!songs.length) return;
  const i = cur ? songs.findIndex(s => s.id === cur.id) : -1;
  load(songs[(i + d + songs.length) % songs.length].id);
}
export const next = () => step(1);
export const prev = () => step(-1);

function clearAB() {
  A = B = null;
  el.a.classList.remove('on'); el.b.classList.remove('on');
  el.ab.style.width = '0';
}
function drawAB() {
  const d = audio.duration;
  if (!d || A == null) { el.ab.style.width = '0'; return; }
  const end = B ?? d;
  el.ab.style.left = (A / d * 100) + '%';
  el.ab.style.width = ((end - A) / d * 100) + '%';
}

export function show() { el.player.hidden = false; el.pill.hidden = true; }
export function hide() { el.player.hidden = true; el.pill.hidden = !cur; }

el.play.onclick = toggle;
$('pNext').onclick = next;
$('pPrev').onclick = prev;
$('pBack').onclick = () => { audio.currentTime = Math.max(0, audio.currentTime - 10); };
$('pFwd').onclick = () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10); };
$('pMin').onclick = hide;
el.pill.onclick = show;
el.loop.onclick = () => { audio.loop = !audio.loop; el.loop.classList.toggle('on', audio.loop); };
el.a.onclick = () => {
  if (!cur) return;
  if (A != null) { clearAB(); return; }
  A = audio.currentTime; el.a.classList.add('on'); drawAB();
};
el.b.onclick = () => {
  if (!cur || A == null) return;
  if (B != null) { B = null; el.b.classList.remove('on'); drawAB(); return; }
  if (audio.currentTime <= A + .5) return;
  B = audio.currentTime; el.b.classList.add('on'); drawAB();
  audio.currentTime = A;
};

el.seek.addEventListener('input', () => { seeking = true; });
el.seek.addEventListener('change', () => {
  if (audio.duration) audio.currentTime = el.seek.value / 1000 * audio.duration;
  seeking = false;
});

audio.addEventListener('play', () => { el.play.textContent = '❚❚'; el.play.setAttribute('aria-label', 'Pause'); hooks.onStart(cur); viz.start(); });
audio.addEventListener('pause', () => { el.play.textContent = '▶'; el.play.setAttribute('aria-label', 'Play'); viz.stop(); });
audio.addEventListener('timeupdate', () => {
  const t = audio.currentTime, d = audio.duration;
  if (B != null && t >= B) audio.currentTime = A;
  if (!seeking && d) el.seek.value = t / d * 1000;
  el.time.textContent = `${fmt(t)} / ${fmt(d)}`;
  hooks.onTime(cur, t);
});
audio.addEventListener('ended', () => { if (!audio.loop) next(); });

let toast;
export function setToast(fn) { toast = fn; }

export const time = () => audio.currentTime;

// Visualizer: an analyser sits between the audio element and the speakers.
export const viz = (() => {
  const cv = $('viz');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let ac, an, data, wave, raf = 0, type = 'off', color = '#ffffff';

  function wake() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      const src = ac.createMediaElementSource(audio);
      an = ac.createAnalyser();
      an.fftSize = 2048; an.smoothingTimeConstant = .82;
      src.connect(an); an.connect(ac.destination);
      data = new Uint8Array(an.frequencyBinCount);
      wave = new Uint8Array(an.fftSize);
    }
    if (ac.state === 'suspended') ac.resume();
  }
  function size() {
    const r = devicePixelRatio || 1;
    cv.width = innerWidth * r; cv.height = innerHeight * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  function bars(w, h) {
    an.getByteFrequencyData(data);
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
    an.getByteTimeDomainData(wave);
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
    an.getByteFrequencyData(data);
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
  function frame() {
    const w = innerWidth, h = innerHeight;
    ctx.clearRect(0, 0, w, h);
    if (type === 'bars') bars(w, h);
    else if (type === 'wave') waveLine(w, h);
    else if (type === 'rings') rings(w, h);
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (raf || type === 'off' || !an || audio.paused || reduce.matches) return;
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
