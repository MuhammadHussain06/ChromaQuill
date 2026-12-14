import * as db from './db.js';

const root = document.documentElement;
const bg = document.getElementById('bg');
const page = document.getElementById('page');
const editor = document.getElementById('editor');
const urls = {};
let settings = null;

async function imageUrl(id) {
  if (!id) return null;
  if (urls[id]) return urls[id];
  const rec = await db.get('images', id);
  if (!rec) return null;
  urls[id] = URL.createObjectURL(rec.blob);
  return urls[id];
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}

async function paintBackground() {
  const s = settings;
  if (s.bgType === 'image') {
    const narrow = innerWidth < 700;
    const id = (narrow ? s.imgPhone : s.imgDesk) || s.imgDesk || s.imgPhone;
    const url = await imageUrl(id);
    const dim = `linear-gradient(${hexA('#000000', s.dim / 100)},${hexA('#000000', s.dim / 100)})`;
    bg.style.background = url ? `${dim}, url("${url}") center / cover no-repeat` : s.c1;
  } else if (s.bgType === 'gradient') {
    const stops = s.use3 ? `${s.c1}, ${s.c2}, ${s.c3}` : `${s.c1}, ${s.c2}`;
    bg.style.background = `linear-gradient(${s.angle}deg, ${stops})`;
  } else {
    bg.style.background = s.c1;
  }
}

export async function apply(s) {
  settings = s;
  root.dataset.theme = s.theme;
  const vars = {
    '--page': s.pageColor, '--page-a': s.opacity / 100, '--blur': s.blur + 'px',
    '--ink': s.textColor, '--t1': s.t1, '--t2': s.t2, '--tAngle': s.tAngle + 'deg',
    '--font': `"${s.font}"`, '--pt': s.fontPt, '--width': s.width + 'px',
  };
  for (const k in vars) root.style.setProperty(k, vars[k]);
  applyStyles(s.styles);
  page.className = 'page ' + s.pageStyle;
  editor.classList.toggle('grad', s.textMode === 'gradient');
  document.querySelector('meta[name=theme-color]').content = s.theme === 'light' ? '#ffffff' : '#1b1430';
  sparkles.set(s.sparkle);
  await paintBackground();
}

addEventListener('resize', () => settings?.bgType === 'image' && paintBackground());

// Sparkle particles; paused when the tab is hidden or motion is reduced.
const sparkles = (() => {
  const cv = document.getElementById('sparkles');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let on = false, raf = 0, dots = [];

  function size() {
    const r = devicePixelRatio || 1;
    cv.width = innerWidth * r; cv.height = innerHeight * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  function seed() {
    const n = Math.round(innerWidth * innerHeight / 14000);
    dots = Array.from({ length: n }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight,
      r: Math.random() * 1.6 + .4, t: Math.random() * 6.28, s: Math.random() * .02 + .008,
      v: Math.random() * .15 + .03,
    }));
  }
  function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const d of dots) {
      d.t += d.s; d.y -= d.v;
      if (d.y < -4) { d.y = innerHeight + 4; d.x = Math.random() * innerWidth; }
      const a = (Math.sin(d.t) + 1) / 2;
      ctx.globalAlpha = a * .9;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r * (a * .6 + .6), 0, 6.283); ctx.fill();
      if (a > .9 && d.r > 1.3) {
        ctx.globalAlpha = (a - .9) * 6;
        ctx.fillRect(d.x - d.r * 3, d.y - .5, d.r * 6, 1);
        ctx.fillRect(d.x - .5, d.y - d.r * 3, 1, d.r * 6);
      }
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (raf || !on || reduce.matches || document.hidden) return;
    size(); seed(); raf = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(raf); raf = 0;
    ctx.clearRect(0, 0, cv.width, cv.height);
  }
  addEventListener('resize', () => { if (raf) { size(); seed(); } });
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  return { set(v) { on = v; v ? start() : stop(); } };
})();

// Paragraph styles become CSS variables read by the editor's h1–h4 and p rules.
function applyStyles(st) {
  for (const k of ['title', 'h1', 'h2', 'h3']) {
    const v = st[k];
    const set = (name, val) => val == null || val === '' ? root.style.removeProperty(`--${k}-${name}`) : root.style.setProperty(`--${k}-${name}`, val);
    set('pt', v.pt);
    set('font', v.font ? `"${v.font}"` : '');
    set('weight', v.bold ? 700 : 400);
    set('style', v.italic ? 'italic' : 'normal');
    set('align', v.align);
    set('before', v.before);
    set('after', v.after);
    set('color', v.color);
    set('fill', v.color);
  }
  root.style.setProperty('--p-align', st.normal.align);
  root.style.setProperty('--p-after', st.normal.after);
  root.style.setProperty('--p-indent', st.normal.indent ? '2em' : '0');
}

export async function saveImage(file) {
  const id = db.uid();
  await db.put('images', { id, blob: file });
  return id;
}
