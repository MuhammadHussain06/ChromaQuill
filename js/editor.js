// Rich-text editing on a contenteditable element, limited to the formatting Chroma Quill supports.
import { STYLE_TAGS } from './presets.js';
import { mdToHtml, inlineMd } from './md.js';

const editor = document.getElementById('editor');
const TAG_STYLE = Object.fromEntries(Object.entries(STYLE_TAGS).map(([k, v]) => [v, k]));
const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI']);
const INLINE = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', BR: 'br' };
const ALIGNS = new Set(['left', 'center', 'right', 'justify']);

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* unsupported */ }
try { document.execCommand('styleWithCSS', false, false); } catch { /* unsupported */ }

// Keeps only supported blocks and inline formatting; everything else becomes plain text.
export function sanitize(html) {
  const src = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
  const out = document.createElement('div');

  function copyInline(node, into) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { into.append(n.textContent.replace(/\s*\n\s*/g, ' ')); continue; }
      if (n.nodeType !== 1) continue;
      const tag = INLINE[n.tagName];
      if (tag === 'br') { into.append(document.createElement('br')); continue; }
      if (BLOCKS.has(n.tagName) || n.tagName === 'DIV') { copyInline(n, into); continue; }
      if (tag) { const el = document.createElement(tag); copyInline(n, el); if (el.childNodes.length) into.append(el); }
      else copyInline(n, into);
    }
  }
  function block(tag, from) {
    const el = document.createElement(tag);
    const a = (from.style?.textAlign || from.getAttribute?.('align') || '').toLowerCase();
    if (ALIGNS.has(a)) el.style.textAlign = a;
    return el;
  }
  function walk(node) {
    let loose = null;
    const flush = () => { if (loose) { if (!loose.childNodes.length) loose.append(document.createElement('br')); out.append(loose); loose = null; } };
    for (const n of node.childNodes) {
      const t = n.nodeType === 1 ? n.tagName : null;
      if (t === 'UL' || t === 'OL') {
        flush();
        const list = document.createElement(t.toLowerCase());
        for (const li of n.querySelectorAll(':scope > li')) {
          const item = block('li', li); copyInline(li, item);
          if (!item.childNodes.length) item.append(document.createElement('br'));
          list.append(item);
        }
        if (list.children.length) out.append(list);
      } else if (t && /^(P|H[1-6]|LI|BLOCKQUOTE|PRE)$/.test(t)) {
        flush();
        const tag = /^H[1-6]$/.test(t) ? 'h' + Math.min(4, +t[1]) : 'p';
        const el = block(tag, n); copyInline(n, el);
        if (!el.childNodes.length) el.append(document.createElement('br'));
        out.append(el);
      } else if (t === 'DIV' || t === 'SECTION' || t === 'ARTICLE') {
        flush(); walk(n);
      } else if (t === 'BR' && loose) {
        flush();
      } else if (n.nodeType === 3 && !n.textContent.trim() && !loose) {
        continue;
      } else {
        loose ||= document.createElement('p');
        const wrap = document.createElement('span');
        wrap.append(n.cloneNode(true));
        copyInline(wrap, loose);
      }
    }
    flush();
  }
  walk(src);
  if (!out.children.length) out.innerHTML = '<p><br></p>';
  return out.innerHTML;
}

export function textToHtml(text) {
  return (text || '').split('\n').map(l => l ? `<p>${esc(l)}</p>` : '<p><br></p>').join('') || '<p><br></p>';
}

export function setHTML(html) {
  editor.innerHTML = sanitize(html || '<p><br></p>');
}
export const getHTML = () => sanitize(editor.innerHTML);

// Plain text with one line per block, used for word counts, proofreading and search.
export function plain(root = editor) {
  const lines = [];
  for (const b of root.querySelectorAll('p,h1,h2,h3,h4,li')) lines.push(b.innerText ?? b.textContent);
  return lines.join('\n');
}

export function isEmpty() {
  return !editor.textContent.trim() && editor.querySelectorAll('p,h1,h2,h3,h4,li').length <= 1;
}

/* ---------- formatting ---------- */

const restore = () => {
  if (document.activeElement !== editor) editor.focus({ preventScroll: true });
};

