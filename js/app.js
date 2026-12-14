import * as db from './db.js';
import * as look from './look.js';
import * as music from './music.js';
import * as spotify from './spotify.js';
import { synonyms, proofread, closePop } from './tools.js';
import { DEFAULTS, PAGE_STYLES, BG_GRADIENTS, BG_SOLIDS, TEXT_SOLIDS, TEXT_GRADIENTS, FONTS } from './presets.js';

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

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const safeName = s => (s || 'untitled').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'untitled';
const words = t => (t.match(/[\p{L}\p{N}'’-]+/gu) || []).length;

/* ---------- drawers ---------- */

const drawers = ['side', 'look', 'music'];
function openDrawer(id) {
  drawers.forEach(d => $(d).classList.toggle('open', d === id && !$(d).classList.contains('open')));
  $('scrim').hidden = !drawers.some(d => $(d).classList.contains('open'));
}
function closeDrawers() {
  drawers.forEach(d => $(d).classList.remove('open'));
  $('scrim').hidden = true;
}
$('menuBtn').onclick = () => openDrawer('side');
$('lookBtn').onclick = () => openDrawer('look');
$('musicBtn').onclick = () => openDrawer('music');
$('scrim').onclick = closeDrawers;
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeDrawers);
addEventListener('keydown', e => {
  if (e.key === 'Escape') { closePop(); closeDrawers(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveScene.flush(); toast('Saved'); }
});
addEventListener('pointerdown', e => {
  const pop = $('pop');
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#synBtn,#proofBtn')) closePop();
});

/* ---------- projects ---------- */

async function newProject(name) {
  const p = {
    id: db.uid(), name, created: Date.now(),
    settings: { ...DEFAULTS }, history: {}, lastSong: null,
  };
  await db.put('projects', p);
  const s = { id: db.uid(), projectId: p.id, title: 'Scene 1', text: '', updated: Date.now(), order: 0, songs: [] };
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

$('projList').onclick = async e => {
  const li = e.target.closest('li');
  if (!li) return;
  const id = li.dataset.id;
  const act = e.target.dataset.act;
  if (act === 'rename') {
    const p = await db.get('projects', id);
    const name = await ask('Rename project', p.name);
    if (!name) return;
    p.name = name;
    await db.put('projects', p);
    if (project?.id === id) { project.name = name; $('projName').textContent = name; }
    renderProjects();
  } else if (act === 'delete') {
    const all = await db.all('projects');
    if (all.length < 2) { toast('Keep at least one project'); return; }
    const p = all.find(x => x.id === id);
    if (!await confirmPop(`Delete “${p.name}” and all its scenes and songs?`)) return;
    for (const s of await db.byProject('scenes', id)) await db.del('scenes', s.id);
    for (const s of await db.byProject('songs', id)) await db.del('songs', s.id);
    for (const img of [p.settings.imgDesk, p.settings.imgPhone]) if (img) await db.del('images', img);
    await db.del('projects', id);
    if (project?.id === id) await openProject(all.find(x => x.id !== id).id);
    else renderProjects();
  } else {
    await openProject(id);
    closeDrawers();
  }
};

$('newProj').onclick = async () => {
  const name = await ask('Name your project', 'New project');
  if (!name) return;
  const p = await newProject(name);
  await openProject(p.id);
};

async function openProject(id) {
  saveScene.flush();
  project = await db.get('projects', id);
  project.settings = { ...DEFAULTS, ...project.settings };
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
  const s = { id: db.uid(), projectId: project.id, title: `Scene ${scenes.length + 1}`, text: '', updated: Date.now(), order: scenes.length, songs: [] };
  await db.put('scenes', s);
  scenes.push(s);
  await openScene(s.id);
  $('sceneTitle').focus(); $('sceneTitle').select();
};

async function openScene(id) {
  if (scene) saveScene.flush();
  scene = scenes.find(s => s.id === id);
  mem.set('scene.' + project.id, id);
  editor.value = scene.text;
  $('sceneTitle').value = scene.title;
  grow(); updateCount(); renderScenes();
  $('stage').scrollTop = 0;
}

const saveScene = debounce(() => {
  if (!scene) return;
  scene.text = editor.value;
  scene.title = $('sceneTitle').value.trim() || 'Untitled scene';
  scene.updated = Date.now();
  db.put('scenes', scene).then(() => { $('saved').textContent = 'Saved'; });
}, 600);

function grow() {
  editor.style.height = 'auto';
  editor.style.height = editor.scrollHeight + 'px';
}
function updateCount() {
  const n = words(editor.value);
  $('count').textContent = `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;
}

editor.addEventListener('input', () => {
  $('saved').textContent = 'Saving…';
  grow(); updateCount(); saveScene();
});
$('sceneTitle').addEventListener('input', () => { saveScene(); });
$('sceneTitle').addEventListener('change', () => { saveScene.flush(); renderScenes(); });
addEventListener('resize', grow);
function flushAll() { saveScene.flush(); saveProject.flush(); }
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => document.hidden && flushAll());

/* ---------- export / import ---------- */

$('exportScene').onclick = () => {
  saveScene.flush();
  download(safeName(scene.title) + '.md', new Blob([`# ${scene.title}\n\n${editor.value}\n`], { type: 'text/markdown' }));
};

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
  scenes.forEach((s, i) => dir.file(`${String(i + 1).padStart(2, '0')} ${safeName(s.title)}.md`, `# ${s.title}\n\n${s.text}\n`));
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
    let text = await f.text();
    let title = f.name.replace(/\.(md|markdown|txt)$/i, '');
    const m = text.match(/^#\s+(.+)\n+/);
    if (m) { title = m[1].trim(); text = text.slice(m[0].length); }
    const s = { id: db.uid(), projectId: project.id, title, text: text.replace(/\n$/, ''), updated: Date.now(), order: scenes.length, songs: [] };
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
    if (key === 'pageStyle') patch.pageColor = PAGE_STYLES[v].pageColor;
    setLook(patch);
  };
}

// Plain inputs: id → [settings key, parse].
const inputs = {
  c1: ['c1', String], c2: ['c2', String], c3: ['c3', String], angle: ['angle', Number], use3: ['use3', Boolean],
  dim: ['dim', Number], sparkle: ['sparkle', Boolean],
  pageColor: ['pageColor', String], opacity: ['opacity', Number], blur: ['blur', Number],
  textColor: ['textColor', String], t1: ['t1', String], t2: ['t2', String], tAngle: ['tAngle', Number],
  font: ['font', String], fontSize: ['fontSize', Number], width: ['width', Number],
};
const units = { angle: '°', tAngle: '°', dim: '%', opacity: '%', blur: 'px', fontSize: 'px', width: 'px' };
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
  document.querySelectorAll('#look [data-tshow]').forEach(el => { el.hidden = el.dataset.tshow !== s.textMode; });
  $('bgSwatches').querySelectorAll('button').forEach(b => {
    const g = b.dataset.g && BG_GRADIENTS[b.dataset.g];
    b.classList.toggle('on', g ? s.bgType === 'gradient' && g[1] === s.c1 && g[2] === s.c2 : s.bgType === 'solid' && b.dataset.c === s.c1);
  });
  renderTextSwatches();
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
    $('nowSong').textContent = '♪ ' + song.name;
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
    $('nowSong').textContent = '';
    return;
  }
  if (music.current()?.id === last.id) return;
  await music.load(last.id, last.at, false);
  const name = songs.find(s => s.id === last.id).name;
  $('nowSong').textContent = '♪ ' + name;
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
    : mode === 'tab' ? 'Playing through Spotify in this tab.'
    : 'Controlling the Spotify app on this device. Start a song there if nothing shows.';
}
spotify.init({ toast, onChange: syncSpotify });
$('spConnect').onclick = () => spotify.connect($('spClient').value);
$('spUse').onclick = () => spotify.use();
$('spLocal').onclick = () => spotify.stopUsing();
$('spDisconnect').onclick = () => spotify.disconnect();

/* ---------- tools ---------- */

$('synBtn').onclick = () => synonyms(editor, $('synBtn'), toast);
$('proofBtn').onclick = () => proofread(editor, $('proofBtn'), toast);

/* ---------- start ---------- */

async function start() {
  if (await spotify.handleRedirect()) { quietResume = true; openDrawer('music'); $('spotify').open = true; }
  syncSpotify();
  let list = await db.all('projects');
  if (!list.length) {
    const p = await newProject('My first project');
    const [s] = await db.byProject('scenes', p.id);
    s.title = 'Welcome';
    s.text = 'This is your first page. Open Look to pick a background, paper and text colour, or Music to add songs from your device.\n\nPut the cursor on a word and tap Synonyms to swap it. Proofread checks the scene (or just what you select).\n\nEverything saves on this device as you type.';
    await db.put('scenes', s);
    list = [p];
  }
  const want = mem.get('project');
  await openProject((list.find(p => p.id === want) || list[0]).id);
}

document.fonts?.ready.then(() => grow());

start().catch(err => {
  console.error(err);
  toast('Storage is unavailable here, so nothing will be saved.');
});
