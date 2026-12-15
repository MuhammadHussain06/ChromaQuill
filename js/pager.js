// Splits a scene into A4 pages that each hold a whole number of lines.
// The editor is exactly one page tall and is scrolled by whole pages; every other page on
// screen is a read-only copy that hands the caret over when clicked.
//   Document:       pages stacked like a word processor (one or two across), scrolled.
//   Notebook:       one page, flips up over the spiral.
//   Exercise book,
//   Book:           two-page spread, pages turn over the spine (one page on narrow screens).
import { pathTo, nodeAt } from './editor.js';

const stage = document.getElementById('stage');
const box = document.getElementById('pages');
const page = document.getElementById('page');
const editor = document.getElementById('editor');
const num = document.getElementById('pgNum');
const zoomLbl = document.getElementById('zoomLbl');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;

let cur = 0;          // page the editor is on
let shown = 0;        // page reported in the status bar
let pageH = 0;
let busy = false;
let pending = null;
let quiet = false;
let copies = [];

const pref = {
  get(k, d) { try { return localStorage.getItem('cp.view.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cp.view.' + k, v); } catch { /* storage unavailable */ } },
};
// Phones keep their own zoom; until one is chosen it fits the text to the screen and the margins sit off the sides.
const coarse = matchMedia('(pointer: coarse)').matches;
const zoomKey = coarse ? 'zoomTouch' : 'zoom';
let needFit = coarse && pref.get(zoomKey, null) == null;
let zoom = parseFloat(pref.get(zoomKey, '1')) || 1;
let docSpread = pref.get('spread', '0') === '1';
// Continuous view suits touch screens, where selecting across separate sheets can't work.
let docFlow = pref.get('flow', matchMedia('(pointer: coarse)').matches ? '1' : '0') === '1';
const breaks = page.querySelector('.breaks');

const styleOf = () => ['notebook', 'lined', 'book'].find(s => page.classList.contains(s)) || 'document';
function mode() {
  const s = styleOf();
  if (s === 'document') return docFlow ? 'flow' : 'scroll';
  if (s === 'notebook') return 'single';
  return stage.clientWidth >= 720 ? 'spread' : 'single';
}
const total = () => Math.max(1, Math.round(editor.scrollHeight / pageH));
const pairStart = i => i - (i % 2);

function setTop(y) {
  quiet = true;
  editor.scrollTop = y;
  requestAnimationFrame(() => { quiet = false; });
}

// Pads the content so it always ends on a whole page; otherwise the last page can't scroll fully into view.
// Content height comes from the last block, because shrinking the padding to measure would clamp
// the scroll position and look like the caret moving back a page.
function pad() {
  const last = editor.lastElementChild;
  const content = last ? last.offsetTop + last.offsetHeight + parseFloat(getComputedStyle(last).marginBottom) : 0;
  const pages = Math.max(1, Math.ceil((content - 1) / pageH));
  editor.style.paddingBottom = Math.max(0, pages * pageH - content) + 'px';
}

// Like a word processor's "keep with next": a heading that would be cut by a page break,
// or would sit alone at the bottom of a page, moves to the top of the next page.
// The push is inline padding, which is never saved (only text alignment survives sanitising).
function keepTogether() {
  const heads = editor.querySelectorAll('h1,h2,h3,h4');
  if (!heads.length) return;
  // Extra room while re-measuring, so the scroll position isn't clamped (pad() sets the real value).
  editor.style.paddingBottom = (parseFloat(editor.style.paddingBottom) || 0) + pageH * 3 + 'px';
  for (const h of heads) h.style.paddingTop = '';
  if (!pageH) return;
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 24;
  const base = editor.getBoundingClientRect().top - editor.scrollTop;
  for (const h of heads) {
    const r = h.getBoundingClientRect();
    const top = r.top - base, bottom = r.bottom - base;
    const end = (Math.floor(top / pageH + 1e-6) + 1) * pageH;
    if (top % pageH < 1 && top > 0) continue; // already starts a page
    if (bottom > end + .5 || end - bottom < lh - .5) h.style.paddingTop = (end - top) + 'px';
  }
}

/* ---------- page copies ---------- */

