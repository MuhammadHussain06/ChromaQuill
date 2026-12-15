// Converts between the editor's HTML and Markdown for import and export.
import { sanitize, esc } from './editor.js';

const HEAD = { H1: '# ', H2: '## ', H3: '### ', H4: '#### ' };

function inline(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { out += n.textContent.replace(/([*_~`\\])/g, '\\$1'); continue; }
    if (n.nodeType !== 1) continue;
    const t = inline(n);
    switch (n.tagName) {
      case 'B': out += t.trim() ? `**${t}**` : t; break;
      case 'I': out += t.trim() ? `*${t}*` : t; break;
      case 'S': out += t.trim() ? `~~${t}~~` : t; break;
      case 'U': out += `<u>${t}</u>`; break;
      case 'BR': out += '  \n'; break;
      default: out += t;
    }
  }
  return out;
}

export function htmlToMd(html) {
  const root = new DOMParser().parseFromString(`<body>${sanitize(html)}</body>`, 'text/html').body;
  const blocks = [];
  for (const b of root.children) {
    if (b.tagName === 'UL' || b.tagName === 'OL') {
      blocks.push([...b.children].map((li, i) => (b.tagName === 'UL' ? '- ' : `${i + 1}. `) + inline(li).trim()).join('\n'));
    } else {
      const text = inline(b).replace(/ {2}\n$/, '').trim();
      if (!text) continue;
      blocks.push((HEAD[b.tagName] || '') + text);
    }
  }
  return blocks.join('\n\n') + '\n';
}

export function inlineMd(s) {
  return esc(s)
    .replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, '<u>$1</u>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/__(.+?)__/g, '<b>$1</b>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/(^|[^\\*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
    .replace(/(^|\W)_(?!\s)(.+?)_(?=\W|$)/g, '$1<i>$2</i>')
    .replace(/\\([*_~`\\])/g, '$1');
}

export function mdToHtml(md) {
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) { close(); out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); }
    else if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (list !== want) { close(); out.push(`<${want}>`); list = want; }
      out.push(`<li>${inlineMd((ul || ol)[1])}</li>`);
    } else if (!line.trim()) { close(); }
    else { close(); out.push(`<p>${inlineMd(line)}</p>`); }
  }
  close();
  return sanitize(out.join(''));
}

// Reads an optional front-matter title (--- title: X ---).
export function splitFrontMatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n*/);
  if (!m) return { title: null, body: md };
  const t = m[1].match(/^title:\s*(.+)$/m);
  return { title: t ? t[1].trim().replace(/^["']|["']$/g, '') : null, body: md.slice(m[0].length) };
}
