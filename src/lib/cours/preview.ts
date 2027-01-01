import { renderRich } from '../render/rich';
import { getCodeLanguageLabel, highlightCodeInto } from './codeHighlight';
import { parseFigureBlock, type FigureActionPayload } from './figureBlocks';
import { buildDualFigureEl, buildFigureEl, descriptionToFigureSvg, renderCodeFigure, type FigureRenderContext } from './figureSvg';
import { COLON_BLOCK_CLOSE_RE, FIGURE_BLOCK_OPEN_RE, SPOILER_BLOCK_OPEN_RE, looksLikeCoursMarkdown, unwrapMarkdownFence } from './checks';
import { isWikipediaFriendlyMatiere, splitTextWithWikipediaLinks } from './wikipedia';

const sansFrontMatter = (md: string) => md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
const NOISE_LINE_RE = /^(?:#{1,4}\s*)?\[?\s*de\s+\d+\s+[àa]\s+\d+\s*\]?\s*$/i;
const FIGURE_LINE_RE = /^\[((?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:\s*([\s\S]+?))\]$/i;
const BARE_FIGURE_RE = /^\[((?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)(?:\s+[^\]:]+)?)\]$/i;
const MARGIN_NOTE_RE = /^\[Note(?:\s+en\s+marge)?\s*:\s*([\s\S]+?)\]$/i;
const FIGURE_INLINE_RE = /\[((?:Figure|Sch[eé]ma|Graphe|Courbe|Diagramme|Circuit)\s*:\s*([^\]]+))\](?!\()/gi;
const PAGE_COMMENT_RE = /^<!--\s*page\s+(\d+)\s*-->\s*$/;

const isStructuralMdLine = (trimmed: string): boolean =>
  !trimmed ||
  /^#{1,6}\s/.test(trimmed) ||
  /^(?:---+|\*\*\*+|___+)\s*$/.test(trimmed) ||
  /^>\s?/.test(trimmed) ||
  /^\s*[-*]\s+/.test(trimmed) ||
  /^\s*\d+\.\s+/.test(trimmed) ||
  trimmed.startsWith('```') ||
  trimmed.startsWith('$$') ||
  trimmed.includes('|') ||
  (trimmed.startsWith('[') && trimmed.endsWith(']'));

/**
 * Supprime les repères `<!-- page N -->` pour l'export PDF en recollant les phrases coupées
 * par un changement de page du document scanné.
 */
export function mergePdfScanPageBreaks(md: string): string {
  const lines = unwrapMarkdownFence(md).split('\n');
  const out: string[] = [];
  let inCode = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      out.push(line);
      continue;
    }
    if (inCode) {
      out.push(line);
      continue;
    }

    if (PAGE_COMMENT_RE.test(trimmed)) {
      // Cherche la dernière ligne non vide déjà émise
      let prevIdx = out.length - 1;
      while (prevIdx >= 0 && !out[prevIdx].trim()) prevIdx--;
      // Cherche la prochaine ligne non vide qui n'est pas un autre marqueur de page
      let nextIdx = i + 1;
      while (
        nextIdx < lines.length &&
        (!lines[nextIdx].trim() || PAGE_COMMENT_RE.test(lines[nextIdx].trim()))
      ) {
        nextIdx++;
      }

      if (prevIdx >= 0 && nextIdx < lines.length) {
        const prev = out[prevIdx].trimEnd();
        const next = lines[nextIdx].trimStart();
        const prevIsProse = !isStructuralMdLine(prev.trim());
        const nextIsProse = !isStructuralMdLine(next.trim());
        const endsSentence = /[.!?…:»"]\s*['")»]*$/.test(prev);
        const startsContinuation = /^[a-zàâäéèêëîïôöùûüç0-9,;)($«"'\-]/.test(next);

        if (prevIsProse && nextIsProse && !endsSentence && startsContinuation) {
          out.length = prevIdx + 1;
          const hyphenWord = /[a-zàâäéèêëîïôöùûüç]-$/i.test(prev) && /^[a-zàâäéèêëîïôöùûüç]/i.test(next);
          out[prevIdx] = hyphenWord ? `${prev.slice(0, -1)}${next}` : `${prev} ${next}`;
          i = nextIdx;
          continue;
        }
      }
      continue;
    }

    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Extrait le titre naturel d'un cours (frontmatter chapitre en priorité, puis # H1, puis fallback). */
export function extractCoursTitle(md: string, fallback?: string): string {
  const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fm?.[1]) {
    const ch = fm[1].match(/^chapitre\s*:\s*(.+)$/m);
    if (ch?.[1]) {
      const val = ch[1].trim().replace(/^["']|["']$/g, '').trim();
      if (val) return val;
    }
  }
  const body = sansFrontMatter(md);
  const h1 = unwrapMarkdownFence(body).match(/^\s*#\s+(.+)$/m);
  if (h1?.[1]) {
    const clean = h1[1].replace(/\$\$?([^$]+)\$\$?/g, '$1').replace(/[*_`]/g, '').trim();
    if (clean) return clean;
  }
  return fallback?.trim() || 'Cours Séquentia';
}

const CALLOUT_PREFIXES: { kind: string; re: RegExp }[] = [
  { kind: 'definition', re: /^(?:\[!(?:definition|def)\]|definition\b)/i },
  { kind: 'theoreme', re: /^(?:theoreme|proposition|lemme|corollaire)\b/i },
  { kind: 'propriete', re: /^(?:propriete|proprietes)\b/i },
  { kind: 'demonstration', re: /^(?:demonstration|demo|preuve)\b/i },
  { kind: 'methode', re: /^(?:methode|algorithme)\b/i },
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

const MASKABLE_PATTERNS: { kind: string; label: string; re: RegExp }[] = [
  { kind: 'demonstration', label: 'Démonstration', re: /^(?:demonstration|demo\b)/i },
  { kind: 'preuve', label: 'Preuve', re: /^preuve\b/i },
  { kind: 'corrige', label: 'Corrigé', re: /^(?:corrige|correction)\b/i },
  { kind: 'solution', label: 'Solution', re: /^solution\b/i },
  { kind: 'reponse', label: 'Réponse', re: /^reponse\b/i },
  { kind: 'indication', label: 'Indication', re: /^indication\b/i },
  { kind: 'piege', label: 'Piège', re: /^(?:piege|attention)\b/i },
];

/** Détecte si un bloc en citation contient une preuve/démonstration/corrigé masquable en mode Tapotement. */
export function detectMaskableLabel(firstLine: string): { kind: string; label: string } | null {
  const clean = firstLine
    .trim()
    .replace(/^[*_`\s]+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  for (const p of MASKABLE_PATTERNS) {
    if (p.re.test(clean)) return { kind: p.kind, label: p.label };
  }
  return null;
}

/** Ouvre ou referme instantanément tous les blocs masquables rendus dans un conteneur. */
export function setAllSpoilersOpen(root: HTMLElement | null, open: boolean): number {
  if (!root) return 0;
  const items = root.querySelectorAll<HTMLDetailsElement>('details.md-spoiler');
  items.forEach((d) => { d.open = open; });
  return items.length;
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

export type WikiLinkContext = {
  allowWiki: boolean;
  seenSlugs: Set<string>;
  onLink?: () => void;
};

function makeWikiAnchor(label: string, url: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.className = 'wiki-link';
  a.title = `Lire l’article Wikipédia : ${label}`;
  return a;
}

/**
 * Analyse inline sécurisée : les formules $...$ et $$...$$ sont rendues par KaTeX via renderRich() sans altération ;
 * le Markdown inline (**gras**, *italique*, `code`, [lien](https://...)) est construit en nœuds DOM sans innerHTML.
 */
export function renderRichMarkdown(text: string, errors: string[], wiki?: WikiLinkContext): DocumentFragment {
  const frag = document.createDocumentFragment();
  let i = 0;
  let plain = '';

  const flushPlain = () => {
    if (!plain) return;
    if (wiki?.allowWiki) {
      for (const seg of splitTextWithWikipediaLinks(plain, wiki.seenSlugs)) {
        if (seg.kind === 'text') {
          frag.append(seg.value);
        } else {
          const a = makeWikiAnchor(seg.label, seg.url);
          a.textContent = seg.label;
          frag.append(a);
          wiki.onLink?.();
        }
      }
    } else {
      frag.append(plain);
    }
    plain = '';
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
        strong.append(renderRichMarkdown(text.slice(i + 2, end), errors, wiki));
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
        em.append(renderRichMarkdown(text.slice(i + 1, end), errors, wiki));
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
            const isWiki = /^https?:\/\/[a-z-]+\.wikipedia\.org\/wiki\//i.test(url);
            const a = isWiki ? makeWikiAnchor(label, url) : document.createElement('a');
            if (!isWiki) {
              a.href = url;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
            } else {
              wiki?.onLink?.();
            }
            a.append(renderRichMarkdown(label, errors, wiki ? { ...wiki, allowWiki: false } : undefined));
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
  const lines = sansFrontMatter(unwrapMarkdownFence(md)).split(/\r?\n/);
  let inCode = false;
  let inFigure = false;
  for (const line of lines) {
    const t = line.trim();
    if (!inCode && FIGURE_BLOCK_OPEN_RE.test(t)) {
      inFigure = true;
      continue;
    }
    if (inFigure) {
      if (COLON_BLOCK_CLOSE_RE.test(t)) inFigure = false;
      continue;
    }
    if (t.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode || NOISE_LINE_RE.test(t)) continue;
    const h = line.trim().match(/^(#{1,4})\s+(.*)$/);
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

export type RenderMarkdownPreviewOptions = {
  wikipediaLinks?: boolean;
  matiere?: string;
  hidePageMarkers?: boolean;
  /** Force l'affichage ou le masquage des boutons d'action sur les schémas. */
  interactiveFigures?: boolean;
  /** Active le mode Masque / Tapotement (démonstrations, preuves, corrigés, solutions, réponses, pièges). */
  maskMode?: boolean;
  /** État initial des blocs masquables (false = masqués par défaut). */
  maskDefaultOpen?: boolean;
  /** Mode export PDF « Entraînement vierge » : remplace le contenu masqué par un espace à rédiger. */
  maskForPrint?: boolean;
  /** Active les boutons d'action sur les schémas (générer SVG / découper l'original). */
  onFigureAction?: (action: FigureActionPayload) => void;
  /** Indique si les pages PDF / photos source sont disponibles pour le découpage. */
  hasSource?: boolean;
  /** Clé du schéma en cours de génération via Gemini. */
  generatingFigureKey?: string | null;
};

const PROOF_TRANSITION_RE =
  /^(?:En\s+effet\b|Par\s+l['’]absurde\b|Ainsi\b|Ou\s+bien\b|Sinon\b|D['’]une\s+part\b|D['’]autre\s+part\b|De\s+plus\b|De\s+m[eê]me\b|Par\s+cons[eé]quent\b|On\s+en\s+d[eé]duit\b|Ceci\s+contredit\b|Donc\b|Initialisation\b|H[eé]r[eé]dit[eé]\b|Conclusion\b|Analyse\b|Synth[eè]se\b|Sens\s+[⇒⇐=<>]|1er\s+cas\b|2e\s+cas\b|Cas\s+\d)/i;

const ABBREV_END_RE = /(?:^|\s)(?:M|Mme|Mr|cf|ex|etc|fig|p|resp|env|approx|nb|n|vol|ch|chap|prop|def|th|rem|cor)\.\s*$/i;

/**
 * Découpe non destructivement un long paragraphe unique de démonstration / exemple / méthode
 * en sous-paragraphes courts et lisibles (ne coupe jamais dans `$...$`, `$$...$$`, `` `...` `` ni `(...)`).
 */
export function splitDenseCalloutParagraph(
  rawText: string,
  kind: string | null,
): { label: string | null; paragraphs: string[] } {
  const text = rawText.trim();
  const minLen = kind === 'demonstration' || kind === 'exemple' || kind === 'methode' ? 210 : 340;
  if (!kind || !['demonstration', 'exemple', 'methode', 'remarque', 'piege'].includes(kind) || text.length < minLen) {
    return { label: null, paragraphs: [text] };
  }

  let label: string | null = null;
  let body = text;
  const labelMatch = text.match(/^(\*\*(?:[^*]{2,48}?)\*\*\.?(?:\s*[:.]\s*|\s+))(.*)$/);
  if (labelMatch && labelMatch[2].trim().length >= 80) {
    label = labelMatch[1].trim().replace(/\s*:\s*$/, ' :');
    body = labelMatch[2].trim();
  }

  const sentences: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let i = 0;
  while (i < body.length) {
    if (body.startsWith('$$', i)) {
      const end = body.indexOf('$$', i + 2);
      i = end === -1 ? body.length : end + 2;
      continue;
    }
    if (body[i] === '$' && body[i - 1] !== '\\') {
      const end = body.indexOf('$', i + 1);
      i = end === -1 ? body.length : end + 1;
      continue;
    }
    if (body[i] === '`') {
      const end = body.indexOf('`', i + 1);
      i = end === -1 ? body.length : end + 1;
      continue;
    }
    if (body[i] === '(') parenDepth++;
    else if (body[i] === ')' && parenDepth > 0) parenDepth--;

    if (parenDepth === 0 && (body[i] === '.' || body[i] === '!' || body[i] === '?')) {
      const next = body[i + 1];
      if (next === ' ' || next === '\u00A0') {
        const upToHere = body.slice(start, i + 1);
        let j = i + 1;
        while (j < body.length && (body[j] === ' ' || body[j] === '\u00A0')) j++;
        const after = body[j];
        const isSentenceStart = Boolean(after && (/[A-ZÉÈÊÀÂÎÏÔÙÛÇ«$0-9]/.test(after)));
        if (isSentenceStart && !ABBREV_END_RE.test(upToHere + ' ')) {
          sentences.push(body.slice(start, i + 1).trim());
          start = j;
          i = j;
          continue;
        }
      }
    }
    i++;
  }
  const tail = body.slice(start).trim();
  if (tail) sentences.push(tail);

  if (sentences.length <= 1) {
    return { label, paragraphs: [body] };
  }

  const paragraphs: string[] = [];
  let buf = '';
  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const s = sentences[sIdx];
    const remaining = sentences.slice(sIdx).join(' ').length;
    if (!buf) {
      buf = s;
      continue;
    }
    const isTransition = PROOF_TRANSITION_RE.test(s);
    const shouldBreak =
      (isTransition && buf.length >= 75 && remaining >= 40) ||
      (buf.length >= 250 && remaining >= 45);
    if (shouldBreak) {
      paragraphs.push(buf);
      buf = s;
    } else {
      buf = `${buf} ${s}`;
    }
  }
  if (buf) paragraphs.push(buf);

  return { label, paragraphs };
}

/**
 * Aperçu enrichi d'un cours Markdown : titres (# à ####), paragraphes, gras/italique/code/liens,
 * blocs de code, tableaux, listes ordonnées et à puces, citations/encadrés pédagogiques,
 * blocs masquables (tapotement), repères de page (`<!-- page N -->`), filets horizontaux et formules KaTeX ($...$ et $$...$$).
 * Tout texte est inséré comme nœud texte DOM (jamais innerHTML).
 */
export function renderMarkdownPreview(
  root: HTMLElement,
  md: string,
  opts?: RenderMarkdownPreviewOptions,
): { katexErrors: string[]; wikiLinkCount: number; maskableCount: number } {
  const errors: string[] = [];
  let maskableCount = 0;
  root.innerHTML = '';

  const hidePageMarkers = opts?.hidePageMarkers ?? true;
  // Filet : un cours encore enveloppé dans une fence markdown se rend comme Markdown, pas en <pre> brut.
  const unwrappedMd = unwrapMarkdownFence(md);
  const effectiveMd = hidePageMarkers ? mergePdfScanPageBreaks(unwrappedMd) : unwrappedMd;
  const allowWiki = opts?.wikipediaLinks ?? isWikipediaFriendlyMatiere(opts?.matiere);
  const seenSlugs = new Set<string>();
  for (const m of effectiveMd.matchAll(/https?:\/\/[a-z-]+\.wikipedia\.org\/wiki\/([^\s)]+)/gi)) {
    try { seenSlugs.add(decodeURIComponent(m[1])); } catch { seenSlugs.add(m[1]); }
    seenSlugs.add(m[1]);
  }
  let wikiLinkCount = 0;
  const bodyWiki: WikiLinkContext = { allowWiki, seenSlugs, onLink: () => { wikiLinkCount++; } };
  const plainWiki: WikiLinkContext = { allowWiki: false, seenSlugs, onLink: () => { wikiLinkCount++; } };

  const el = (tag: string, text?: string, cls?: string, heading = false): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.append(renderRichMarkdown(text, errors, heading ? plainWiki : bodyWiki));
    return e;
  };

  const lines = sansFrontMatter(effectiveMd).split(/\r?\n/);
  let para: string[] = [];
  let list: HTMLUListElement | HTMLOListElement | null = null;
  let quoteLines: string[] = [];
  let headingIdx = 0;
  let figureBlockIdx = 0;
  let lastSvgSig: string | null = null;
  const figSignature = (figEl: HTMLElement): string | null => {
    const svgEl = figEl.querySelector('svg');
    if (!svgEl) return null;
    const raw = (svgEl.outerHTML || '').replace(/\s+/g, '');
    return raw.length >= 24 ? raw : null;
  };
  const appendFigureDedup = (figEl: HTMLElement) => {
    const sig = figSignature(figEl);
    if (sig && sig === lastSvgSig) return;
    lastSvgSig = sig;
    root.append(figEl);
  };
  const figCtx: FigureRenderContext = {
    interactive: opts?.interactiveFigures ?? (!opts?.maskForPrint && Boolean(opts?.onFigureAction || opts?.hidePageMarkers === false)),
    interactiveGraphs: opts?.interactiveFigures === false ? false : !opts?.maskForPrint,
    onFigureAction: opts?.onFigureAction,
    hasSource: opts?.hasSource,
    generatingKey: opts?.generatingFigureKey,
  };

  const appendTextWithFigures = (target: HTMLElement, tag: 'p' | 'li', text: string, className?: string) => {
    const matches = [...text.matchAll(FIGURE_INLINE_RE)];
    if (matches.length === 0) {
      target.append(el(tag, text, className));
      return;
    }
    if (tag === 'li') {
      const li = document.createElement('li');
      let cursor = 0;
      for (const m of matches) {
        const idx = m.index ?? 0;
        const before = text.slice(cursor, idx).trim();
        if (before) li.append(renderRichMarkdown(`${before} `, errors, bodyWiki));
        li.append(buildFigureEl(descriptionToFigureSvg(m[2]), m[1], { rawKind: 'placeholder', desc: m[2], ctx: figCtx }));
        cursor = idx + m[0].length;
      }
      const tail = text.slice(cursor).trim();
      if (tail) li.append(renderRichMarkdown(tail, errors, bodyWiki));
      target.append(li);
      return;
    }
    let cursor = 0;
    for (const m of matches) {
      const idx = m.index ?? 0;
      const before = text.slice(cursor, idx).trim();
      if (before) target.append(el('p', before));
      target.append(buildFigureEl(descriptionToFigureSvg(m[2]), m[1], { rawKind: 'placeholder', desc: m[2], ctx: figCtx }));
      cursor = idx + m[0].length;
    }
    const tail = text.slice(cursor).trim();
    if (tail) target.append(el('p', tail));
  };

  const flushPara = () => {
    if (!para.length) return;
    lastSvgSig = null;
    appendTextWithFigures(root, 'p', para.join(' '));
    para = [];
  };

  const appendMaskedBlock = (kind: string, label: string, contentEl: HTMLElement) => {
    maskableCount += 1;
    if (opts?.maskForPrint) {
      const box = document.createElement('div');
      box.className = 'md-blank-exercise-space';
      box.dataset.maskKind = kind;
      const head = document.createElement('div');
      head.className = 'md-blank-space-label';
      head.textContent = `${label} — espace d’entraînement vierge`;
      box.append(head);
      root.append(box);
      return;
    }
    const details = document.createElement('details');
    details.className = 'md-spoiler';
    details.dataset.maskKind = kind;
    details.open = Boolean(opts?.maskDefaultOpen);
    const summary = document.createElement('summary');
    summary.className = 'md-spoiler-summary';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'md-spoiler-title';
    titleSpan.textContent = label;
    const hintSpan = document.createElement('span');
    hintSpan.className = 'md-spoiler-hint';
    hintSpan.textContent = 'Toucher pour révéler / masquer';
    summary.append(titleSpan, hintSpan);
    const body = document.createElement('div');
    body.className = 'md-spoiler-body';
    body.append(contentEl);
    details.append(summary, body);
    root.append(details);
  };

  const flushQuote = () => {
    if (!quoteLines.length) return;
    lastSvgSig = null;
    const bq = document.createElement('blockquote');
    const kind = detectCallout(quoteLines);
    if (kind) bq.dataset.callout = kind;

    const hasBlankBreak = quoteLines.some((l) => !l.trim());
    const hasList = quoteLines.some((l) => /^\s*[-*]\s+/.test(l));

    let qPara: string[] = [];
    let qList: HTMLUListElement | null = null;
    const flushQPara = () => {
      if (!qPara.length) return;
      const joined = qPara.join(' ');
      if (!hasBlankBreak && !hasList) {
        const split = splitDenseCalloutParagraph(joined, kind);
        if (split.label || split.paragraphs.length > 1) {
          if (split.label) {
            appendTextWithFigures(bq, 'p', split.label, 'md-callout-label');
          }
          for (const para of split.paragraphs) {
            appendTextWithFigures(bq, 'p', para);
          }
          bq.classList.add('is-aerated');
          qPara = [];
          return;
        }
      }
      appendTextWithFigures(bq, 'p', joined);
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

    const maskInfo = detectMaskableLabel(quoteLines[0] ?? '');
    if (maskInfo && (opts?.maskMode || opts?.maskForPrint)) {
      appendMaskedBlock(maskInfo.kind, maskInfo.label, bq);
    } else {
      if (maskInfo) maskableCount += 1;
      root.append(bq);
    }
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

    // Bloc explicite :::spoiler Titre ... ::: ou :::masque Titre ... ::: (3-4 deux-points tolérés)
    const spoilerStart = trimmed.match(SPOILER_BLOCK_OPEN_RE);
    if (spoilerStart) {
      flushAll();
      const label = spoilerStart[2].trim() || 'Démonstration / Corrigé';
      const innerLines: string[] = [];
      idx++;
      while (idx < lines.length && !COLON_BLOCK_CLOSE_RE.test(lines[idx].trim())) {
        innerLines.push(lines[idx]);
        idx++;
      }
      const inner = document.createElement('div');
      const innerRes = renderMarkdownPreview(inner, innerLines.join('\n'), {
        ...opts,
        maskMode: false,
        maskForPrint: false,
      });
      errors.push(...innerRes.katexErrors);
      wikiLinkCount += innerRes.wikiLinkCount;
      appendMaskedBlock('spoiler', label, inner);
      continue;
    }

    // Bloc figure double choix (schéma original découpé ↔ SVG généré) :::figure ... :::
    // Tolérant : ::::figure, ::: figure, légende sur la même ligne.
    const figureStart = trimmed.match(FIGURE_BLOCK_OPEN_RE);
    if (figureStart) {
      flushAll();
      const innerLines: string[] = [];
      idx++;
      while (idx < lines.length && !COLON_BLOCK_CLOSE_RE.test(lines[idx].trim())) {
        innerLines.push(lines[idx]);
        idx++;
      }
      const parsed = parseFigureBlock(innerLines);
      if (!parsed.caption && figureStart[1].trim()) parsed.caption = figureStart[1].trim();
      appendFigureDedup(buildDualFigureEl(parsed, figureBlockIdx++, figCtx));
      continue;
    }

    // ::: orphelin ou conteneur inconnu (:::note…) : ligne ignorée, le contenu se rend normalement.
    if (COLON_BLOCK_CLOSE_RE.test(trimmed) || /^:{3,4}\s*[A-Za-zÀ-ÿ]/.test(trimmed)) {
      flushAll();
      continue;
    }

    // Bloc de code ``` (graphe, circuit, schema, svg ou code brut)
    if (trimmed.startsWith('```')) {
      flushAll();
      const ticks = trimmed.match(/^`+/)?.[0].length ?? 3;
      const info = trimmed.slice(ticks).trim();
      const inlineMatch = info.match(/^([a-zA-Zéèêà_-]+)?([\s\S]*)$/);
      const lang = (inlineMatch?.[1] ?? '').trim();
      let rest = (inlineMatch?.[2] ?? '').trim();
      let rawCode = '';
      if (rest.endsWith('```') && rest.length > 3) {
        rawCode = rest.slice(0, -3).trim();
      } else {
        const codeLines: string[] = rest ? [rest] : [];
        idx++;
        while (idx < lines.length) {
          const t = lines[idx].trim();
          // Fermeture : fence nue d'au moins autant de backticks que l'ouverture.
          if (/^`{3,}\s*$/.test(t) && t.length >= ticks) break;
          codeLines.push(lines[idx]);
          idx++;
        }
        rawCode = codeLines.join('\n');
      }
      const fig = renderCodeFigure(lang, rawCode, figCtx);
      // Filet : un bloc sans langage de programmation dont le contenu ressemble à un cours
      // (formules + listes/titres/:::) se rend comme Markdown, jamais en <pre> brut.
      const PROGRAMMING_LANGS = new Set([
        'python', 'py', 'javascript', 'js', 'typescript', 'ts', 'tsx', 'jsx', 'java', 'c', 'cpp', 'csharp', 'cs',
        'sql', 'bash', 'sh', 'shell', 'zsh', 'html', 'css', 'json', 'xml', 'yaml', 'yml', 'toml', 'rust', 'go',
        'php', 'ruby', 'r', 'matlab', 'octave', 'scilab', 'ocaml', 'haskell', 'lua', 'perl', 'swift', 'kotlin',
      ]);
      if (!fig && !PROGRAMMING_LANGS.has(lang.toLowerCase()) && looksLikeCoursMarkdown(rawCode)) {
        const insertAt = Math.min(idx + 1, lines.length);
        lines.splice(insertAt, 0, ...rawCode.split('\n'));
        idx = insertAt - 1;
        continue;
      }
      if (fig) {
        appendFigureDedup(fig);
      } else {
        lastSvgSig = null;
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        const highlightedLang = highlightCodeInto(code, lang, rawCode);
        if (highlightedLang) {
          pre.dataset.lang = highlightedLang;
          pre.dataset.langLabel = getCodeLanguageLabel(highlightedLang);
        } else if (lang) {
          pre.dataset.lang = lang;
        }
        pre.append(code);
        root.append(pre);
      }
      continue;
    }

    // Bloc <svg ...>...</svg> autonome écrit sans barrières ```svg (ou fragment orphelin jusqu'à </svg>)
    const looksLikeOrphanSvg =
      /^<(?:line|rect|circle|ellipse|path|polygon|polyline|g|defs|text)\b/i.test(trimmed) &&
      lines.slice(idx, Math.min(lines.length, idx + 60)).some((l) => /<\/svg>/i.test(l));
    if (/^<svg\b/i.test(trimmed) || looksLikeOrphanSvg) {
      flushAll();
      const svgLines = [line];
      if (!/<\/svg>/i.test(trimmed)) {
        idx++;
        while (idx < lines.length) {
          svgLines.push(lines[idx]);
          if (/<\/svg>/i.test(lines[idx])) break;
          idx++;
        }
      }
      const rawSvg = svgLines.join('\n').trim();
      const fig = renderCodeFigure('svg', rawSvg, figCtx);
      if (fig) {
        appendFigureDedup(fig);
      } else {
        lastSvgSig = null;
        const pre = document.createElement('pre');
        pre.dataset.lang = 'svg';
        const code = document.createElement('code');
        code.textContent = rawSvg;
        pre.append(code);
        root.append(pre);
      }
      continue;
    }

    // Tableau HTML simple <table>...</table> converti en nœuds DOM sûrs (jamais innerHTML)
    if (/^<table\b/i.test(trimmed)) {
      flushAll();
      const htmlLines = [line];
      if (!/<\/table>/i.test(trimmed)) {
        idx++;
        while (idx < lines.length) {
          htmlLines.push(lines[idx]);
          if (/<\/table>/i.test(lines[idx])) break;
          idx++;
        }
      }
      const htmlBlock = htmlLines.join('\n');
      let parsedTable: HTMLTableElement | null = null;
      if (typeof DOMParser !== 'undefined') {
        const doc = new DOMParser().parseFromString(htmlBlock, 'text/html');
        parsedTable = doc.querySelector('table');
      }
      if (parsedTable) {
        const table = document.createElement('table');
        const appendCellContent = (dst: HTMLElement, src: Element) => {
          for (const node of [...src.childNodes]) {
            if (node.nodeType === 3) {
              if (node.nodeValue) dst.append(renderRichMarkdown(node.nodeValue, errors, bodyWiki));
            } else if (node.nodeType === 1) {
              const tag = (node as Element).tagName.toLowerCase();
              if (tag === 'strong' || tag === 'b') {
                const strong = document.createElement('strong');
                appendCellContent(strong, node as Element);
                dst.append(strong);
              } else if (tag === 'em' || tag === 'i') {
                const em = document.createElement('em');
                appendCellContent(em, node as Element);
                dst.append(em);
              } else if (tag === 'code') {
                const code = document.createElement('code');
                code.textContent = node.textContent ?? '';
                dst.append(code);
              } else if (tag === 'br') {
                dst.append(document.createElement('br'));
              } else {
                appendCellContent(dst, node as Element);
              }
            }
          }
        };
        const rows = [...parsedTable.querySelectorAll('tr')];
        if (rows.length) {
          const tbody = document.createElement('tbody');
          for (const trSrc of rows) {
            const tr = document.createElement('tr');
            for (const cellSrc of [...trSrc.children]) {
              const cTag = cellSrc.tagName.toLowerCase();
              if (cTag !== 'td' && cTag !== 'th') continue;
              const cell = document.createElement(cTag);
              appendCellContent(cell, cellSrc);
              tr.append(cell);
            }
            tbody.append(tr);
          }
          table.append(tbody);
          const wrap = document.createElement('div');
          wrap.className = 'md-table-wrap';
          wrap.append(table);
          root.append(wrap);
          continue;
        }
      }
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = htmlBlock;
      pre.append(code);
      root.append(pre);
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

    // Repère de page <!-- page N --> (masqué par défaut sauf si hidePageMarkers: false)
    const page = line.match(PAGE_COMMENT_RE);
    if (page) {
      if (hidePageMarkers) continue;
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
      lastSvgSig = null;
      root.append(document.createElement('hr'));
      continue;
    }

    // Titres # à ####
    const h = line.trim().match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushAll();
      lastSvgSig = null;
      const hEl = el(`h${h[1].length}`, h[2], undefined, true);
      hEl.id = `md-sec-${headingIdx++}`;
      root.append(hEl);
      continue;
    }

    // Note éditoriale en marge [Note en marge : ...] ou [Note : ...]
    const marginMatch = trimmed.match(MARGIN_NOTE_RE);
    if (marginMatch) {
      flushAll();
      lastSvgSig = null;
      const aside = document.createElement('aside');
      aside.className = 'md-margin-note';
      const label = document.createElement('span');
      label.className = 'md-margin-note-label';
      label.textContent = 'Note · ';
      aside.append(label, renderRichMarkdown(marginMatch[1].trim(), errors, bodyWiki));
      root.append(aside);
      continue;
    }

    // Figure / schéma autonome [Figure : ...] ou [Schéma ...]
    const figMatch = trimmed.match(FIGURE_LINE_RE);
    if (figMatch) {
      flushAll();
      lastSvgSig = null;
      root.append(buildFigureEl(descriptionToFigureSvg(figMatch[2]), figMatch[1], { rawKind: 'placeholder', desc: figMatch[2], ctx: figCtx }));
      continue;
    }
    const bareFigMatch = trimmed.match(BARE_FIGURE_RE);
    if (bareFigMatch) {
      flushAll();
      lastSvgSig = null;
      root.append(buildFigureEl(descriptionToFigureSvg(bareFigMatch[1]), bareFigMatch[1], { rawKind: 'placeholder', desc: bareFigMatch[1], ctx: figCtx }));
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
      lastSvgSig = null;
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
      lastSvgSig = null;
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
      lastSvgSig = null;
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
  return { katexErrors: errors, wikiLinkCount, maskableCount };
}
