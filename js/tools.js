// Synonyms (Datamuse) and proofreading (LanguageTool). Both only send text when asked.
import { plain, rangeAt, replaceRange, textMap, esc } from './editor.js';

const pop = document.getElementById('pop');
const editor = document.getElementById('editor');

export function closePop() { pop.hidden = true; pop.innerHTML = ''; }

function place(anchor) {
  const r = anchor.getBoundingClientRect();
  pop.hidden = false;
  const pw = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + 'px';
  pop.style.top = (r.bottom + 8) + 'px';
}

// The word under the caret (or the selected word) as a DOM range.
function wordRange() {
  const sel = getSelection();
  if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0);
  const node = r.startContainer;
  if (node.nodeType !== 3) return null;
  const isW = c => /[\p{L}\p{M}'’-]/u.test(c);
  const t = node.textContent;
  let s = r.startOffset, e = r.collapsed ? s : (r.endContainer === node ? r.endOffset : t.length);
  if (r.collapsed || !t.slice(s, e).trim()) {
    while (s > 0 && isW(t[s - 1])) s--;
    while (e < t.length && isW(t[e])) e++;
  }
  while (s < e && /['’-]/.test(t[s])) s++;
  while (e > s && /['’-]/.test(t[e - 1])) e--;
  if (s === e) return null;
  const w = document.createRange();
  w.setStart(node, s); w.setEnd(node, e);
  return w;
}

function matchCase(src, w) {
  if (src === src.toUpperCase() && src.length > 1) return w.toUpperCase();
  if (src[0] === src[0].toUpperCase()) return w[0].toUpperCase() + w.slice(1);
  return w;
}

export async function synonyms(anchor, toast) {
  const range = wordRange();
  if (!range) { toast('Put the cursor on a word first'); return; }
  const word = range.toString();
  pop.innerHTML = `<h4>Looking up “${esc(word)}”…</h4>`;
  place(anchor);
  try {
    const q = encodeURIComponent(word.toLowerCase());
    const [syn, like] = await Promise.all([
      fetch(`https://api.datamuse.com/words?rel_syn=${q}&max=24`).then(r => r.json()),
      fetch(`https://api.datamuse.com/words?ml=${q}&max=24`).then(r => r.json()),
    ]);
    const seen = new Set();
    const words = [...syn, ...like].map(x => x.word)
      .filter(w => !w.includes(' ') && w !== word.toLowerCase() && !seen.has(w) && seen.add(w))
      .slice(0, 24);
    if (!words.length) { pop.innerHTML = `<h4>No synonyms found for “${esc(word)}”</h4>`; return; }
    pop.innerHTML = `<h4>Instead of “${esc(word)}”</h4><div class="words">${
      words.map(w => `<button data-w="${esc(w)}">${esc(matchCase(word, w))}</button>`).join('')}</div>`;
    pop.querySelectorAll('button').forEach(b => b.onclick = () => {
      replaceRange(range, matchCase(word, b.dataset.w));
      closePop();
    });
    place(anchor);
  } catch {
    pop.innerHTML = '<h4>Couldn’t reach the synonym service. Are you online?</h4>';
  }
}

export async function proofread(anchor, toast) {
  const text = plain();
  const sel = getSelection();
  let base = 0, chunk = text;
  // With a selection, check only that part, located by its plain-text offsets.
  if (sel.rangeCount && !sel.isCollapsed && editor.contains(sel.anchorNode)) {
    const r = sel.getRangeAt(0), map = textMap();
    const at = (node, off) => {
      const hit = map.find(m => m.node === node);
      return hit ? hit.start + off : null;
    };
    const a = at(r.startContainer, r.startOffset), b = at(r.endContainer, r.endOffset);
    if (a != null && b != null && b > a) { base = a; chunk = text.slice(a, b); }
  }
  if (!chunk.trim()) { toast('Nothing to check yet'); return; }
  if (chunk.length > 18000) { toast('Select a shorter part to check (under ~18k characters)'); return; }
  pop.innerHTML = `<h4>Checking ${chunk !== text ? 'selection' : 'scene'}…</h4>`;
  place(anchor);
  let matches;
  try {
    const body = new URLSearchParams({ text: chunk, language: 'auto', preferredVariants: 'en-GB' });
    const res = await fetch('https://api.languagetool.org/v2/check', { method: 'POST', body });
    if (!res.ok) throw new Error(res.status);
    ({ matches } = await res.json());
  } catch {
    pop.innerHTML = '<h4>Couldn’t reach LanguageTool. You may be offline or over the free limit; try again in a minute.</h4>';
    return;
  }
  if (!matches.length) { pop.innerHTML = '<h4>No issues found ✓</h4>'; return; }

  // Length change of each applied fix, so later offsets can be shifted.
  const deltas = {};
  const shift = i => Object.entries(deltas).filter(([j]) => matches[j].offset < matches[i].offset).reduce((a, [, d]) => a + d, 0);
  pop.innerHTML = `<h4>${matches.length} suggestion${matches.length > 1 ? 's' : ''}</h4>` + matches.map((m, i) => {
    const bad = chunk.substr(m.offset, m.length);
    const reps = m.replacements.slice(0, 4).map(r => `<button data-i="${i}" data-r="${esc(r.value)}">${esc(r.value) || '(remove)'}</button>`).join('');
    return `<div class="issue"><q>${esc(bad)}</q> — ${esc(m.message)}<div class="fix">${reps}</div></div>`;
  }).join('');
  pop.querySelectorAll('.fix button').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, m = matches[i];
    const start = base + m.offset + shift(i);
    const r = rangeAt(start, start + m.length);
    if (r) replaceRange(r, b.dataset.r);
    deltas[i] = b.dataset.r.length - m.length;
    b.closest('.issue').remove();
    if (!pop.querySelector('.issue')) closePop();
  });
}
