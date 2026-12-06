import { renderRich } from '../render/rich';

const sansFrontMatter = (md: string) => md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');

const CALLOUT_PREFIXES: { kind: string; re: RegExp }[] = [
  { kind: 'definition', re: /^(?:\[!(?:definition|def)\]|definition\b)/i },
  { kind: 'theoreme', re: /^(?:theoreme|proposition|lemme|corollaire)\b/i },
  { kind: 'propriete', re: /^(?:propriete|proprietes)\b/i },
  { kind: 'methode', re: /^(?:methode|demonstration|preuve|algorithme)\b/i },
  { kind: 'exemple', re: /^(?:exemple|exercice|application|\[!tip\])/i },
  { kind: 'piege', re: /^(?:piege|attention|erreur|\[!(?:warning|caution|important)\])/i },
  { kind: 'remarque', re: /^(?:remarque|note|rappel|\[!note\])/i },
];

function detectCallout(lines: string[]): string | null {
  const first = (lines[0] ?? '')
    .trim()
    .replace(/^[*_`\s]+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  for (const c of CALLOUT_PREFIXES) {
    if (c.re.test(first)) return c.kind;
  }
  return null;
}

/** Trouve la position de fermeture d'une balise inline (** ou *) en sautant le code et les formules $...$ / $$...$$. */
function findInlineClose(text: string, from: number, delim: string): number {
  let i = from;
  while (i < text.length) {
    if (text.startsWith('$$', i)) {
      const end = text.indexOf('$$', i + 2);
      i = end === -1 ? i + 2 : end + 2;
      continue;
    }
    if (text[i] === '$' && text[i - 1] !== '\\') {
      const end = text.indexOf('$', i + 1);
      i = end === -1 ? i + 1 : end + 1;
      continue;
    }
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      i = end === -1 ? i + 1 : end + 1;
      continue;
    }
    if (text.startsWith(delim, i)) {
      // Pour '*', éviter de fermer sur '**' sauf si delim === '**'
      if (delim === '*' && text.startsWith('**', i)) {
        i += 2;
        continue;
      }
      return i;
    }
    i++;
  }
  return -1;
}

/**
 * Analyse inline sécurisée : les formules $...$ et $$...$$ sont rendues par KaTeX via renderRich() sans altération ;
 * le Markdown inline (**gras**, *italique*, `code`, [lien](https://...)) est construit en nœuds DOM sans innerHTML.
 */
export function renderRichMarkdown(text: string, errors: string[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  let i = 0;
  let plain = '';

  const flushPlain = () => {
    if (plain) {
      frag.append(plain);
      plain = '';
    }
  };

  while (i < text.length) {
    // 1. Formule bloc $$...$$
    if (text.startsWith('$$', i)) {
      const end = text.indexOf('$$', i + 2);
      if (end > i + 2) {
        flushPlain();
        frag.append(renderRich(text.slice(i, end + 2), errors));
        i = end + 2;
        continue;
      }
    }
    // 2. Formule inline $...$
    if (text[i] === '$' && (i === 0 || text[i - 1] !== '\\')) {
      let end = i + 1;
      while (end < text.length && (text[end] !== '$' || text[end - 1] === '\\')) end++;
      if (end < text.length && end > i + 1) {
        flushPlain();
        frag.append(renderRich(text.slice(i, end + 1), errors));
        i = end + 1;
        continue;
      }
    }
    // 3. Code inline `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flushPlain();
        const code = document.createElement('code');
        code.textContent = text.slice(i + 1, end);
        frag.append(code);
        i = end + 1;
        continue;
      }
    }
    // 4. Gras **...**
    if (text.startsWith('**', i)) {
      const end = findInlineClose(text, i + 2, '**');
      if (end > i + 2) {
        flushPlain();
        const strong = document.createElement('strong');
        strong.append(renderRichMarkdown(text.slice(i + 2, end), errors));
        frag.append(strong);
        i = end + 2;
        continue;
      }
    }
    // 5. Italique *...*
    if (text[i] === '*' && !text.startsWith('**', i)) {
      const end = findInlineClose(text, i + 1, '*');
      if (end > i + 1) {
        flushPlain();
        const em = document.createElement('em');
        em.append(renderRichMarkdown(text.slice(i + 1, end), errors));
        frag.append(em);
        i = end + 1;
        continue;
      }
    }
    // 6. Lien [texte](https://...)
    if (text[i] === '[') {
      const closeLabel = text.indexOf(']', i + 1);
      if (closeLabel > i + 1 && text[closeLabel + 1] === '(') {
        const closeUrl = text.indexOf(')', closeLabel + 2);
        if (closeUrl > closeLabel + 2) {
          const label = text.slice(i + 1, closeLabel);
          const url = text.slice(closeLabel + 2, closeUrl).trim();
          if (/^https?:\/\//i.test(url)) {
            flushPlain();
            const a = document.createElement('a');
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.append(renderRichMarkdown(label, errors));
            frag.append(a);
            i = closeUrl + 1;
            continue;
          }
        }
      }
    }

    plain += text[i];
    i++;
  }

  flushPlain();
  return frag;
}

