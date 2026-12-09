import { renderRich } from '../render/rich';
import { buildFigureEl, descriptionToFigureSvg, renderCodeFigure } from './figureSvg';

const sansFrontMatter = (md: string) => md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
const NOISE_LINE_RE = /^(?:#{1,4}\s*)?\[?\s*de\s+\d+\s+[àa]\s+\d+\s*\]?\s*$/i;
const FIGURE_LINE_RE = /^\[((?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:\s*([\s\S]+?))\]$/i;
const FIGURE_INLINE_RE = /\[((?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:\s*([^\]]+))\](?!\()/gi;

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
    // 6. Marqueurs [illisible] et [lot non transcrit ...]
    if (text[i] === '[') {
      const rest = text.slice(i);
      const illMatch = rest.match(/^(\[(?:illisible|lot non transcrit[^\]]*)\])/i);
      if (illMatch) {
        flushPlain();
        const mark = document.createElement('mark');
        mark.className = 'md-illisible';
        mark.title = 'Passage à relire ou réparer avec Gemini';
        mark.textContent = illMatch[1];
        frag.append(mark);
        i += illMatch[1].length;
        continue;
      }
      // 7. Lien [texte](https://...)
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

    // 7. Résidu \text{...} hors délimiteurs $...$ (ex: 2\text{ème})
    if (text.startsWith('\\text{', i)) {
      const closeBrace = text.indexOf('}', i + 6);
      if (closeBrace > i + 6) {
        plain += text.slice(i + 6, closeBrace);
        i = closeBrace + 1;
        continue;
      }
    }

    plain += text[i];
    i++;
  }

  flushPlain();
  return frag;
}

export type CoursTocEntry = { id: string; level: number; title: string };

/** Extrait la table des matières d'un cours Markdown (titres # à #### avec les mêmes IDs que renderMarkdownPreview). */
export function extractCoursToc(md: string): CoursTocEntry[] {
  const toc: CoursTocEntry[] = [];
  const lines = sansFrontMatter(md).split(/\r?\n/);
  let inCode = false;
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode || NOISE_LINE_RE.test(t)) continue;
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const title = h[2].replace(/\$\$?([^$]+)\$\$?/g, '$1').replace(/[*_`]/g, '').trim();
      toc.push({ id: `md-sec-${toc.length}`, level: h[1].length, title });
    }
  }
  return toc;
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
  let headingIdx = 0;

  const appendTextWithFigures = (target: HTMLElement, tag: 'p' | 'li', text: string) => {
    const matches = [...text.matchAll(FIGURE_INLINE_RE)];
    if (matches.length === 0) {
      target.append(el(tag, text));
      return;
    }
    if (tag === 'li') {
      const li = document.createElement('li');
      let cursor = 0;
      for (const m of matches) {
        const idx = m.index ?? 0;
        const before = text.slice(cursor, idx).trim();
        if (before) li.append(renderRichMarkdown(`${before} `, errors));
        li.append(buildFigureEl(descriptionToFigureSvg(m[2]), m[1]));
        cursor = idx + m[0].length;
      }
      const tail = text.slice(cursor).trim();
      if (tail) li.append(renderRichMarkdown(tail, errors));
      target.append(li);
      return;
    }
    let cursor = 0;
    for (const m of matches) {
      const idx = m.index ?? 0;
      const before = text.slice(cursor, idx).trim();
      if (before) target.append(el('p', before));
      target.append(buildFigureEl(descriptionToFigureSvg(m[2]), m[1]));
      cursor = idx + m[0].length;
    }
    const tail = text.slice(cursor).trim();
    if (tail) target.append(el('p', tail));
  };

  const flushPara = () => {
    if (!para.length) return;
    appendTextWithFigures(root, 'p', para.join(' '));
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
      appendTextWithFigures(bq, 'p', qPara.join(' '));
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
        appendTextWithFigures(qList, 'li', li[1]);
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

    // Bloc de code ``` (graphe, circuit, schema, svg ou code brut)
    if (trimmed.startsWith('```')) {
      flushAll();
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      idx++;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx++;
      }
      const rawCode = codeLines.join('\n');
      const fig = lang ? renderCodeFigure(lang, rawCode) : null;
      if (fig) {
        root.append(fig);
      } else {
        const pre = document.createElement('pre');
        if (lang) pre.dataset.lang = lang;
        const code = document.createElement('code');
        code.textContent = rawCode;
        pre.append(code);
        root.append(pre);
      }
      continue;
    }

    // Lignes parasites de lots Gemini (« de 15 à 15 », « ## de 23 à 23 », « [de 25 à 25] »)
    if (NOISE_LINE_RE.test(trimmed)) {
      flushAll();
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
      const hEl = el(`h${h[1].length}`, h[2]);
      hEl.id = `md-sec-${headingIdx++}`;
      root.append(hEl);
      continue;
    }

    // Figure / schéma autonome [Figure : ...] ou [Schéma : ...]
    const figMatch = trimmed.match(FIGURE_LINE_RE);
    if (figMatch) {
      flushAll();
      root.append(buildFigureEl(descriptionToFigureSvg(figMatch[2]), figMatch[1]));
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
