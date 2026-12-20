import { MATIERE_OPTIONS } from '../classification';
import { extractCoursTitle, renderMarkdownPreview } from '../cours/preview';
import { getSettings, type CoursPdfStyle } from '../storage/settings';
import { buildPdfFromPngs, blobIsBlank, verifyPdf, type PdfReport } from './pdfBuild';
import { ensureFontsReady } from '../render/fontsReady';
import { exportPng, isLikelyBlank } from './png';

export const COURS_A4_W = 794;
export const COURS_A4_H = 1123;
const PAD_X = 60;
const HEAD_H = 34;
const FOOT_H = 30;
const PAD_TOP = 46;
const PAD_BOTTOM = 40;
const MAX_BODY_H = COURS_A4_H - PAD_TOP - HEAD_H - PAD_BOTTOM - FOOT_H;
const MIN_SPLIT_BLOCK_PX = 42;

export type ResolvedCoursPdfTheme = 'serif' | 'sans' | 'hybride';

const SERIF_MATIERES = new Set([
  'philosophie',
  'philo',
  'histoire',
  'anglais',
  'lettres',
  'francais',
  'français',
  'langues',
  'espagnol',
  'allemand',
  'culture',
  'autre',
]);

/** Détermine le thème typographique du PDF selon la préférence utilisateur et la matière. */
export function resolveCoursPdfTheme(matiere?: string, pref?: CoursPdfStyle): ResolvedCoursPdfTheme {
  if (pref === 'serif' || pref === 'sans' || pref === 'hybride') return pref;
  const key = (matiere ?? '').trim().toLowerCase();
  return SERIF_MATIERES.has(key) ? 'serif' : 'sans';
}

function matiereHeaderLabel(matiere?: string): string {
  const key = (matiere ?? '').trim().toLowerCase();
  if (!key) return '';
  const found = MATIERE_OPTIONS.find((m) => m.value === key);
  return found ? found.label : matiere!.trim();
}

export type CoursPageShell = {
  page: HTMLDivElement;
  head: HTMLDivElement;
  body: HTMLDivElement;
  flow: HTMLDivElement;
  footer: HTMLDivElement;
};

export function makeCoursPdfPageShell(o: {
  title: string;
  matiere?: string;
  pageIndex: number;
  theme: ResolvedCoursPdfTheme;
}): CoursPageShell {
  const page = document.createElement('div');
  page.className = `cours-pdf-page${o.pageIndex === 0 ? ' is-first-page' : ''}`;
  page.dataset.pdfTheme = o.theme;
  page.lang = 'fr';
  page.style.width = `${COURS_A4_W}px`;
  page.style.height = `${COURS_A4_H}px`;

  const head = document.createElement('div');
  head.className = 'cours-pdf-head';
  const mat = matiereHeaderLabel(o.matiere);
  head.textContent = [mat, o.title].filter(Boolean).join(' · ') || 'Cours';

  const body = document.createElement('div');
  body.className = 'cours-pdf-body';

  const flow = document.createElement('div');
  flow.className = 'cours-pdf-flow md-preview';
  body.appendChild(flow);

  const footer = document.createElement('div');
  footer.className = 'cours-pdf-foot';
  footer.textContent = `${o.title} · Page ${o.pageIndex + 1}`;

  page.append(head, body, footer);
  return { page, head, body, flow, footer };
}

function measureHeight(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const cs = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  const mt = cs ? parseFloat(cs.marginTop) || 0 : 0;
  const mb = cs ? parseFloat(cs.marginBottom) || 0 : 0;
  return (rect.height || el.offsetHeight || 24) + mt + mb;
}

type InlineToken = {
  node: Node;
  sentenceEnd: boolean;
  clauseEnd: boolean;
};