const isTableSep = (line: string) => /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?:\s*:?-{3,}:?\s*\|?)?\s*$/.test(line);
const splitTableRow = (line: string): string[] =>
  line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/**
 * Aperçu enrichi d'un cours Markdown : titres (# à ####), paragraphes, gras/italique/code/liens,
 * blocs de code, tableaux, listes ordonnées et à puces, citations/encadrés pédagogiques,
 * repères de page (`<!-- page N -->`), filets horizontaux et formules KaTeX ($...$ et $$...$$).
 * Tout texte est inséré comme nœud texte DOM (jamais innerHTML).
 */
export function renderMarkdownPreview(root: HTMLElement, md: string): { katexErrors: string[] } {
  const errors: string[] = [];
  root.innerHTML = '';

  const el = (tag: string, text?: string, cls?: string): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.append(renderRichMarkdown(text, errors));
    return e;
  };

  const lines = sansFrontMatter(md).split(/\r?\n/);
  let para: string[] = [];
  let list: HTMLUListElement | HTMLOListElement | null = null;
  let quoteLines: string[] = [];

  const flushPara = () => {
    if (!para.length) return;
    root.append(el('p', para.join(' ')));
    para = [];
  };

  const flushQuote = () => {
    if (!quoteLines.length) return;
    const bq = document.createElement('blockquote');
    const kind = detectCallout(quoteLines);
    if (kind) bq.dataset.callout = kind;

    let qPara: string[] = [];
    let qList: HTMLUListElement | null = null;
    const flushQPara = () => {
      if (!qPara.length) return;
      bq.append(el('p', qPara.join(' ')));
      qPara = [];
    };
    for (const ql of quoteLines) {
      const li = ql.match(/^\s*[-*]\s+(.*)$/);
      if (li) {
        flushQPara();
        if (!qList) {
          qList = document.createElement('ul');
          bq.append(qList);
        }
        qList.append(el('li', li[1]));
      } else if (!ql.trim()) {
        flushQPara();
        qList = null;
      } else {
        qList = null;
        qPara.push(ql.trim());
      }
    }
    flushQPara();
    root.append(bq);
    quoteLines = [];
  };

  const flushAll = () => {
    flushPara();
    flushQuote();
    list = null;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const trimmed = line.trim();

    // Bloc de code ```
    if (trimmed.startsWith('```')) {
      flushAll();
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      idx++;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx++;
      }
      const pre = document.createElement('pre');
      if (lang) pre.dataset.lang = lang;
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.append(code);
      root.append(pre);
      continue;
    }

    // Bloc math $$ ... $$ sur plusieurs lignes
    if (trimmed.startsWith('$$') && (trimmed === '$$' || !trimmed.slice(2).includes('$$'))) {
      flushAll();
      const mathLines = [line];
      idx++;
      while (idx < lines.length) {
        mathLines.push(lines[idx]);
        if (lines[idx].includes('$$')) break;
        idx++;
      }
      const box = document.createElement('div');
      box.className = 'md-math-block';
      box.append(renderRich(mathLines.join('\n'), errors));
      root.append(box);
      continue;
    }

    // Repère de page <!-- page N -->
    const page = line.match(/^<!--\s*page\s+(\d+)\s*-->\s*$/);
    if (page) {
      flushAll();
      const d = document.createElement('div');
      d.className = 'page-marker';
      d.textContent = `Page ${page[1]}`;
      root.append(d);
      continue;
    }

    // Filet horizontal
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(trimmed)) {
      flushAll();
      root.append(document.createElement('hr'));
      continue;
    }

    // Titres # à ####
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushAll();
      root.append(el(`h${h[1].length}`, h[2]));
      continue;
    }

    // Citation > ... (lignes consécutives groupées)
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      flushPara();
      list = null;
      quoteLines.push(q[1]);
      continue;
    }
    flushQuote();

    // Tableau Markdown
    if (line.includes('|') && idx + 1 < lines.length && isTableSep(lines[idx + 1])) {
      flushAll();
      const headers = splitTableRow(line);
      idx += 2;
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const headTr = document.createElement('tr');
      headers.forEach((cell) => headTr.append(el('th', cell)));
      thead.append(headTr);
      table.append(thead);

      const tbody = document.createElement('tbody');
      while (idx < lines.length && lines[idx].includes('|') && lines[idx].trim()) {
        const tr = document.createElement('tr');
        const cells = splitTableRow(lines[idx]);
        headers.forEach((_, c) => tr.append(el('td', cells[c] ?? '')));
        tbody.append(tr);
        idx++;
      }
      idx--; // réajustement boucle for
      table.append(tbody);
      const wrap = document.createElement('div');
      wrap.className = 'md-table-wrap';
      wrap.append(table);
      root.append(wrap);
      continue;
    }

    // Liste à puces
    const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
    if (ulMatch) {
      flushPara();
      if (!list || list.tagName !== 'UL') {
        list = document.createElement('ul');
        root.append(list);
      }
      list.append(el('li', ulMatch[1]));
      continue;
    }

    // Liste numérotée
    const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    if (olMatch) {
      flushPara();
      if (!list || list.tagName !== 'OL') {
        list = document.createElement('ol');
        root.append(list);
      }
      list.append(el('li', olMatch[1]));
      continue;
    }

    if (!trimmed) {
      flushAll();
      continue;
    }

    list = null;
    para.push(trimmed);
  }

  flushAll();
  return { katexErrors: errors };
}