function makeSheet(i, cls = 'copy') {
  const el = document.createElement('section');
  el.className = page.className + ' ' + cls;
  el.classList.remove('left', 'right');
  el.dataset.i = i;
  el.setAttribute('aria-hidden', 'true');
  for (const sel of ['.lines', '.spiral']) el.append(page.querySelector(sel).cloneNode(true));
  const g = document.createElement('div');
  g.className = 'ghost';
  el.append(g);
  const n = document.createElement('span');
  n.className = 'pnum';
  el.append(n);
  return el;
}

// Copies hold the whole scene scrolled to their page. The scene is serialised once per edit
// (not once per copy), and a copy is only rewritten when it's behind the latest edit.
let edits = 0, snap = null, snapAt = -1;
function snapshot() {
  if (snapAt !== edits) { snap = editor.innerHTML; snapAt = edits; }
  return snap;
}
function fill(el, i = +el.dataset.i) {
  el.dataset.i = i;
  const g = el.querySelector('.ghost');
  g.className = 'ghost' + (editor.classList.contains('grad') ? ' grad' : '');
  g.style.top = editor.offsetTop + 'px';
  g.style.height = pageH + 'px';
  g.style.paddingBottom = editor.style.paddingBottom;
  if (i < total()) {
    if (g._v !== edits || !g.firstChild) { g.innerHTML = snapshot(); g._v = edits; }
    g.scrollTop = i * pageH;
  } else { g.innerHTML = ''; g._v = -1; }
  el.querySelector('.pnum').textContent = i + 1;
}

// In document view only pages near the screen hold content, so long scenes stay fast.
const io = new IntersectionObserver(entries => {
  for (const e of entries) {
    e.target._near = e.isIntersecting;
    if (e.isIntersecting) fill(e.target);
    else { const g = e.target.querySelector('.ghost'); g.innerHTML = ''; g._v = -1; }
  }
}, { root: stage, rootMargin: '800px 0px' });

function clearCopies() {
  copies.forEach(c => { io.unobserve(c); c.remove(); });
  copies = [];
}

function sideOf(i) {
  page.classList.remove('left', 'right');
  if (mode() === 'spread') page.classList.add(i % 2 ? 'right' : 'left');
}

// Sheets are ordered on screen with CSS order, never by moving the editor in the DOM:
// moving a focused element blurs it, which closes the keyboard on phones.
function place(el, i) { el.style.order = i; el.dataset.i = i; }

function build() {
  clearCopies();
  const m = mode();
  if (page.parentNode !== box) box.append(page);
  place(page, cur);
  page.querySelector('.pnum').textContent = cur + 1;
  sideOf(cur);
  if (m === 'single' || m === 'flow') return;
  const from = m === 'spread' ? pairStart(cur) : 0;
  const to = m === 'spread' ? from + 2 : total();
  for (let i = from; i < to; i++) {
    if (i === cur) continue;
    const c = makeSheet(i);
    place(c, i);
    copies.push(c);
    box.append(c); // scrollTop only sticks once the copy is in the page
    if (m === 'spread') { c.classList.add(i % 2 ? 'right' : 'left'); fill(c, i); } else io.observe(c);
  }
}

// Brings copies up to date one at a time in idle moments, nearest-to-screen first,
// so a long scene never freezes typing.
const idle = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 30));
let refreshing = false;
function refresh() {
  if (refreshing) return;
  refreshing = true;
  const mid = stage.getBoundingClientRect().top + stage.clientHeight / 2;
  const queue = copies
    .filter(c => mode() === 'spread' || c._near)
    .sort((a, b) => Math.abs(a.getBoundingClientRect().top - mid) - Math.abs(b.getBoundingClientRect().top - mid));
  const step = deadline => {
    while (queue.length && deadline.timeRemaining() > 4) {
      const c = queue.shift();
      if (c.isConnected) fill(c);
    }
    if (queue.length) idle(step); else { refreshing = false; markSelection(); }
  };
  idle(step);
}

// Adds or removes copies at the end when the page count changes, instead of rebuilding them all.
function resizeCopies(n) {
  for (const c of [...copies]) {
    if (+c.dataset.i >= n) { io.unobserve(c); c.remove(); copies.splice(copies.indexOf(c), 1); }
  }
  const have = new Set([cur, ...copies.map(c => +c.dataset.i)]);
  for (let i = 0; i < n; i++) {
    if (have.has(i)) continue;
    const c = makeSheet(i);
    place(c, i);
    copies.push(c);
    box.append(c);
    io.observe(c);
  }
}

/* ---------- status bar ---------- */