function tokenizeParagraph(p: HTMLParagraphElement): InlineToken[] {
  const tokens: InlineToken[] = [];
  for (const child of [...p.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      const txt = child.textContent ?? '';
      const chunks = txt.match(/\s*\S+\s*/g);
      if (!chunks) {
        if (txt) tokens.push({ node: document.createTextNode(txt), sentenceEnd: false, clauseEnd: false });
        continue;
      }
      for (const chunk of chunks) {
        const trimmed = chunk.trimEnd();
        const sentenceEnd = /[.!?…»]['")»]*$/.test(trimmed);
        const clauseEnd = sentenceEnd || /[,;:)\]]$/.test(trimmed);
        tokens.push({ node: document.createTextNode(chunk), sentenceEnd, clauseEnd });
      }
    } else {
      const txt = (child.textContent ?? '').trimEnd();
      const sentenceEnd = /[.!?…»]['")»]*$/.test(txt);
      const clauseEnd = sentenceEnd || /[,;:)\]]$/.test(txt);
      tokens.push({ node: child.cloneNode(true), sentenceEnd, clauseEnd });
    }
  }
  return tokens;
}

function buildParagraphSlice(tokens: InlineToken[], trimStart: boolean, trimEnd: boolean): HTMLParagraphElement {
  const p = document.createElement('p');
  for (let i = 0; i < tokens.length; i++) {
    const clone = tokens[i].node.cloneNode(true);
    if (clone.nodeType === Node.TEXT_NODE) {
      let t = clone.textContent ?? '';
      if (trimStart && i === 0) t = t.replace(/^\s+/, '');
      if (trimEnd && i === tokens.length - 1) t = t.replace(/\s+$/, '');
      clone.textContent = t;
    }
    if (clone.nodeType !== Node.TEXT_NODE || (clone.textContent ?? '').length > 0) {
      p.appendChild(clone);
    }
  }
  return p;
}

/**
 * Découpe un paragraphe trop grand pour le bas de page sans orpheline ni veuve (< 2 lignes),
 * en privilégiant les fins de phrases avant les coupures entre mots.
 */
