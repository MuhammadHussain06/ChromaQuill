// Home screen: project folders, totals and the daily writing habit.
import * as db from './db.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = t => (t.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
const nf = n => n.toLocaleString();

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const mem = {
  get(k, d) { try { return localStorage.getItem('cp.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cp.' + k, v); } catch { /* storage unavailable */ } },
};
export const goal = () => Math.max(1, parseInt(mem.get('goal', '100'), 10) || 100);

// Adds newly written words to today's total.
export async function record(added) {
  if (added <= 0) return;
  const date = dayKey();
  const d = (await db.get('days', date)) || { date, words: 0 };
  d.words += added;
  await db.put('days', d);
}

function ago(ts) {
  if (!ts) return 'Not started';
  const days = Math.floor((Date.now() - ts) / 864e5);
  if (days < 1) return 'Edited today';
  if (days < 2) return 'Edited yesterday';
  if (days < 30) return `Edited ${days} days ago`;
  return 'Edited ' + new Date(ts).toLocaleDateString();
}

function habit(byDay) {
  const g = goal();
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); };
  const today = byDay[back(0)] || 0;

  // Streak of days meeting the goal; today only counts once it's met.
  let streak = 0;
  for (let i = today >= g ? 0 : 1; (byDay[back(i)] || 0) >= g; i++) streak++;

  let best = 0, run = 0;
  const keys = Object.keys(byDay).sort();
  let prev = null;
  for (const k of keys) {
    const ok = byDay[k] >= g;
    const consecutive = prev && (new Date(k) - new Date(prev)) === 864e5;
    run = ok ? (consecutive && run ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    prev = k;
  }

  const last30 = Array.from({ length: 30 }, (_, i) => byDay[back(i)] || 0);
  const written = last30.filter(w => w > 0).length;
  const avg = Math.round(last30.reduce((a, b) => a + b, 0) / 30);
  const last14 = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (13 - i));
    return { label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), date: d, words: byDay[dayKey(d)] || 0 };
  });
  return { g, today, streak, best: Math.max(best, streak), written, avg, last14 };
}

export async function render({ current, onOpen, onNew, onRename, onDelete }) {
  const [projects, scenes, days] = await Promise.all([db.all('projects'), db.all('scenes'), db.all('days')]);
  const byProject = {};
  let totalWords = 0, totalChars = 0;
  for (const s of scenes) {
    const p = byProject[s.projectId] ||= { words: 0, scenes: 0, updated: 0 };
    const w = words(s.text || '');
    p.words += w; p.scenes++; p.updated = Math.max(p.updated, s.updated || 0);
    totalWords += w; totalChars += (s.text || '').length;
  }
  const byDay = Object.fromEntries(days.map(d => [d.date, d.words]));
  const h = habit(byDay);

  $('stTotal').textContent = nf(totalWords);
  $('stChars').textContent = nf(totalChars);
  $('stToday').textContent = nf(h.today);
  $('stTodayOf').textContent = `of ${nf(h.g)} goal`;
  $('stStreak').textContent = h.streak;
  $('stStreakOf').textContent = `day${h.streak === 1 ? '' : 's'} · best ${h.best}`;
  $('stAvg').textContent = `${nf(h.avg)} words a day on average, writing on ${h.written} of the last 30 days.`;
  $('goal').value = h.g;
  $('todayBar').style.width = Math.min(100, h.today / h.g * 100) + '%';

  const max = Math.max(h.g * 1.25, ...h.last14.map(d => d.words), 1);
  $('chart').style.setProperty('--goal', (h.g / max * 100) + '%');
  $('chart').innerHTML = h.last14.map((d, i) => `
    <div class="day${d.words >= h.g ? ' met' : ''}${i === 13 ? ' today' : ''}" title="${esc(d.date.toLocaleDateString())}: ${nf(d.words)} words">
      <div class="col"><div class="fill" style="height:${d.words / max * 100}%"></div></div>
      <span>${esc(d.label)}</span>
    </div>`).join('');

  const list = projects.sort((a, b) => (byProject[b.id]?.updated || b.created) - (byProject[a.id]?.updated || a.created));
  const cont = list.find(p => p.id === current) || list[0];
  $('homeContinue').hidden = !cont;
  if (cont) {
    $('homeContinue').textContent = `Continue “${cont.name}” →`;
    $('homeContinue').onclick = () => onOpen(cont.id);
  }

  $('folders').innerHTML = list.map(p => {
    const s = p.settings || {};
    const c1 = s.c1 || '#f7b57c', c2 = s.bgType === 'gradient' ? (s.c2 || c1) : c1;
    const st = byProject[p.id] || { words: 0, scenes: 0, updated: 0 };
    return `
      <article class="folder" data-id="${esc(p.id)}" style="--f1:${esc(c1)};--f2:${esc(c2)}">
        <button class="open" aria-label="Open ${esc(p.name)}">
          <span class="fname">${esc(p.name)}</span>
          <span class="fmeta">${nf(st.words)} words · ${st.scenes} scene${st.scenes === 1 ? '' : 's'}</span>
          <span class="fmeta">${esc(ago(st.updated))}</span>
        </button>
        <div class="factions">
          <button data-act="rename" aria-label="Rename ${esc(p.name)}">Rename</button>
          <button data-act="delete" aria-label="Delete ${esc(p.name)}">Delete</button>
        </div>
      </article>`;
  }).join('') + `<button class="folder new" id="homeNew"><span class="plus">+</span><span class="fname">New project</span></button>`;

  $('folders').onclick = e => {
    if (e.target.closest('#homeNew')) { onNew(); return; }
    const card = e.target.closest('.folder');
    if (!card) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'rename') onRename(card.dataset.id);
    else if (act === 'delete') onDelete(card.dataset.id);
    else if (e.target.closest('.open')) onOpen(card.dataset.id);
  };
}

$('goal').addEventListener('change', e => {
  const v = Math.max(1, Math.min(100000, parseInt(e.target.value, 10) || 100));
  mem.set('goal', v);
  e.target.dispatchEvent(new CustomEvent('goalchange', { bubbles: true }));
});

// Home fades in and out instead of swapping instantly.
const fade = matchMedia('(prefers-reduced-motion: reduce)');
export function show() {
  const h = $('home');
  h.hidden = false;
  document.body.classList.add('at-home');
  if (!fade.matches) h.animate([{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
}
export function hide() {
  const h = $('home');
  if (h.hidden) return;
  document.body.classList.remove('at-home');
  if (fade.matches) { h.hidden = true; return; }
  h.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.01)' }], { duration: 200, easing: 'ease-in' }).onfinish = () => { h.hidden = true; };
}
export const visible = () => !$('home').hidden;