function label() {
  const t = total();
  if (mode() === 'spread') {
    const a = pairStart(cur);
    num.textContent = a + 1 < t ? `Pages ${a + 1}–${a + 2} of ${t}` : `Page ${a + 1} of ${t}`;
  } else num.textContent = `Page ${shown + 1} of ${t}`;
  page.querySelector('.pnum').textContent = cur + 1;
}

function flowPage() {
  const y = stage.getBoundingClientRect().top + stage.clientHeight * .35 - editor.getBoundingClientRect().top;
  return Math.max(0, Math.min(total() - 1, Math.floor(y / pageH)));
}
function visiblePage() {
  if (mode() === 'flow') return flowPage();
  const mid = stage.getBoundingClientRect().top + stage.clientHeight / 2;
  let best = cur, dist = Infinity;
  for (const el of box.children) {
    const r = el.getBoundingClientRect();
    const d = Math.abs((r.top + r.bottom) / 2 - mid);
    if (d < dist) { dist = d; best = +el.dataset.i; }
  }
  return best;
}
stage.addEventListener('scroll', () => {
  if (mode() !== 'scroll' && mode() !== 'flow') return;
  const v = visiblePage();
  if (v !== shown) { shown = v; label(); }
}, { passive: true });

/* ---------- layout ---------- */

function applyView() {
  const m = mode();
  root.style.setProperty('--zoom', zoom);
  zoomLbl.textContent = Math.round(zoom * 100) + '%';
  box.className = 'pages ' + m + (m === 'scroll' && docSpread ? ' two' : '') + ' ' + styleOf();
  const vF = document.getElementById('vFlow'), vS = document.getElementById('vSingle'), vD = document.getElementById('vSpread');
  vF.classList.toggle('on', docFlow);
  vS.classList.toggle('on', !docFlow && !docSpread);
  vD.classList.toggle('on', !docFlow && docSpread);
  vF.disabled = vS.disabled = vD.disabled = styleOf() !== 'document';
  vD.title = styleOf() === 'document' ? 'Two pages side by side' : 'Views are for Document; books always open as a spread';
}

export function layout() {
  applyView();
  // Measure the empty sheet; the editor's old height would otherwise stretch it.
  editor.style.height = '0px';
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 24;
  const sheet = page.clientWidth * 1.4142;
  const bottom = Math.min(editor.offsetTop, page.clientWidth * .1);
  const avail = sheet - editor.offsetTop - bottom;
  pageH = Math.max(3, Math.floor(avail / lh + .001)) * lh;
  const flow = mode() === 'flow';
  editor.style.height = flow ? 'auto' : pageH + 'px';
  page.style.minHeight = flow ? sheet + 'px' : '';
  page.style.paddingBottom = flow ? bottom + 'px' : '';
  root.style.setProperty('--ph', pageH + 'px');
  keepTogether();
  pad();
  drawBreaks();
  if (needFit && page.clientWidth) { needFit = false; fitText(); }
  cur = Math.min(cur, total() - 1);
  build();
  setTop(cur * pageH);
  shown = mode() === 'scroll' ? visiblePage() : cur;
  label();
}

function drawBreaks() {
  if (mode() !== 'flow') return;
  breaks.style.top = editor.offsetTop + 'px';
  breaks.style.height = Math.max(0, (total() - 1) * pageH) + 'px';
}

export function reset() { cur = 0; shown = 0; stage.scrollTop = 0; layout(); }

let refreshT;
export function changed() {
  edits++;
  if (mode() === 'flow') {
    keepTogether(); pad(); drawBreaks();
    shown = flowPage(); label();
    return;
  }
  const before = total();
  keepTogether();
  pad();
  const after = total();
  if (after !== before && mode() === 'scroll') {
    if (cur > after - 1) go(after - 1);
    resizeCopies(after);
  } else if (cur > after - 1) {
    go(after - 1);
  }
  if (!busy && Math.abs(editor.scrollTop - cur * pageH) > 1) setTop(cur * pageH);
  clearTimeout(refreshT);
  refreshT = setTimeout(refresh, 250);
  label();
  requestAnimationFrame(followCaret);
}

/* ---------- moving the editor between pages ---------- */

