import * as db from './db.js';
import * as look from './look.js';
import * as music from './music.js';
import * as spotify from './spotify.js';
import * as pager from './pager.js';
import * as ed from './editor.js';
import * as home from './home.js';
import { htmlToMd, mdToHtml, splitFrontMatter } from './md.js';
import { synonyms, proofread, closePop } from './tools.js';
import { DEFAULTS, PAGE_STYLES, BG_GRADIENTS, BG_SOLIDS, TEXT_SOLIDS, TEXT_GRADIENTS, FONTS, FONT_SIZES, STYLE_KEYS } from './presets.js';

const $ = id => document.getElementById(id);
const editor = $('editor');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let project = null;
let scene = null;
let scenes = [];
let songs = [];

/* ---------- small helpers ---------- */

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
music.setToast(toast);

function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

const mem = {
  get(k) { try { return localStorage.getItem('cp.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('cp.' + k, v); } catch { /* storage unavailable */ } },
};

function ask(question, value = '') {
  // A tiny in-page prompt, since native prompt() is blocked in some embeds.
  return new Promise(resolve => {
    const pop = $('pop');
    pop.innerHTML = `<h4>${esc(question)}</h4><form class="ask"><input value="${esc(value)}" aria-label="${esc(question)}"><button>OK</button></form>`;
    pop.hidden = false;
    pop.style.left = Math.max(8, innerWidth / 2 - 170) + 'px';
    pop.style.top = '90px';
    const input = pop.querySelector('input');
    input.focus(); input.select();
    pop.querySelector('form').onsubmit = e => { e.preventDefault(); closePop(); resolve(input.value.trim()); };
    input.onkeydown = e => { if (e.key === 'Escape') { closePop(); resolve(null); } };
  });
}

function confirmPop(question) {
  return new Promise(resolve => {
    const pop = $('pop');
    pop.innerHTML = `<h4>${esc(question)}</h4><div class="fix"><button data-v="1">Delete</button><button data-v="0">Cancel</button></div>`;
    pop.hidden = false;
    pop.style.left = Math.max(8, innerWidth / 2 - 150) + 'px';
    pop.style.top = '90px';
    pop.querySelectorAll('button').forEach(b => b.onclick = () => { closePop(); resolve(b.dataset.v === '1'); });
  });
}

/* ---------- copying pages ---------- */

let gathered = null; // pages collected with "Add page", kept until a fresh copy

function clip(html) {
  const box = document.createElement('div');
  box.innerHTML = ed.sanitize(html);
  return { html: box.innerHTML, text: ed.plain(box) };
}

async function writeClipboard({ html, text }) {
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    })]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

function pageClip(i) {
  const r = pager.pageRange(i);
  if (!r) return null;
  const box = document.createElement('div');
  box.append(r.cloneContents());
  const c = clip(box.innerHTML);
  return c.text.trim() ? c : null;
}

async function copyAction(kind) {
  closePop();
  $('copyBtn').classList.remove('on');
  const i = pager.current(), n = i + 1;
  try {
    if (kind === 'scene') {
      await writeClipboard(clip(ed.getHTML()));
      gathered = null;
      return toast('Whole scene copied');
    }
    const c = pageClip(i);
    if (!c) return toast(`Page ${n} is empty`);
    if (kind === 'add' && gathered) {
      gathered = { html: gathered.html + c.html, text: gathered.text + '\n\n' + c.text, pages: [...gathered.pages, n] };
    } else {
      gathered = { ...c, pages: [n] };
    }
    await writeClipboard(gathered);
    const k = gathered.pages.length;
    toast(k === 1 ? `Page ${n} copied` : `Page ${n} added · ${k} pages copied`);
  } catch {
    toast("Couldn't reach the clipboard");
  }
}

$('copyBtn').onclick = e => {
  const pop = $('pop'), btn = e.currentTarget;
  if (!pop.hidden && btn.classList.contains('on')) { closePop(); btn.classList.remove('on'); return; }
  const n = pager.current() + 1, k = gathered ? gathered.pages.length : 0;
  pop.innerHTML = `<div class="menu">
    <button data-k="page">Copy page ${n}</button>
    <button data-k="add">Add page ${n} to copied<small>${k ? `${k} page${k === 1 ? '' : 's'} so far (${gathered.pages.join(', ')})` : 'Collect pages one at a time'}</small></button>
    <button data-k="scene">Copy whole scene</button>
  </div>`;
  pop.hidden = false;
  btn.classList.add('on');
  const b = btn.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(b.left - 8, innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = (b.top - pop.offsetHeight - 8) + 'px';
  pop.querySelectorAll('button').forEach(x => x.onclick = () => copyAction(x.dataset.k));
};

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const safeName = s => (s || 'untitled').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'untitled';
const words = t => (t.match(/[\p{L}\p{N}'’-]+/gu) || []).length;

/* ---------- panels ---------- */

// Left: Scenes (overlay) or Text. Right: Look or Music. On wide screens Text, Look and Music dock beside the page.
const groups = { side: 'l', text: 'l', look: 'r', music: 'r' };
const wide = () => innerWidth >= 1100;
function syncPanels() {
  const open = id => $(id).classList.contains('open');
  const dockL = wide() && open('text') && !open('side');
  const dockR = wide() && (open('look') || open('music'));
  document.body.classList.toggle('dock-l', dockL);
  document.body.classList.toggle('dock-r', dockR);
  $('scrim').hidden = !(open('side') || (!wide() && Object.keys(groups).some(open)));
  mem.set('dock', [open('text') ? 'text' : '', open('look') ? 'look' : open('music') ? 'music' : ''].join(','));
  setTimeout(() => pager.layout(), 280);
}
function openDrawer(id, force) {
  const on = force ?? !$(id).classList.contains('open');
  for (const d in groups) if (groups[d] === groups[id] && d !== id) $(d).classList.remove('open');
  if (!wide()) for (const d in groups) if (d !== id) $(d).classList.remove('open');
  $(id).classList.toggle('open', on);
  syncPanels();
}
function closeDrawers(all = !wide()) {
  for (const d in groups) if (all || d === 'side') $(d).classList.remove('open');
  syncPanels();
}
$('menuBtn').onclick = () => openDrawer('side');
$('textBtn').onclick = () => openDrawer('text');
$('lookBtn').onclick = () => openDrawer('look');
$('musicBtn').onclick = () => openDrawer('music');
$('scrim').onclick = () => closeDrawers();
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => openDrawer(b.dataset.close, false));
addEventListener('keydown', e => {
  if (e.key === 'Escape') { closePop(); closeDrawers(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveScene.flush(); toast('Saved'); }
});
addEventListener('pointerdown', e => {
  const pop = $('pop');
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#synBtn,#proofBtn,#copyBtn')) { closePop(); $('copyBtn').classList.remove('on'); }
});
function restorePanels() {
  if (!wide()) return;
  const [l, r] = (mem.get('dock') ?? 'text,look').split(',');
  if (l) $(l).classList.add('open');
  if (r) $(r).classList.add('open');
  syncPanels();
}

/* ---------- projects ---------- */

async function newProject(name) {
  const p = {
    id: db.uid(), name, created: Date.now(),
    settings: { ...DEFAULTS }, history: {}, lastSong: null,
  };
  await db.put('projects', p);
  const s = { id: db.uid(), projectId: p.id, title: 'Scene 1', html: '<p><br></p>', text: '', words: 0, updated: Date.now(), order: 0, songs: [] };
  await db.put('scenes', s);
  return p;
}

const saveProject = debounce(() => project && db.put('projects', project), 400);

async function renderProjects() {
  const list = (await db.all('projects')).sort((a, b) => a.created - b.created);
  $('projList').innerHTML = list.map(p => `
    <li class="${p.id === project?.id ? 'on' : ''}" data-id="${p.id}">
      <span>${esc(p.name)}</span>
      <button data-act="rename" aria-label="Rename ${esc(p.name)}">Rename</button>
      <button data-act="delete" aria-label="Delete ${esc(p.name)}">✕</button>
    </li>`).join('');
}

async function renameProject(id) {
  const p = await db.get('projects', id);
  const name = await ask('Rename project', p.name);
  if (!name) return;
  p.name = name;
  await db.put('projects', p);
  if (project?.id === id) { project.name = name; $('projName').textContent = name; }
  renderProjects();
  if (home.visible()) showHome();
}

async function deleteProject(id) {
  const all = await db.all('projects');
  if (all.length < 2) { toast('Keep at least one project'); return; }
  const p = all.find(x => x.id === id);
  if (!await confirmPop(`Delete “${p.name}” and all its scenes and songs?`)) return;
  for (const s of await db.byProject('scenes', id)) await db.del('scenes', s.id);
  for (const s of await db.byProject('songs', id)) await db.del('songs', s.id);
  for (const img of [p.settings.imgDesk, p.settings.imgPhone]) if (img) await db.del('images', img);
  await db.del('projects', id);
  if (project?.id === id) { project = null; scene = null; if (!home.visible()) await openProject(all.find(x => x.id !== id).id); }
  renderProjects();
  if (home.visible()) showHome();
}

async function createProject() {
  const name = await ask('Name your project', 'New project');
  if (!name) return;
  const p = await newProject(name);
  await openProject(p.id);
}

$('projList').onclick = async e => {
  const li = e.target.closest('li');
  if (!li) return;
  const act = e.target.dataset.act;
  if (act === 'rename') renameProject(li.dataset.id);
  else if (act === 'delete') deleteProject(li.dataset.id);
  else { await openProject(li.dataset.id); closeDrawers(); }
};

$('newProj').onclick = createProject;

async function openProject(id) {
  saveScene.flush();
  home.hide();
  project = await db.get('projects', id);
  const st = project.settings || {};
  project.settings = { ...DEFAULTS, ...st, styles: mergeStyles(st.styles) };
  project.history ||= {};
  mem.set('project', id);
  $('projName').textContent = project.name;
  await look.apply(project.settings);
  syncLookPanel();
  music.viz.set(project.settings.viz, project.settings.vizColor);

  scenes = (await db.byProject('scenes', id)).sort((a, b) => a.order - b.order || a.updated - b.updated);
  const want = mem.get('scene.' + id);
  await openScene((scenes.find(s => s.id === want) || scenes[0]).id);

  songs = (await db.byProject('songs', id)).sort((a, b) => a.added - b.added);
  music.setSongs(songs);
  renderSongs(); renderHistory(); renderProjects();
  resumeLastSong();
}

function mergeStyles(saved = {}) {
  const out = {};
  for (const k of STYLE_KEYS) out[k] = { ...DEFAULTS.styles[k], ...(saved[k] || {}) };
  return out;
}

/* ---------- home ---------- */

async function showHome() {
  saveScene.flush();
  $('side').classList.remove('open');
  $('scrim').hidden = true;
  await home.render({ current: project?.id, onOpen: openProject, onNew: createProject, onRename: renameProject, onDelete: deleteProject });
  home.show();
}
$('homeBtn').onclick = showHome;
$('projName').onclick = showHome;
document.addEventListener('goalchange', showHome);

/* ---------- scenes ---------- */

function renderScenes() {
  $('sceneList').innerHTML = scenes.map(s => `
    <li class="${s.id === scene?.id ? 'on' : ''}" data-id="${s.id}">
      <span>${esc(s.title || 'Untitled scene')}</span>
      <button data-act="up" aria-label="Move up">↑</button>
      <button data-act="delete" aria-label="Delete ${esc(s.title)}">✕</button>
    </li>`).join('');
}

$('sceneList').onclick = async e => {
  const li = e.target.closest('li');
  if (!li) return;
  const i = scenes.findIndex(s => s.id === li.dataset.id);
  const act = e.target.dataset.act;
  if (act === 'up') {
    if (i < 1) return;
    [scenes[i - 1], scenes[i]] = [scenes[i], scenes[i - 1]];
    scenes.forEach((s, n) => { s.order = n; db.put('scenes', s); });
    renderScenes();
  } else if (act === 'delete') {
    if (scenes.length < 2) { toast('A project needs at least one scene'); return; }
    if (!await confirmPop(`Delete “${scenes[i].title || 'Untitled scene'}”?`)) return;
    const [gone] = scenes.splice(i, 1);
    await db.del('scenes', gone.id);
    if (gone.id === scene.id) { scene = null; await openScene(scenes[Math.max(0, i - 1)].id); }
    renderScenes();
  } else {
    await openScene(scenes[i].id);
    if (innerWidth < 900) closeDrawers();
  }
};

$('newScene').onclick = async () => {
  saveScene.flush();
  const s = { id: db.uid(), projectId: project.id, title: `Scene ${scenes.length + 1}`, html: '<p><br></p>', text: '', words: 0, updated: Date.now(), order: scenes.length, songs: [] };
  await db.put('scenes', s);
  scenes.push(s);
  await openScene(s.id);
  $('sceneTitle').focus(); $('sceneTitle').select();
};

async function openScene(id) {
  if (scene) saveScene.flush();
  scene = scenes.find(s => s.id === id);
  mem.set('scene.' + project.id, id);
  // Scenes from before rich text only have plain text.
  scene.html ??= ed.textToHtml(scene.text);
  ed.setHTML(scene.html);
  scene.words ??= words(scene.text || '');
  $('sceneTitle').value = scene.title;
  pager.reset(); updateCount(); renderScenes(); syncFormat();
}

const saveScene = debounce(() => {
  if (!scene) return;
  scene.html = ed.getHTML();
  scene.text = ed.plain();
  scene.title = $('sceneTitle').value.trim() || 'Untitled scene';
  scene.updated = Date.now();
  // New words count towards today's writing habit.
  const n = words(scene.text);
  home.record(n - (scene.words ?? n));
  scene.words = n;
  db.put('scenes', scene).then(() => { $('saved').textContent = 'Saved'; });
}, 600);

const grow = () => pager.layout();
function updateCount() {
  const n = words(ed.plain());
  $('count').textContent = `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;
  editor.classList.toggle('empty', ed.isEmpty());
}

// Word count and toolbar state are batched so each keystroke only does what's needed to paint.
const countSoon = debounce(updateCount, 200);
let formatQueued = false;
function formatSoon() {
  if (formatQueued) return;
  formatQueued = true;
  requestAnimationFrame(() => { formatQueued = false; syncFormat(); });
}

editor.addEventListener('input', () => {
  $('saved').textContent = 'Saving…';
  editor.classList.toggle('empty', ed.isEmpty());
  pager.changed(); countSoon(); saveScene(); formatSoon();
});
$('sceneTitle').addEventListener('input', () => { saveScene(); });
$('sceneTitle').addEventListener('change', () => { saveScene.flush(); renderScenes(); });
function flushAll() { saveScene.flush(); saveProject.flush(); }
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => document.hidden && flushAll());

/* ---------- export / import ---------- */

$('exportScene').onclick = () => {
  saveScene.flush();
  download(safeName(scene.title) + '.md', new Blob([sceneMd(scene)], { type: 'text/markdown' }));
};

const sceneMd = s => `---\ntitle: ${s.title.replace(/\n/g, ' ')}\n---\n\n${htmlToMd(s.html ?? ed.textToHtml(s.text))}`;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.append(s);
  });
}

$('exportProj').onclick = async () => {
  saveScene.flush();
  try {
    if (!window.JSZip) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
  } catch { toast('Couldn’t load the zip library. Are you online?'); return; }
  const zip = new JSZip();
  const dir = zip.folder(safeName(project.name));
  scenes.forEach((s, i) => dir.file(`${String(i + 1).padStart(2, '0')} ${safeName(s.title)}.md`, sceneMd(s)));
  const { imgDesk, imgPhone, ...settings } = project.settings;
  const songName = id => songs.find(x => x.id === id)?.name || project.history[id]?.name || null;
  dir.file('project.json', JSON.stringify({
    name: project.name, settings,
    lastSong: project.lastSong && { song: songName(project.lastSong.id), at: Math.round(project.lastSong.at || 0) },
    soundtrack: Object.entries(project.history).map(([id, h]) => ({ song: songName(id) || h.name, plays: h.plays, last: new Date(h.last).toISOString() })),
    scenes: scenes.map(s => ({ title: s.title, songs: (s.songs || []).map(songName).filter(Boolean) })),
  }, null, 2));
  download(safeName(project.name) + '.zip', await zip.generateAsync({ type: 'blob' }));
};

$('importMd').onchange = async e => {
  saveScene.flush();
  for (const f of e.target.files) {
    const { title: fm, body } = splitFrontMatter(await f.text());
    const title = fm || f.name.replace(/\.(md|markdown|txt)$/i, '');
    const html = /\.txt$/i.test(f.name) ? ed.textToHtml(body) : mdToHtml(body);
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const text = ed.plain(tmp);
    const s = { id: db.uid(), projectId: project.id, title, html, text, words: words(text), updated: Date.now(), order: scenes.length, songs: [] };
    await db.put('scenes', s);
    scenes.push(s);
  }
  e.target.value = '';
  renderScenes();
  toast('Imported');
};

/* ---------- look panel ---------- */

const S = () => project.settings;
function setLook(patch) {
  Object.assign(project.settings, patch);
  look.apply(project.settings).then(grow);
  syncLookPanel();
  saveProject();
}

$('fontPt').innerHTML = FONT_SIZES.map(n => `<option value="${n}">${n} pt</option>`).join('');
$('font').innerHTML = FONTS.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('');

const swatchBg = ([, a, b, c, ang]) => `linear-gradient(${ang}deg, ${a}, ${b}${c ? ', ' + c : ''})`;
$('bgSwatches').innerHTML =
  BG_GRADIENTS.map((g, i) => `<button data-g="${i}" title="${esc(g[0])}" aria-label="${esc(g[0])} background" style="background:${swatchBg(g)}"></button>`).join('') +
  BG_SOLIDS.map(c => `<button data-c="${c}" aria-label="Solid ${c} background" style="background:${c}"></button>`).join('');
$('bgSwatches').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.g) {
    const [, c1, c2, c3, angle] = BG_GRADIENTS[b.dataset.g];
    setLook({ bgType: 'gradient', c1, c2, c3: c3 || S().c3, use3: !!c3, angle });
  } else setLook({ bgType: 'solid', c1: b.dataset.c });
};

$('textSwatches').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.g) { const [, t1, t2] = TEXT_GRADIENTS[b.dataset.g]; setLook({ textMode: 'gradient', t1, t2 }); }
  else setLook({ textMode: 'solid', textColor: b.dataset.c });
};
function renderTextSwatches() {
  $('textSwatches').innerHTML = S().textMode === 'gradient'
    ? TEXT_GRADIENTS.map((g, i) => `<button class="t" data-g="${i}" title="${esc(g[0])}" aria-label="${esc(g[0])} text"><span style="background:linear-gradient(90deg,${g[1]},${g[2]});-webkit-background-clip:text;background-clip:text;color:transparent">Aa</span></button>`).join('')
    : TEXT_SOLIDS.map(c => `<button class="t" data-c="${c}" aria-label="Text ${c}" style="color:${c}">Aa</button>`).join('');
}

// Segmented controls: id → settings key.
const segs = { theme: 'theme', bgType: 'bgType', pageStyle: 'pageStyle', textMode: 'textMode' };
for (const [id, key] of Object.entries(segs)) {
  $(id).onclick = e => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    const patch = { [key]: v };
    if (key === 'pageStyle') {
      const st = PAGE_STYLES[v];
      patch.pageColor = st.pageColor;
      if (st.opacity) patch.opacity = Math.max(S().opacity, st.opacity);
    }
    setLook(patch);
  };
}

// Plain inputs: id → [settings key, parse].
const inputs = {
  c1: ['c1', String], c2: ['c2', String], c3: ['c3', String], angle: ['angle', Number], use3: ['use3', Boolean],
  dim: ['dim', Number], sparkle: ['sparkle', Boolean],
  pageColor: ['pageColor', String], opacity: ['opacity', Number], blur: ['blur', Number],
  textColor: ['textColor', String], t1: ['t1', String], t2: ['t2', String], tAngle: ['tAngle', Number],
  font: ['font', String], fontPt: ['fontPt', Number], width: ['width', Number],
};
const units = { angle: '°', tAngle: '°', dim: '%', opacity: '%', blur: 'px', width: 'px' };
for (const [id, [key, parse]] of Object.entries(inputs)) {
  $(id).addEventListener('input', e => {
    const el = e.target;
    setLook({ [key]: el.type === 'checkbox' ? el.checked : parse(el.value) });
  });
}

function syncLookPanel() {
  const s = S();
  for (const [id, key] of Object.entries(segs)) {
    $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === s[key]));
  }
  for (const [id, [key]] of Object.entries(inputs)) {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = !!s[key];
    else if (document.activeElement !== el) el.value = s[key];
    const out = el.closest('.slider')?.querySelector('output');
    if (out) out.textContent = s[key] + (units[id] || '');
  }
  document.querySelectorAll('#look [data-show]').forEach(el => {
    const show = el.dataset.show.split(' ').includes(s.bgType) && (el.id !== 'c3' || s.use3);
    el.hidden = !show;
  });
  $('c3').parentElement.hidden = s.bgType !== 'gradient' || !s.use3;
  document.querySelectorAll('#text [data-tshow]').forEach(el => { el.hidden = el.dataset.tshow !== s.textMode; });
  $('bgSwatches').querySelectorAll('button').forEach(b => {
    const g = b.dataset.g && BG_GRADIENTS[b.dataset.g];
    b.classList.toggle('on', g ? s.bgType === 'gradient' && g[1] === s.c1 && g[2] === s.c2 : s.bgType === 'solid' && b.dataset.c === s.c1);
  });
  $('pageHint').textContent = PAGE_STYLES[s.pageStyle]?.hint || '';
  renderTextSwatches();
  syncStyleForm();
  $('textSwatches').querySelectorAll('button').forEach(b => {
    const g = b.dataset.g && TEXT_GRADIENTS[b.dataset.g];
    b.classList.toggle('on', g ? g[1] === s.t1 && g[2] === s.t2 : b.dataset.c === s.textColor);
  });
}

async function setImage(key, file) {
  if (!file) return;
  const old = S()[key];
  const id = await look.saveImage(file);
  if (old) db.del('images', old);
  setLook({ [key]: id, bgType: 'image' });
}
$('imgDesk').onchange = e => { setImage('imgDesk', e.target.files[0]); e.target.value = ''; };
$('imgPhone').onchange = e => { setImage('imgPhone', e.target.files[0]); e.target.value = ''; };

/* ---------- music ---------- */

let lastSongSaved = 0;
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function audioDuration(blob) {
  return new Promise(resolve => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => { resolve(a.duration); URL.revokeObjectURL(a.src); };
    a.onerror = () => { resolve(0); URL.revokeObjectURL(a.src); };
    a.src = URL.createObjectURL(blob);
  });
}

$('addSongs').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  for (const f of files) {
    const song = { id: db.uid(), projectId: project.id, name: f.name.replace(/\.[^.]+$/, ''), blob: f, dur: await audioDuration(f), added: Date.now() };
    await db.put('songs', song);
    songs.push(song);
  }
  music.setSongs(songs);
  renderSongs();
  toast(`Added ${files.length} song${files.length === 1 ? '' : 's'}`);
};

function renderSongs() {
  const cur = music.current()?.id;
  $('songList').innerHTML = songs.length ? songs.map(s => `
    <li class="${s.id === cur ? 'on' : ''}" data-id="${s.id}">
      <span>${esc(s.name)} <span class="dur">${s.dur ? fmt(s.dur) : ''}</span></span>
      <button data-act="delete" aria-label="Remove ${esc(s.name)}">✕</button>
    </li>`).join('') : '<li class="hint">No songs yet. Add mp3, m4a, wav or mp4 files.</li>';
}

$('songList').onclick = async e => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  if (e.target.dataset.act === 'delete') {
    const i = songs.findIndex(s => s.id === li.dataset.id);
    const [gone] = songs.splice(i, 1);
    await db.del('songs', gone.id);
    music.setSongs(songs);
    renderSongs();
    return;
  }
  music.load(li.dataset.id);
};

function renderHistory() {
  const rows = Object.entries(project.history).sort((a, b) => b[1].last - a[1].last);
  $('history').innerHTML = rows.length ? rows.map(([, h]) =>
    `<li>${esc(h.name)} <span class="meta">· ${h.plays} play${h.plays === 1 ? '' : 's'} · ${new Date(h.last).toLocaleDateString()}</span></li>`
  ).join('') : '<li class="hint">Songs you play while writing this project collect here: its soundtrack.</li>';
}

music.init({
  onStart(song) {
    if (!song || !project) return;
    const h = project.history[song.id] ||= { name: song.name, plays: 0, last: 0 };
    // Count a new play only if the song wasn't just resumed.
    if (Date.now() - h.last > 60000) h.plays++;
    h.last = Date.now();
    project.lastSong = { id: song.id, at: music.time() };
    saveProject();
    if (scene) {
      scene.songs ||= [];
      if (!scene.songs.includes(song.id)) { scene.songs.push(song.id); db.put('scenes', scene); }
    }
    renderSongs(); renderHistory();
  },
  onTime(song, t) {
    if (!song || !project) return;
    project.lastSong = { id: song.id, at: t };
    // timeupdate fires several times a second, which would starve a debounce.
    if (Date.now() - lastSongSaved > 3000) { lastSongSaved = Date.now(); saveProject.flush(); }
  },
});

$('vizType').onclick = e => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v) return;
  S().viz = v; saveProject();
  music.viz.set(v, S().vizColor); syncMusicPanel();
};
$('vizColor').addEventListener('input', e => {
  S().vizColor = e.target.value; saveProject();
  music.viz.set(S().viz, S().vizColor);
});
function syncMusicPanel() {
  $('vizType').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === S().viz));
  $('vizColor').value = S().vizColor;
}

let quietResume = false;
async function resumeLastSong() {
  syncMusicPanel();
  const last = project.lastSong;
  if (!last || !songs.find(s => s.id === last.id)) {
    if (!songs.length) { music.stop(); $('player').hidden = true; $('pill').hidden = true; }
    return;
  }
  if (music.current()?.id === last.id) return;
  await music.load(last.id, last.at, false);
  const name = songs.find(s => s.id === last.id).name;
  if (quietResume) quietResume = false;
  else toast(`Ready where you left off: ${name}`);
}

/* ---------- spotify (optional) ---------- */

function syncSpotify() {
  const on = spotify.connected();
  $('spOff').hidden = on;
  $('spOn').hidden = !on;
  $('spClient').value = spotify.clientId();
  const mode = spotify.activeMode();
  $('spUse').hidden = !!mode;
  $('spLocal').hidden = !mode;
  $('spStatus').textContent = !mode ? 'Connected. Your own files are playing for now.'
    : (mode === 'tab' ? 'Playing through Spotify in this tab.'
      : 'Controlling the Spotify app on this device. Start a song there if nothing shows.')
      + ' The visualizer runs as an ambient animation, since Spotify’s audio can’t be read.';
}
spotify.init({ toast, onChange: syncSpotify });
$('spConnect').onclick = () => spotify.connect($('spClient').value);
$('spUse').onclick = () => spotify.use();
$('spLocal').onclick = () => spotify.stopUsing();
$('spDisconnect').onclick = () => spotify.disconnect();


/* ---------- text panel: paragraph styles, formatting, style settings ---------- */

// Toolbar buttons must not take focus away from the text they format.
for (const sel of ['#paraStyles', '.fmt']) {
  document.querySelector(sel).addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); });
}
$('paraStyles').onclick = e => {
  const b = e.target.closest('button');
  if (b) { ed.setBlock(b.dataset.b); syncFormat(); }
};
document.querySelector('.fmt').onclick = e => {
  const b = e.target.closest('button');
  if (b) { ed.command(b.dataset.cmd); syncFormat(); }
};

function syncFormat() {
  const st = ed.state();
  $('paraStyles').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.b === st.style));
  document.querySelectorAll('.fmt button').forEach(b => {
    const c = b.dataset.cmd;
    const on = c.startsWith('justify')
      ? ({ justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right', justifyFull: 'justify' })[c] === st.align
      : !!st[c];
    b.classList.toggle('on', on);
  });
}
document.addEventListener('selectionchange', () => {
  if (editor.contains(getSelection().anchorNode)) formatSoon();
});

let editing = 'h1';
const ptOptions = [...new Set([...FONT_SIZES, 32, 36, 40, 48])].sort((a, b) => a - b);
$('sPt').innerHTML = ptOptions.map(n => `<option value="${n}">${n} pt</option>`).join('');
$('sFont').innerHTML = '<option value="">Same as Normal</option>' + FONTS.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');

$('styleEdit').onclick = e => {
  const v = e.target.closest('button')?.dataset.v;
  if (v) { editing = v; syncStyleForm(); }
};
function setStyle(patch) {
  const styles = structuredClone(S().styles);
  Object.assign(styles[editing], patch);
  setLook({ styles });
}
$('sFont').onchange = e => setStyle({ font: e.target.value });
$('sPt').onchange = e => setStyle({ pt: +e.target.value });
$('sOwnColor').onchange = e => setStyle({ color: e.target.checked ? $('sColor').value : '' });
$('sColor').addEventListener('input', e => { $('sOwnColor').checked = true; setStyle({ color: e.target.value }); });
$('sBold').onchange = e => setStyle({ bold: e.target.checked });
$('sItalic').onchange = e => setStyle({ italic: e.target.checked });
$('sIndent').onchange = e => setStyle({ indent: e.target.checked });
$('sBefore').addEventListener('input', e => setStyle({ before: +e.target.value }));
$('sAfter').addEventListener('input', e => setStyle({ after: +e.target.value }));
$('sAlign').onclick = e => {
  const v = e.target.closest('button')?.dataset.v;
  if (v) setStyle({ align: v });
};

function syncStyleForm() {
  const st = S().styles[editing];
  const isNormal = editing === 'normal';
  $('styleEdit').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === editing));
  document.querySelectorAll('#styleForm [data-heading]').forEach(el => { el.hidden = isNormal; });
  document.querySelectorAll('#styleForm [data-normal]').forEach(el => { el.hidden = !isNormal; });
  $('sAlign').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === st.align));
  const lines = n => `${n} line${n === 1 ? '' : 's'}`;
  $('sAfter').value = st.after; $('sAfter').closest('.slider').querySelector('output').textContent = lines(st.after);
  $('sIndent').checked = !!st.indent;
  if (isNormal) return;
  $('sFont').value = st.font || '';
  $('sPt').value = st.pt;
  $('sOwnColor').checked = !!st.color;
  if (st.color) $('sColor').value = st.color;
  $('sBold').checked = !!st.bold;
  $('sItalic').checked = !!st.italic;
  $('sBefore').value = st.before; $('sBefore').closest('.slider').querySelector('output').textContent = lines(st.before);
}

/* ---------- tools ---------- */

$('synBtn').onclick = () => synonyms($('synBtn'), toast);
$('proofBtn').onclick = () => proofread($('proofBtn'), toast);

/* ---------- start ---------- */

async function start() {
  if (await spotify.handleRedirect()) { spotifyReturn = quietResume = true; setTimeout(() => { openDrawer('music', true); $('spotify').open = true; }, 0); }
  syncSpotify();
  let list = await db.all('projects');
  if (!list.length) {
    const p = await newProject('My first project');
    const [s] = await db.byProject('scenes', p.id);
    s.title = 'Welcome';
    s.html = '<h1>Welcome to Chroma Quill</h1>'
      + '<p>This is your first page. <b>Text</b> (left) has paragraph styles, formatting and fonts. <b>Look</b> (right) changes the background and the paper: try Notebook, Exercise book or Book.</p>'
      + '<h2>Music</h2><p>Add songs from your device in <b>Music</b>. They stay with this project, and the visualizer moves to them.</p>'
      + '<h2>Words</h2><p>Put the cursor on a word and tap <b>Synonyms</b> to swap it. <b>Proofread</b> checks the scene, or just what you select.</p>'
      + '<p>Everything saves on this device as you type. The home button shows all your projects and your writing habit.</p>';
    const tmp = document.createElement('div'); tmp.innerHTML = s.html;
    s.text = ed.plain(tmp); s.words = words(s.text);
    await db.put('scenes', s);
    list = [p];
  }
  const want = mem.get('project');
  await openProject((list.find(p => p.id === want) || list[0]).id);
  restorePanels();
  if (!spotifyReturn) await showHome();
}
let spotifyReturn = false;

document.fonts?.ready.then(() => project && grow());
let panelW = innerWidth;
addEventListener('resize', () => { if (innerWidth !== panelW) { panelW = innerWidth; syncPanels(); } });

// Keeps the startup screen up long enough to read, then fades it out.
function hideSplash() {
  const sp = $('splash');
  if (!sp) return;
  const wait = Math.max(0, 1300 - performance.now());
  setTimeout(() => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); }, wait);
}

start().then(hideSplash, err => { hideSplash(); throw err; }).catch(err => {
  console.error(err);
  toast('Storage is unavailable here, so nothing will be saved.');
});