function splitParagraphToFit(
  p: HTMLParagraphElement,
  current: CoursPageShell,
  bodyOverflows: (sh: CoursPageShell) => boolean,
  bodyLimit: (sh: CoursPageShell) => number,
  flowHeight: (sh: CoursPageShell) => number,
): { head: HTMLParagraphElement; tail: HTMLParagraphElement } | null {
  const remaining = bodyLimit(current) - flowHeight(current);
  if (remaining < MIN_SPLIT_BLOCK_PX + 10) return null;

  const tokens = tokenizeParagraph(p);
  if (tokens.length < 10) return null;

  const fitsCount = (count: number): boolean => {
    const testEl = buildParagraphSlice(tokens.slice(0, count), true, true);
    current.flow.appendChild(testEl);
    const ok = !bodyOverflows(current);
    const h = measureHeight(testEl);
    testEl.remove();
    return ok && h >= MIN_SPLIT_BLOCK_PX;
  };

  // Borne haute par dichotomie sur le nombre de jetons qui tiennent dans la page courante
  let lo = 1;
  let hi = tokens.length - 1;
  let maxFit = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const testEl = buildParagraphSlice(tokens.slice(0, mid), true, true);
    current.flow.appendChild(testEl);
    const over = bodyOverflows(current);
    testEl.remove();
    if (!over) {
      maxFit = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (maxFit < 4 || maxFit >= tokens.length - 3) return null;

  // 1. Cherche la dernière fin de phrase qui tient et laisse au moins ~2 lignes en bas et en haut
  let cut = -1;
  for (let k = maxFit; k >= 4; k--) {
    if (tokens[k - 1].sentenceEnd && fitsCount(k)) {
      cut = k;
      break;
    }
  }
  // 2. Sinon une coupure de proposition (virgule / point-virgule) si l'espace restant est conséquent
  if (cut === -1 && remaining >= 64) {
    for (let k = maxFit; k >= 4; k--) {
      if (tokens[k - 1].clauseEnd && fitsCount(k)) {
        cut = k;
        break;
      }
    }
  }
  // 3. Sinon coupure mot à mot si le bloc fait vraiment perdre beaucoup de place (> 76 px)
  if (cut === -1 && remaining >= 76 && fitsCount(maxFit)) {
    cut = maxFit;
  }
  if (cut === -1) return null;

  const head = buildParagraphSlice(tokens.slice(0, cut), true, true);
  const tail = buildParagraphSlice(tokens.slice(cut), true, true);

  // Vérifie que la queue fait aussi au moins ~2 lignes pour éviter une veuve d'une ligne
  current.flow.appendChild(tail);
  const tailH = measureHeight(tail);
  tail.remove();
  if (tailH < MIN_SPLIT_BLOCK_PX - 6) return null;

  // Si on coupe au milieu d'une phrase, conserve la justification de la dernière ligne en mode serif
  const endsSentence = tokens[cut - 1].sentenceEnd;
  if (!endsSentence) head.classList.add('is-split-head');
  tail.classList.add('is-split-tail');
  return { head, tail };
}

/**
 * Pagine les blocs HTML d'un cours Markdown rendu sur des feuilles A4 successives,
 * partagé entre l'export PDF final et l'aperçu de contrôle IA.
 */
export function paginateCoursNodes(
  nodes: HTMLElement[],
  pagesWrap: HTMLElement,
  opts: { title: string; matiere?: string; theme: ResolvedCoursPdfTheme },
): CoursPageShell[] {
  const shells: CoursPageShell[] = [];
  const newPage = () => {
    const sh = makeCoursPdfPageShell({
      title: opts.title,
      matiere: opts.matiere,
      pageIndex: shells.length,
      theme: opts.theme,
    });
    shells.push(sh);
    pagesWrap.appendChild(sh.page);
    return sh;
  };

  let current = newPage();
  const bodyLimit = (sh: CoursPageShell) => sh.body.clientHeight || MAX_BODY_H;
  const flowHeight = (sh: CoursPageShell) => sh.flow.scrollHeight || sh.flow.getBoundingClientRect().height || 0;
  const bodyOverflows = (sh: CoursPageShell) => flowHeight(sh) > bodyLimit(sh) + 2;

  const appendBlock = (node: HTMLElement, idx: number): void => {
    const h = measureHeight(node);
    const isHeading = /^H[1-4]$/.test(node.tagName);

    // Solidarité des titres avec le bloc suivant (et deux titres consécutifs)
    if (isHeading && current.flow.children.length > 0) {
      let nextH = idx + 1 < nodes.length ? Math.min(measureHeight(nodes[idx + 1]), 96) : 0;
      if (idx + 1 < nodes.length && /^H[1-4]$/.test(nodes[idx + 1].tagName) && idx + 2 < nodes.length) {
        nextH += Math.min(measureHeight(nodes[idx + 2]), 72);
      }
      if (flowHeight(current) + h + nextH > bodyLimit(current)) {
        current = newPage();
      }
    }

    const cloned = node.cloneNode(true) as HTMLElement;
    current.flow.appendChild(cloned);
    if (!bodyOverflows(current)) return;

    // 1. Paragraphe trop haut : tentative de découpe phrastique propre
    if (cloned.tagName === 'P' && current.flow.children.length > 1) {
      cloned.remove();
      const split = splitParagraphToFit(cloned as HTMLParagraphElement, current, bodyOverflows, bodyLimit, flowHeight);
      if (split) {
        current.flow.appendChild(split.head);
        current = newPage();
        // Le reliquat peut lui-même dépasser une page entière très dense : récursion maîtrisée
        current.flow.appendChild(split.tail);
        if (!bodyOverflows(current)) return;
        let rem: HTMLParagraphElement | null = split.tail;
        while (rem && bodyOverflows(current)) {
          rem.remove();
          const nextSplit = splitParagraphToFit(rem, current, bodyOverflows, bodyLimit, flowHeight);
          if (!nextSplit) {
            current.flow.appendChild(rem);
            break;
          }
          current.flow.appendChild(nextSplit.head);
          current = newPage();
          current.flow.appendChild(nextSplit.tail);
          rem = nextSplit.tail;
        }
        return;
      }
      current = newPage();
      current.flow.appendChild(cloned);
    } else if (cloned.tagName === 'BLOCKQUOTE' && cloned.children.length >= 2) {
      // 2. Encadré pédagogique multi-paragraphes : si petit, passe entier sur la page suivante ; sinon se découpe
      const fitsFreshPage = h <= bodyLimit(current);
      if (current.flow.children.length > 1 && fitsFreshPage && bodyLimit(current) - flowHeight(current) < 150) {
        cloned.remove();
        current = newPage();
        current.flow.appendChild(cloned);
        return;
      }
      cloned.remove();
      const inner = [...cloned.children] as HTMLElement[];
      let activeQuote = document.createElement('blockquote');
      if (cloned.dataset.callout) activeQuote.dataset.callout = cloned.dataset.callout;
      current.flow.appendChild(activeQuote);

      for (const child of inner) {
        activeQuote.appendChild(child);
        if (bodyOverflows(current)) {
          if (activeQuote.children.length > 1) {
            child.remove();
            activeQuote.classList.add('is-split-head');
            current = newPage();
            activeQuote = document.createElement('blockquote');
            if (cloned.dataset.callout) activeQuote.dataset.callout = cloned.dataset.callout;
            activeQuote.classList.add('is-split-tail');
            activeQuote.appendChild(child);
            current.flow.appendChild(activeQuote);
          } else if (current.flow.children.length > 1) {
            activeQuote.remove();
            current = newPage();
            current.flow.appendChild(activeQuote);
          }
        }
      }
      if (activeQuote.children.length === 0) activeQuote.remove();
      return;
    } else if (current.flow.children.length > 1) {
      cloned.remove();
      current = newPage();
      current.flow.appendChild(cloned);
    }

    // 3. Liste à puces ou numérotée dépassant une page : découpe par élément <li>
    if (bodyOverflows(current) && (cloned.tagName === 'UL' || cloned.tagName === 'OL')) {
      const items = [...cloned.children] as HTMLElement[];
      let activeList: HTMLElement = cloned;
      let nextStart = cloned.tagName === 'OL' ? Number((cloned as HTMLOListElement).start || 1) : 1;
      activeList.replaceChildren();
      for (const li of items) {
        activeList.appendChild(li);
        if (bodyOverflows(current) && activeList.children.length > 1) {
          li.remove();
          current = newPage();
          activeList = document.createElement(cloned.tagName.toLowerCase());
          if (cloned.tagName === 'OL') {
            (activeList as HTMLOListElement).start = nextStart;
          }
          activeList.appendChild(li);
          current.flow.appendChild(activeList);
        }
        nextStart++;
      }
    }
  };

  for (let i = 0; i < nodes.length; i++) {
    appendBlock(nodes[i], i);
  }

  // Supprime une éventuelle page totalement vide en fin de document
  for (let i = shells.length - 1; i > 0; i--) {
    if (shells[i].flow.children.length === 0) {
      shells[i].page.remove();
      shells.pop();
    } else {
      break;
    }
  }

  return shells;
}

/**
 * Paginates un cours Markdown rendu (KaTeX, encadrés, tableaux, schémas) sur des feuilles A4
 * hors écran, les capture en haute netteté et assemble un PDF vérifié.
 */
export async function exportCoursPdf(o: {
  title: string;
  matiere?: string;
  md: string;
  pdfStyle?: CoursPdfStyle;
  annotationMode?: 'standard' | 'cornell' | 'espaces' | 'double';
  paper?: 'blanc' | 'pointille' | 'quadrille';
  maskForPrint?: boolean;
}): Promise<{ bytes?: Uint8Array; report: PdfReport }> {
  const s = getSettings();
  const naturalTitle = extractCoursTitle(o.md, o.title);
  const theme = resolveCoursPdfTheme(o.matiere, o.pdfStyle ?? s.coursPdfStyle);
  const annotationMode = o.annotationMode ?? s.coursPdfAnnotationMode ?? 'standard';
  const paper = o.paper ?? s.coursPdfPaper ?? 'blanc';
  const maskForPrint = o.maskForPrint ?? Boolean(s.coursPdfMaskMode);

  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:max-content';

  const measureShell = makeCoursPdfPageShell({ title: naturalTitle, matiere: o.matiere, pageIndex: 0, theme });
  const measureBox = measureShell.flow;
  const contentW = annotationMode === 'cornell' || annotationMode === 'double'
    ? Math.round((COURS_A4_W - PAD_X * 2) * 0.65)
    : COURS_A4_W - PAD_X * 2;
  measureBox.style.width = `${contentW}px`;
  host.appendChild(measureShell.page);
  document.body.appendChild(host);

  try {
    renderMarkdownPreview(measureBox, o.md, {
      matiere: o.matiere,
      hidePageMarkers: true,
      wikipediaLinks: false,
      maskForPrint,
    });
    await ensureFontsReady();

    const nodes = [...measureBox.children] as HTMLElement[];
    if (nodes.length === 0) {
      return {
        report: { ok: false, pages: 0, expected: 1, bytes: 0, problems: ['Le cours est vide.'], blankPages: [1] },
      };
    }

    const pagesWrap = document.createElement('div');
    pagesWrap.className = 'cours-pdf-stage';
    host.appendChild(pagesWrap);

    const shells = paginateCoursNodes(nodes, pagesWrap, {
      title: naturalTitle,
      matiere: o.matiere,
      theme,
    });

    const total = shells.length;
    shells.forEach((sh, idx) => {
      sh.body.classList.add('pdf-cours-doc');
      sh.body.dataset.annotation = annotationMode;
      sh.body.dataset.paper = paper;
      sh.footer.textContent = `${naturalTitle} · Page ${idx + 1} / ${total}`;
    });

    const pageEls = shells.map((sh) => sh.page);
    const blobs = await exportPng(pageEls, 2);
    const blankPages: number[] = [];
    for (const [i, b] of blobs.entries()) {
      if (isLikelyBlank(b) || (await blobIsBlank(b))) blankPages.push(i + 1);
    }
    if (blankPages.length) {
      return {
        report: {
          ok: false,
          pages: 0,
          expected: pageEls.length,
          bytes: 0,
          problems: [`Page${blankPages.length > 1 ? 's' : ''} vide${blankPages.length > 1 ? 's' : ''} : ${blankPages.join(', ')}`],
          blankPages,
        },
      };
    }

    const pngs = await Promise.all(blobs.map(async (b) => new Uint8Array(await b.arrayBuffer())));
    const bytes = await buildPdfFromPngs(pngs, 'fiche');
    const chk = await verifyPdf(bytes, pageEls.length);
    return { ...(chk.ok ? { bytes } : {}), report: { ...chk, blankPages } };
  } finally {
    host.remove();
  }
}

/** Impression vectorielle d'un cours rendu (Enregistrer au format PDF dans Safari / navigateur). */
export function printCours(
  o: {
    title: string;
    matiere?: string;
    md: string;
    pdfStyle?: CoursPdfStyle;
    annotationMode?: 'standard' | 'cornell' | 'espaces' | 'double';
    paper?: 'blanc' | 'pointille' | 'quadrille';
    maskForPrint?: boolean;
  },
  onAfter?: () => void,
): void {
  const existing = document.getElementById('cours-print-host');
  existing?.remove();

  const s = getSettings();
  const naturalTitle = extractCoursTitle(o.md, o.title);
  const theme = resolveCoursPdfTheme(o.matiere, o.pdfStyle ?? s.coursPdfStyle);
  const annotationMode = o.annotationMode ?? s.coursPdfAnnotationMode ?? 'standard';
  const paper = o.paper ?? s.coursPdfPaper ?? 'blanc';
  const maskForPrint = o.maskForPrint ?? Boolean(s.coursPdfMaskMode);
  const mat = matiereHeaderLabel(o.matiere);

  const host = document.createElement('div');
  host.id = 'cours-print-host';
  host.className = 'cours-print-host';
  host.dataset.pdfTheme = theme;
  host.lang = 'fr';

  const header = document.createElement('div');
  header.className = 'cours-pdf-head';
  header.textContent = [mat, naturalTitle].filter(Boolean).join(' · ') || 'Cours';

  const body = document.createElement('div');
  body.className = 'cours-pdf-body md-preview pdf-cours-doc';
  body.dataset.annotation = annotationMode;
  body.dataset.paper = paper;
  renderMarkdownPreview(body, o.md, {
    matiere: o.matiere,
    hidePageMarkers: true,
    wikipediaLinks: false,
    maskForPrint,
  });

  host.append(header, body);
  document.body.appendChild(host);

  let style = document.getElementById('print-page-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page-style';
    document.head.appendChild(style);
  }
  style.textContent = '@page { size: A4 portrait; margin: 16mm 16mm 15mm; }';

  const cleanup = () => {
    host.remove();
    onAfter?.();
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
}