// Moving the editor in the DOM collapses live ranges, so the caret is saved as node paths.
function keepCaret(fn) {
  const sel = getSelection();
  const had = document.activeElement === editor;
  let saved = null;
  if (had && sel.rangeCount && editor.contains(sel.anchorNode)) {
    const r = sel.getRangeAt(0);
    saved = [pathTo(editor, r.startContainer), r.startOffset, pathTo(editor, r.endContainer), r.endOffset];
  }
  fn();
  if (!had) return;
  editor.focus({ preventScroll: true });
  if (!saved) return;
  const a = nodeAt(editor, saved[0]), b = nodeAt(editor, saved[2]);
  if (!a || !b) return;
  const r = document.createRange();
  r.setStart(a, saved[1]); r.setEnd(b, saved[3]);
  sel.removeAllRanges(); sel.addRange(r);
}

// Swaps the editor with the copy of page i (both are on screen) by swapping their order.
function activate(i, caret) {
  if (i === cur) { if (caret) placeCaret(caret); return; }
  const target = copies.find(c => +c.dataset.i === i);
  if (!target) return;
  const from = cur;
  place(target, from);
  target.classList.remove('left', 'right');
  if (mode() === 'spread') target.classList.add(from % 2 ? 'right' : 'left');
  cur = i;
  place(page, i);
  sideOf(i);
  fill(target, from);
  setTop(cur * pageH);
  if (caret) placeCaret(caret);
  if (mode() !== 'scroll') shown = cur;
  label();
}

function placeCaret({ node, offset }) {
  editor.focus({ preventScroll: true });
  const r = document.createRange();
  r.setStart(node, Math.min(offset, node.nodeType === 3 ? node.length : node.childNodes.length));
  r.collapse(true);
  const sel = getSelection();
  sel.removeAllRanges(); sel.addRange(r);
}

// Clicking a copy puts the caret on the same spot in the editor.
function caretFromPoint(ghost, x, y) {
  const r = ghost.getBoundingClientRect();
  x = Math.min(Math.max(x, r.left + 2), r.right - 2);
  y = Math.min(Math.max(y, r.top + 2), r.bottom - 2);
  let node, offset;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    node = p?.offsetNode; offset = p?.offset;
  } else if (document.caretRangeFromPoint) {
    const p = document.caretRangeFromPoint(x, y);
    node = p?.startContainer; offset = p?.startOffset;
  }
  if (!node || !ghost.contains(node)) return null;
  const path = pathTo(ghost, node);
  const target = path && nodeAt(editor, path);
  return target ? { node: target, offset } : null;
}

box.addEventListener('pointerdown', e => {
  const sheet = e.target.closest('.copy');
  if (!sheet || e.button > 0 || busy) return;
  if (e.pointerType === 'touch' && !getSelection().isCollapsed && editor.contains(getSelection().anchorNode)) return;
  const i = +sheet.dataset.i;
  if (i >= total()) return;
  e.preventDefault();
  const g = sheet.querySelector('.ghost');
  if (!g.innerHTML) fill(sheet);
  activate(i, caretFromPoint(g, e.clientX, e.clientY) || { node: editor, offset: i > cur ? editor.childNodes.length : 0 });
});

/* ---------- animations ---------- */