export function command(cmd) {
  restore();
  document.execCommand(cmd, false, null);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

export function setBlock(style) {
  restore();
  document.execCommand('formatBlock', false, '<' + STYLE_TAGS[style] + '>');
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function currentBlock() {
  const sel = getSelection();
  if (!sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
  let n = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
  while (n && n !== editor && !/^(P|H1|H2|H3|H4|LI)$/.test(n.tagName)) n = n.parentElement;
  return n && n !== editor ? n : null;
}

// Which paragraph style and inline formats are under the caret, for highlighting the toolbar.
export function state() {
  const b = currentBlock();
  const st = b ? (TAG_STYLE[b.tagName.toLowerCase()] || 'normal') : null;
  const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
  return {
    style: st,
    bold: q('bold'), italic: q('italic'), underline: q('underline'), strikeThrough: q('strikeThrough'),
    insertUnorderedList: q('insertUnorderedList'), insertOrderedList: q('insertOrderedList'),
    align: b ? (b.style.textAlign || '') : '',
  };
}

editor.addEventListener('keydown', e => {
  if (e.ctrlKey && e.altKey) {
    const map = { 0: 'normal', 1: 'h1', 2: 'h2', 3: 'h3', t: 'title', T: 'title' };
    if (e.key in map) { e.preventDefault(); setBlock(map[e.key]); }
  }
});

// Paste keeps supported formatting only.
const MD = /\*\*[^*\n]+\*\*|(^|[\s(])\*[^*\s][^*\n]*\*|~~[^~\n]+~~|^#{1,4}\s/m;

editor.addEventListener('paste', e => {
  e.preventDefault();
  const html = e.clipboardData.getData('text/html');
  const text = e.clipboardData.getData('text/plain');
  if (html) document.execCommand('insertHTML', false, sanitize(html));
  else if (MD.test(text)) {
    // Plain text written in Markdown keeps its formatting; one line stays inline.
    const one = !/\n/.test(text.trim()) && !/^\s*(#{1,4}\s|[-*+]\s|\d+[.)]\s)/.test(text);
    document.execCommand('insertHTML', false, one ? sanitize(inlineMd(text.trim())) : mdToHtml(text));
  } else document.execCommand('insertText', false, text);
  tidyPaste();
});

// insertHTML copies the surrounding computed size and background onto pasted inline text.
function tidyPaste() {
  for (const el of editor.querySelectorAll('span[style], b[style], i[style], u[style], s[style]')) {
    el.style.removeProperty('font-size');
    el.style.removeProperty('background-color');
    if (!el.getAttribute('style').trim()) el.removeAttribute('style');
    if (el.tagName === 'SPAN' && !el.attributes.length) el.replaceWith(...el.childNodes);
  }
}

// Copy and cut put clean formatting and plain text on the clipboard, without the
// page-layout spacing the editor uses internally.
function copySelection(e) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !editor.contains(sel.anchorNode)) return false;
  const box = document.createElement('div');
  box.append(sel.getRangeAt(0).cloneContents());
  const hasBlocks = box.querySelector('p,h1,h2,h3,h4,li');
  e.clipboardData.setData('text/html', sanitize(box.innerHTML));
  e.clipboardData.setData('text/plain', hasBlocks ? plain(box) : box.textContent);
  e.preventDefault();
  return true;
}
editor.addEventListener('copy', copySelection);
editor.addEventListener('cut', e => {
  if (!copySelection(e)) return;
  document.execCommand('delete');
});

// Never leave the editor without a paragraph to type into.
editor.addEventListener('input', () => {
  if (!editor.firstElementChild) editor.innerHTML = '<p><br></p>';
});

/* ---------- mapping plain-text offsets to the DOM ---------- */

// Text nodes in reading order with their offsets in plain().
export function textMap(root = editor) {
  const map = [];
  let pos = 0, first = true;
  for (const b of root.querySelectorAll('p,h1,h2,h3,h4,li')) {
    if (!first) pos += 1;
    first = false;
    const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) { map.push({ node: n, start: pos }); pos += n.length; }
  }
  return map;
}

export function rangeAt(start, end) {
  const map = textMap();
  const find = off => {
    for (let i = map.length - 1; i >= 0; i--) if (map[i].start <= off) return [map[i].node, Math.min(off - map[i].start, map[i].node.length)];
    return map[0] ? [map[0].node, 0] : null;
  };
  const a = find(start), b = find(end);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(...a); r.setEnd(...b);
  return r;
}

export function replaceRange(range, text) {
  editor.focus({ preventScroll: true });
  const sel = getSelection();
  sel.removeAllRanges(); sel.addRange(range);
  document.execCommand('insertText', false, text);
}

// Node path from root, so a spot in a page copy maps to the same spot in the editor.
export function pathTo(root, node) {
  const path = [];
  while (node && node !== root) {
    const p = node.parentNode;
    if (!p) return null;
    path.unshift([...p.childNodes].indexOf(node));
    node = p;
  }
  return node === root ? path : null;
}
export function nodeAt(root, path) {
  let n = root;
  for (const i of path) { n = n?.childNodes[i]; if (!n) return null; }
  return n;
}
