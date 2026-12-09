import type { Problem } from '../types';
import { exportPng, isLikelyBlank } from '../export/png';
import { checkMarkdown } from './checks';
import { renderMarkdownPreview } from './preview';

const A4_W = 794;
const A4_H = 1123;
const PAD_X = 54;
const HEAD_H = 38;
const FOOT_H = 34;
const PAD_TOP = 36;
const PAD_BOTTOM = 30;
const MAX_BODY_H = A4_H - PAD_TOP - HEAD_H - PAD_BOTTOM - FOOT_H;

export type RenderedPageImage = {
  mime: 'image/png';
  data: Uint8Array;
  page: number;
};

export type CoursRenderSnapshot = {
  problems: Problem[];
  katexErrors: string[];
  pageCount: number;
  renderedImages: RenderedPageImage[];
};

function makeSnapshotPageShell(o: { title: string; matiere?: string; pageIndex: number }): {
  page: HTMLDivElement;
  body: HTMLDivElement;
  flow: HTMLDivElement;
  footer: HTMLDivElement;
} {
  const page = document.createElement('div');
  page.className = 'cours-pdf-page';
  page.style.width = `${A4_W}px`;
  page.style.height = `${A4_H}px`;

  const head = document.createElement('div');
  head.className = 'cours-pdf-head';
  head.textContent = [o.matiere?.toUpperCase(), o.title].filter(Boolean).join(' · ') || 'Cours Séquentia';

  const body = document.createElement('div');
  body.className = 'cours-pdf-body';

  const flow = document.createElement('div');
  flow.className = 'cours-pdf-flow md-preview';
  body.appendChild(flow);

  const footer = document.createElement('div');
  footer.className = 'cours-pdf-foot';
  footer.textContent = `Page ${o.pageIndex + 1}`;

  page.append(head, body, footer);
  return { page, body, flow, footer };
}

function measureHeight(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const cs = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  const mt = cs ? parseFloat(cs.marginTop) || 0 : 0;
  const mb = cs ? parseFloat(cs.marginBottom) || 0 : 0;
  return (rect.height || el.offsetHeight || 24) + mt + mb;
}

const waitFontsBriefly = async (): Promise<void> => {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.then(() => undefined).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 250)),
  ]);
};

/**
 * Produit une copie exacte du rendu final (contrôle DOM/KaTeX + captures PNG A4 des pages rendues)
 * pour permettre à Gemini d'inspecter visuellement le document avant l'affichage à l'utilisateur.
 */
export async function captureCoursRenderSnapshot(
  md: string,
  opts: {
    title?: string;
    matiere?: string;
    maxPages?: number;
    capturePngs?: (pages: HTMLElement[]) => Promise<Blob[]>;
  } = {},
): Promise<CoursRenderSnapshot> {
  const baseChecks = checkMarkdown(md);
  if (typeof document === 'undefined') {
    return {
      problems: baseChecks,
      katexErrors: [],
      pageCount: 0,
      renderedImages: [],
    };
  }

  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:max-content';
  const title = opts.title || 'Cours Séquentia';
  const measureShell = makeSnapshotPageShell({ title, matiere: opts.matiere, pageIndex: 0 });
  measureShell.flow.style.width = `${A4_W - PAD_X * 2}px`;
  host.appendChild(measureShell.page);
  document.body.appendChild(host);

  try {
    const previewRes = renderMarkdownPreview(measureShell.flow, md);
    const problems: Problem[] = [
      ...baseChecks.filter((p) => p.code !== 'katex'),
      ...previewRes.katexErrors.map((message): Problem => ({ code: 'katex', message })),
    ];

    const nodes = [...measureShell.flow.children] as HTMLElement[];
    if (nodes.length === 0) {
      return {
        problems,
        katexErrors: previewRes.katexErrors,
        pageCount: 0,
        renderedImages: [],
      };
    }

    const pagesWrap = document.createElement('div');
    pagesWrap.className = 'cours-pdf-stage';
    host.appendChild(pagesWrap);

    const shells: ReturnType<typeof makeSnapshotPageShell>[] = [];
    const newPage = () => {
      const sh = makeSnapshotPageShell({ title, matiere: opts.matiere, pageIndex: shells.length });
      shells.push(sh);
      pagesWrap.appendChild(sh.page);
      return sh;
    };
    let current = newPage();
    const bodyLimit = (sh: ReturnType<typeof makeSnapshotPageShell>) => sh.body.clientHeight || MAX_BODY_H;
    const flowHeight = (sh: ReturnType<typeof makeSnapshotPageShell>) =>
      sh.flow.scrollHeight || sh.flow.getBoundingClientRect().height || 0;
    const bodyOverflows = (sh: ReturnType<typeof makeSnapshotPageShell>) => flowHeight(sh) > bodyLimit(sh) + 2;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const h = measureHeight(node);
      const isHeading = /^H[1-4]$/.test(node.tagName);
      const nextH = isHeading && i + 1 < nodes.length ? measureHeight(nodes[i + 1]) : 0;

      if (isHeading && current.flow.children.length > 0) {
        if (flowHeight(current) + h + Math.min(nextH, 110) > bodyLimit(current)) {
          current = newPage();
        }
      }

      const cloned = node.cloneNode(true) as HTMLElement;
      current.flow.appendChild(cloned);
      if (bodyOverflows(current) && current.flow.children.length > 1) {
        cloned.remove();
        current = newPage();
        current.flow.appendChild(cloned);
      }
    }

    const pageCount = shells.length;
    shells.forEach((s, idx) => {
      s.footer.textContent = `Séquentia · Page ${idx + 1} / ${pageCount}`;
    });

    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    if (isJsdom && !opts.capturePngs) {
      return {
        problems,
        katexErrors: previewRes.katexErrors,
        pageCount,
        renderedImages: [],
      };
    }

    await waitFontsBriefly();

    const maxPages = Math.max(1, opts.maxPages ?? 5);
    const pageEls = shells.slice(0, maxPages).map((s) => s.page);
    const renderedImages: RenderedPageImage[] = [];
    try {
      const blobs = await (opts.capturePngs ?? ((els) => exportPng(els, 1.25)))(pageEls);
      for (const [idx, blob] of blobs.entries()) {
        if (!blob || blob.size === 0) continue;
        if (!opts.capturePngs && isLikelyBlank(blob)) continue;
        renderedImages.push({
          mime: 'image/png',
          data: new Uint8Array(await blob.arrayBuffer()),
          page: idx + 1,
        });
      }
    } catch {
      // Si la capture raster échoue, les erreurs DOM/KaTeX et le Markdown restent envoyés à Gemini.
    }

    return {
      problems,
      katexErrors: previewRes.katexErrors,
      pageCount,
      renderedImages,
    };
  } finally {
    host.remove();
  }
}