function sheetAt(i, rectOf) {
  const s = makeSheet(i, 'flipper');
  const r = rectOf.getBoundingClientRect(), b = box.getBoundingClientRect();
  Object.assign(s.style, { left: r.left - b.left + 'px', top: r.top - b.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  return s;
}

// Notebook: the sheet lifts and flips up over the spiral.
function flipUp(n) {
  const forward = n > cur;
  const show = () => { cur = n; shown = n; place(page, n); setTop(cur * pageH); label(); };
  if (reduce.matches) { show(); return; }
  busy = true;
  const ov = sheetAt(forward ? cur : n, page);
  box.append(ov); fill(ov, forward ? cur : n);
  ov.style.transformOrigin = 'top center';
  const frames = [{ transform: 'perspective(1800px) rotateX(0deg)' }, { transform: 'perspective(1800px) rotateX(-100deg)', filter: 'brightness(.7)' }];
  if (forward) show();
  ov.animate(forward ? frames : [...frames].reverse(), { duration: 700, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' })
    .onfinish = () => { if (!forward) show(); ov.remove(); done(); };
}

// One page on narrow screens: turns sideways.
function flipSide(n) {
  const forward = n > cur;
  const show = () => { cur = n; shown = n; place(page, n); setTop(cur * pageH); label(); };
  if (reduce.matches) { show(); return; }
  busy = true;
  const ov = sheetAt(forward ? cur : n, page);
  box.append(ov); fill(ov, forward ? cur : n);
  ov.style.transformOrigin = 'left center';
  const frames = [{ transform: 'perspective(2200px) rotateY(0deg)' }, { transform: 'perspective(2200px) rotateY(-100deg)', filter: 'brightness(.7)' }];
  if (forward) show();
  ov.animate(forward ? frames : [...frames].reverse(), { duration: 700, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' })
    .onfinish = () => { if (!forward) show(); ov.remove(); done(); };
}

// Spread: a leaf with a page on each side turns over the spine.
function turn(n) {
  const forward = pairStart(n) > pairStart(cur);
  const oldA = pairStart(cur), newA = pairStart(n);
  const slots = [...box.children].filter(c => !c.classList.contains('flipper'));
  const leftSlot = slots.find(c => c.classList.contains('left')) || slots[0];
  const rightSlot = slots.find(c => c.classList.contains('right')) || slots[1];
  const show = () => { cur = n; shown = n; build(); setTop(cur * pageH); label(); };
  if (reduce.matches || !leftSlot || !rightSlot) { keepCaret(show); return; }
  busy = true;

  // Front of the leaf is the page that turns; back is the page it reveals.
  const turning = forward ? rightSlot : leftSlot;
  const leaf = document.createElement('div');
  leaf.className = 'leaf ' + (forward ? 'fwd' : 'back');
  const r = turning.getBoundingClientRect(), b = box.getBoundingClientRect();
  Object.assign(leaf.style, { left: r.left - b.left + 'px', top: r.top - b.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  const front = makeSheet(forward ? oldA + 1 : oldA, 'face front');
  const back = makeSheet(forward ? newA : newA + 1, 'face back');
  front.classList.add(forward ? 'right' : 'left');
  back.classList.add(forward ? 'left' : 'right');
  leaf.append(front, back);
  // The page that stays put until the leaf lands on it.
  const cover = sheetAt(forward ? oldA : oldA + 1, forward ? leftSlot : rightSlot);
  cover.classList.add(forward ? 'left' : 'right');

  keepCaret(show);
  box.append(cover, leaf);
  fill(front, forward ? oldA + 1 : oldA);
  fill(back, forward ? newA : newA + 1);
  fill(cover, forward ? oldA : oldA + 1);
  const shade = [{ '--shade': 0 }, { '--shade': .35, offset: .5 }, { '--shade': 0 }];
  leaf.animate(
    forward ? [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }] : [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }],
    { duration: 900, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' },
  ).onfinish = () => { leaf.remove(); cover.remove(); done(); };
  leaf.animate(shade, { duration: 900, fill: 'forwards' });
}

function done() {
  busy = false;
  if (pending != null) { const p = pending; pending = null; go(p); }
  else followCaret();
}

// Which page the caret is on, measured from its position in the editor's content.
function caretPage() {
  const sel = getSelection();
  if (document.activeElement !== editor || !sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0);
  let rect = r.getClientRects()[0];
  if (!rect) {
    const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const target = el === editor ? editor.childNodes[r.startOffset] || editor.lastChild : el;
    rect = target?.getBoundingClientRect?.();
  }
  if (!rect) return null;
  const y = rect.top + rect.height / 2 - editor.getBoundingClientRect().top + editor.scrollTop;
  return Math.max(0, Math.min(total() - 1, Math.floor(y / pageH)));
}
function followCaret() {
  if (busy) return;
  const p = caretPage();
  if (p != null && p !== cur) go(p);
}

/* ---------- navigation ---------- */

// Moves the editor to page n, e.g. when the caret crosses a page edge.
function go(n) {
  n = Math.max(0, Math.min(total() - 1, n));
  if (mode() === 'flow') { shown = n; label(); return; }
  if (busy) { pending = n; return; }
  if (n === cur) { setTop(cur * pageH); return; }
  const m = mode();
  if (m === 'scroll') { activate(n); scrollToPage(n, 'nearest'); shown = n; label(); }
  else if (m === 'spread') pairStart(n) === pairStart(cur) ? activate(n) : turn(n);
  else styleOf() === 'notebook' ? flipUp(n) : flipSide(n);
}

function scrollToPage(i, block = 'start', behavior = reduce.matches ? 'auto' : 'smooth') {
  if (mode() === 'flow') {
    const y = editor.getBoundingClientRect().top + i * pageH - stage.getBoundingClientRect().top - (i ? 24 : editor.offsetTop + 24);
    stage.scrollTo({ top: stage.scrollTop + y, behavior });
    return;
  }
  const el = [...box.children].find(c => +c.dataset.i === i && !c.classList.contains('flipper'));
  if (!el) return;
  const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
  if (block === 'nearest' && r.top >= s.top && r.bottom <= s.bottom) return;
  const top = block === 'nearest' && r.bottom > s.bottom ? r.bottom - s.bottom + 24 : r.top - s.top - 24;
  stage.scrollTo({ top: stage.scrollTop + top, behavior });
}

function step(d) {
  const m = mode();
  if (m === 'flow') {
    const n = Math.max(0, Math.min(total() - 1, shown + d));
    shown = n; label();
    scrollToPage(n);
  } else if (m === 'scroll') {
    const per = docSpread ? 2 : 1;
    const n = Math.max(0, Math.min(total() - 1, (docSpread ? pairStart(shown) : shown) + d * per));
    shown = n; label();
    scrollToPage(n);
  } else if (m === 'spread') {
    const a = pairStart(cur) + d * 2;
    if (a >= 0 && a < total()) go(a);
  } else go(cur + d);
}
export const current = () => shown;

// First text position whose line starts at or below y (y measured in editor content).
function posAt(y, origin) {
  const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  const top = k => { r.setStart(n, k); r.setEnd(n, k + 1); return r.getBoundingClientRect().top - origin; };
  let n;
  while ((n = w.nextNode())) {
    if (!n.length) continue;
    r.selectNodeContents(n);
    if (r.getBoundingClientRect().bottom - origin <= y + 1) continue;
    let lo = 0, hi = n.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (top(m) >= y - 1) hi = m; else lo = m + 1; }
    if (lo < n.length) return [n, lo];
  }
  return null;
}

// The text that sits on page i, as a Range.
export function pageRange(i) {
  const box = editor.getBoundingClientRect();
  const origin = box.top + editor.clientTop - editor.scrollTop;
  const a = posAt(i * pageH, origin), z = posAt((i + 1) * pageH, origin);
  const r = document.createRange();
  if (!a) return null;
  r.setStart(a[0], a[1]);
  if (z) r.setEnd(z[0], z[1]); else r.setEnd(editor, editor.childNodes.length);
  return r;
}

export const next = () => step(1);
export const prev = () => step(-1);

// The browser scrolls the editor to follow the caret; turn that into a page change.
editor.addEventListener('scroll', () => {
  if (quiet || !pageH) return;
  const y = editor.scrollTop, here = cur * pageH;
  if (Math.abs(y - here) < 2) return;
  // While selecting with a mouse or finger, the browser scrolls along with the drag.
  // Hold the page still instead of turning it; the selection itself still extends.
  if (selecting) { setTop(here); return; }
  // Phone selection handles drag the text along; let the page scroll freely until the
  // selection ends, then settle() lines it back up.
  if (touchSel && !getSelection().isCollapsed) return;
  // Deleting or reflowing text can also nudge the scroll position; only the cursor's
  // actual page decides whether to turn.
  const p = caretPage();
  if (p == null) go(y > here ? Math.ceil(y / pageH - .01) : Math.floor(y / pageH + .01));
  else if (p !== cur) go(p);
  else setTop(here);
});

/* ---------- selecting across pages ---------- */

let selecting = false, touchSel = false;
editor.addEventListener('pointerdown', e => {
  touchSel = e.pointerType === 'touch';
  if (e.button === 0) { selecting = true; box.classList.add('selecting'); }
});
addEventListener('pointerup', endSelect);
addEventListener('pointercancel', endSelect);
function endSelect() {
  if (!selecting) return;
  selecting = false;
  box.classList.remove('selecting');
  if (getSelection().isCollapsed) settle();
}

// Puts the page back on whole-page alignment, on the page holding the cursor.
function settle() {
  if (busy || !pageH) return;
  const p = caretPage();
  if (p != null && p !== cur) go(p);
  else if (Math.abs(editor.scrollTop - cur * pageH) > 1) setTop(cur * pageH);
}
let wasSelected = false;
document.addEventListener('selectionchange', () => {
  const sel = getSelection();
  const inside = sel.rangeCount && editor.contains(sel.anchorNode);
  const selected = inside && !sel.isCollapsed;
  if (wasSelected && !selected && touchSel) requestAnimationFrame(settle);
  wasSelected = !!selected;
});

// Dragging a selection onto another page extends it to the matching spot in the text.
addEventListener('pointermove', e => {
  if (!selecting || mode() === 'single') return;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const sheet = hit?.closest?.('.copy');
  if (!sheet) return;
  const g = sheet.querySelector('.ghost');
  if (!g.firstChild) fill(sheet);
  const at = caretFromPoint(g, e.clientX, e.clientY);
  if (at) { try { getSelection().extend(at.node, at.offset); } catch { /* point outside the text */ } }
});

// The other pages are copies, so the selection is drawn on them with a highlight.
const canHighlight = typeof Highlight === 'function' && CSS.highlights;
let markQueued = false;
function markSelection() {
  markQueued = false;
  if (!canHighlight) return;
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !editor.contains(sel.anchorNode)) { CSS.highlights.delete('cq-selection'); return; }
  const r = sel.getRangeAt(0);
  const a = pathTo(editor, r.startContainer), b = pathTo(editor, r.endContainer);
  if (!a || !b) return;
  const marks = new Highlight();
  for (const c of copies) {
    const g = c.querySelector('.ghost');
    const s0 = g.firstChild && nodeAt(g, a), e0 = g.firstChild && nodeAt(g, b);
    if (!s0 || !e0) continue;
    try {
      const m = document.createRange();
      m.setStart(s0, r.startOffset); m.setEnd(e0, r.endOffset);
      marks.add(m);
    } catch { /* copy is behind the latest edit */ }
  }
  CSS.highlights.set('cq-selection', marks);
}
document.addEventListener('selectionchange', () => {
  if (!markQueued) { markQueued = true; requestAnimationFrame(markSelection); }
});

/* ---------- zoom and view ---------- */

// When the page is wider than the screen, keep the cursor clear of the side edges.
let sideFollow = 0;
function followSide() {
  cancelAnimationFrame(sideFollow);
  sideFollow = requestAnimationFrame(() => {
    if (document.activeElement !== editor || stage.scrollWidth <= stage.clientWidth + 1) return;
    const sel = getSelection();
    if (!sel.rangeCount) return;
    const c = sel.getRangeAt(0).getClientRects()[0];
    if (!c) return;
    const s = stage.getBoundingClientRect(), room = Math.min(56, s.width / 6);
    if (c.left > s.right - room) stage.scrollLeft += c.left - (s.right - room);
    else if (c.left < s.left + room) stage.scrollLeft -= (s.left + room) - c.left;
  });
}
editor.addEventListener('input', followSide);
editor.addEventListener('keyup', followSide);

function fitText() {
  const text = editor.clientWidth - 2 * parseFloat(getComputedStyle(editor).paddingLeft);
  const z = Math.floor(zoom * (stage.clientWidth - 16) / text * 10) / 10;
  if (z > zoom) setZoom(z);
}

// Zooming keeps the page you were looking at, lined up with the top of the screen.
function setZoom(z) {
  const page = mode() === 'scroll' ? shown : cur;
  zoom = Math.round(Math.max(.5, Math.min(3, z)) * 10) / 10;
  pref.set(zoomKey, zoom);
  keepCaret(layout);
  shown = page;
  label();
  // After the new layout settles: page top at the top of the screen, centred sideways.
  requestAnimationFrame(() => {
    scrollToPage(mode() === 'spread' ? pairStart(page) : page, 'start', 'auto');
    stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2);
  });
}

// Left/Right (and Page Up/Down) turn pages whenever you're not typing; Escape leaves the text.
addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.activeElement === editor) { editor.blur(); return; }
  const t = e.target;
  if (e.ctrlKey || e.metaKey || e.altKey || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  if (document.body.classList.contains('at-home') || document.getElementById('pop').hidden === false) return;
  const d = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
  if (!d) return;
  e.preventDefault();
  d > 0 ? next() : prev();
});

let wheel = 0, wheelT = 0;
// Ctrl+scroll (and trackpad pinch, which arrives as Ctrl+scroll) zooms the pages, not the browser.
let wheelZoom = 0;
addEventListener('wheel', e => {
  if (!e.ctrlKey || document.body.classList.contains('at-home')) return;
  e.preventDefault();
  wheelZoom += e.deltaY;
  if (Math.abs(wheelZoom) >= 40) { setZoom(zoom + (wheelZoom < 0 ? .1 : -.1)); wheelZoom = 0; }
}, { passive: false });

// Ctrl + / Ctrl − / Ctrl 0 zoom the pages too.
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || document.body.classList.contains('at-home')) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(zoom + .1); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); setZoom(zoom - .1); }
  else if (e.key === '0') { e.preventDefault(); setZoom(1); }
});

