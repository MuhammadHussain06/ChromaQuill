// Synonyms (Datamuse) and proofreading (LanguageTool). Both only send text when asked.
const pop = document.getElementById('pop');

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function closePop() { pop.hidden = true; pop.innerHTML = ''; }

function place(anchor) {
  const r = anchor.getBoundingClientRect();
  pop.hidden = false;
  const pw = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + 'px';
  pop.style.top = (r.bottom + 8) + 'px';
}

// Expands a caret or partial selection to the whole word under it.
function wordAt(ta) {
  let { selectionStart: s, selectionEnd: e, value: v } = ta;
  const isW = c => /[\p{L}\p{M}'’-]/u.test(c);
  if (s === e || !v.slice(s, e).trim()) {
    while (s > 0 && isW(v[s - 1])) s--;
    while (e < v.length && isW(v[e])) e++;
  }
  const word = v.slice(s, e).trim().replace(/^['’-]+|['’-]+$/g, '');
  if (!word) return null;
  const off = v.slice(s, e).indexOf(word);
  return { word, start: s + off, end: s + off + word.length };
}

function matchCase(src, w) {
  if (src === src.toUpperCase() && src.length > 1) return w.toUpperCase();
  if (src[0] === src[0].toUpperCase()) return w[0].toUpperCase() + w.slice(1);
  return w;
}

function replaceRange(ta, start, end, text) {
  ta.focus();
  ta.setSelectionRange(start, end);
  // execCommand keeps the browser's undo history; fall back if unsupported.
  if (!document.execCommand('insertText', false, text)) {
    ta.setRangeText(text, start, end, 'end');
  }
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

export async function synonyms(ta, anchor, toast) {
  const hit = wordAt(ta);
  if (!hit) { toast('Put the cursor on a word first'); return; }
  pop.innerHTML = `<h4>Looking up “${esc(hit.word)}”…</h4>`;
  place(anchor);
  try {
    const q = encodeURIComponent(hit.word.toLowerCase());
    const [syn, like] = await Promise.all([
      fetch(`https://api.datamuse.com/words?rel_syn=${q}&max=24`).then(r => r.json()),
      fetch(`https://api.datamuse.com/words?ml=${q}&max=24`).then(r => r.json()),
    ]);
    const seen = new Set();
    const words = [...syn, ...like].map(x => x.word)
      .filter(w => !w.includes(' ') && w !== hit.word.toLowerCase() && !seen.has(w) && seen.add(w))
      .slice(0, 24);
    if (!words.length) { pop.innerHTML = `<h4>No synonyms found for “${esc(hit.word)}”</h4>`; return; }
    pop.innerHTML = `<h4>Instead of “${esc(hit.word)}”</h4><div class="words">${
      words.map(w => `<button data-w="${esc(w)}">${esc(matchCase(hit.word, w))}</button>`).join('')}</div>`;
    pop.querySelectorAll('button').forEach(b => b.onclick = () => {
      replaceRange(ta, hit.start, hit.end, matchCase(hit.word, b.dataset.w));
      closePop();
    });
    place(anchor);
  } catch {
    pop.innerHTML = '<h4>Couldn’t reach the synonym service. Are you online?</h4>';
  }
}

export async function proofread(ta, anchor, toast) {
  const sel = ta.selectionStart !== ta.selectionEnd;
  const base = sel ? ta.selectionStart : 0;
  const text = sel ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : ta.value;
  if (!text.trim()) { toast('Nothing to check yet'); return; }
  if (text.length > 18000) { toast('Select a shorter part to check (under ~18k characters)'); return; }
  pop.innerHTML = `<h4>Checking ${sel ? 'selection' : 'scene'}…</h4>`;
  place(anchor);
  try {
    const body = new URLSearchParams({ text, language: 'auto', preferredVariants: 'en-GB' });
    const res = await fetch('https://api.languagetool.org/v2/check', { method: 'POST', body });
    if (!res.ok) throw new Error(res.status);
    const { matches } = await res.json();
    render(matches);
  } catch {
    pop.innerHTML = '<h4>Couldn’t reach LanguageTool. You may be offline or over the free limit; try again in a minute.</h4>';
  }

  function render(matches) {
    if (!matches.length) { pop.innerHTML = '<h4>No issues found ✓</h4>'; return; }
    // Length change of each applied fix, so later offsets can be shifted.
    const deltas = {};
    const shiftBefore = i => Object.entries(deltas)
      .filter(([j]) => matches[j].offset < matches[i].offset)
      .reduce((a, [, d]) => a + d, 0);
    pop.innerHTML = `<h4>${matches.length} suggestion${matches.length > 1 ? 's' : ''}</h4>` + matches.map((m, i) => {
      const bad = text.substr(m.offset, m.length);
      const reps = m.replacements.slice(0, 4).map(r => `<button data-i="${i}" data-r="${esc(r.value)}">${esc(r.value) || '(remove)'}</button>`).join('');
      return `<div class="issue" data-i="${i}"><q>${esc(bad)}</q> — ${esc(m.message)}<div class="fix">${reps}</div></div>`;
    }).join('');
    const done = new Set();
    pop.querySelectorAll('.fix button').forEach(b => b.onclick = () => {
      const i = +b.dataset.i;
      if (done.has(i)) return;
      const m = matches[i];
      const start = base + m.offset + shiftBefore(i);
      replaceRange(ta, start, start + m.length, b.dataset.r);
      done.add(i);
      deltas[i] = b.dataset.r.length - m.length;
      b.closest('.issue').remove();
      if (!pop.querySelector('.issue')) closePop();
    });
  }
}