stage.addEventListener('wheel', e => {
  if (e.ctrlKey) return;
  if (mode() === 'scroll' || mode() === 'flow') return; // documents scroll normally
  e.preventDefault();
  if (busy) return;
  wheel = performance.now() - wheelT > 400 ? e.deltaY : wheel + e.deltaY;
  wheelT = performance.now();
  if (Math.abs(wheel) > 80) { wheel > 0 ? next() : prev(); wheel = 0; }
}, { passive: false });

// Pinch to zoom the pages: the pages are scaled live while pinching, then laid out at the new zoom.
let pinch = null;
const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
stage.addEventListener('touchstart', e => {
  if (e.touches.length !== 2) return;
  const r = box.getBoundingClientRect();
  const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
  pinch = { d: gap(e.touches), z: zoom, scale: 1 };
  box.style.transformOrigin = `${mx - r.left}px ${my - r.top}px`;
  touch = null;
}, { passive: true });
stage.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const z = Math.max(.5, Math.min(3, pinch.z * gap(e.touches) / pinch.d));
  pinch.scale = z / pinch.z;
  box.style.transform = `scale(${pinch.scale})`;
  zoomLbl.textContent = Math.round(z * 100) + '%';
}, { passive: false });
stage.addEventListener('touchend', e => {
  if (!pinch || e.touches.length > 1) return;
  const z = pinch.z * pinch.scale;
  pinch = null;
  box.style.transform = '';
  box.style.transformOrigin = '';
  setZoom(z);
}, { passive: true });

// Swipe to turn pages in the book styles.
let touch = null;
stage.addEventListener('touchstart', e => { touch = mode() === 'scroll' || e.touches.length !== 1 ? null : [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
stage.addEventListener('touchend', e => {
  if (!touch) return;
  const dx = touch[0] - e.changedTouches[0].clientX, dy = touch[1] - e.changedTouches[0].clientY;
  touch = null;
  const d = styleOf() === 'notebook' ? dy : dx;
  if (Math.abs(d) > 60 && Math.abs(d) > Math.abs(styleOf() === 'notebook' ? dx : dy)) d > 0 ? next() : prev();
}, { passive: true });

document.getElementById('pgPrev').onclick = prev;
document.getElementById('pgNext').onclick = next;
document.getElementById('zoomIn').onclick = () => setZoom(zoom + .1);
document.getElementById('zoomOut').onclick = () => setZoom(zoom - .1);
zoomLbl.onclick = () => setZoom(1);
function setView(flow, spread) {
  const at = mode() === 'flow' ? flowPage() : cur;
  docFlow = flow; docSpread = spread;
  pref.set('flow', flow ? '1' : '0'); pref.set('spread', spread ? '1' : '0');
  if (!flow) cur = at;
  keepCaret(layout);
  requestAnimationFrame(() => scrollToPage(at, 'start', 'auto'));
}
document.getElementById('vFlow').onclick = () => setView(true, false);
document.getElementById('vSingle').onclick = () => setView(false, false);
document.getElementById('vSpread').onclick = () => setView(false, true);
// Page size is based on the screen height without the keyboard, so pages don't shrink
// when it opens. Only a width change needs new pages; the keyboard changes just the height.
let resizeT, lastW = innerWidth, fullH = innerHeight;
root.style.setProperty('--app-h', fullH + 'px');
addEventListener('resize', () => {
  if (innerWidth !== lastW) {
    lastW = innerWidth;
    fullH = innerHeight;
    root.style.setProperty('--app-h', fullH + 'px');
    clearTimeout(resizeT);
    resizeT = setTimeout(() => keepCaret(layout), 120);
  } else if (innerHeight > fullH) {
    fullH = innerHeight;
    root.style.setProperty('--app-h', fullH + 'px');
  }
  document.body.classList.toggle('kbd', innerHeight < fullH * .8 && document.activeElement === editor);
});
editor.addEventListener('blur', () => document.body.classList.remove('kbd'));
