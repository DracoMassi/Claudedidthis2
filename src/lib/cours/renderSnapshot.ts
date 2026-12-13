import {
  COURS_A4_W,
  makeCoursPdfPageShell,
  paginateCoursNodes,
  resolveCoursPdfTheme,
} from '../export/coursPdf';
import { exportPng, isLikelyBlank } from '../export/png';
import { extractCoursTitle } from './preview';
import { getSettings } from '../storage/settings';
import type { Problem } from '../types';
import { checkMarkdown } from './checks';
import { renderMarkdownPreview } from './preview';

const PAD_X = 60;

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

const waitFontsBriefly = async (): Promise<void> => {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.then(() => undefined).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 250)),
  ]);
};

/**
 * Produit une copie exacte du rendu PDF A4 final (contrôle DOM/KaTeX + captures PNG A4 des pages paginées)
 * pour permettre à Gemini d'inspecter visuellement le document réel avant l'affichage ou l'export.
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
  const naturalTitle = extractCoursTitle(md, opts.title || 'Cours Séquentia');
  const theme = resolveCoursPdfTheme(opts.matiere, getSettings().coursPdfStyle);
  const measureShell = makeCoursPdfPageShell({ title: naturalTitle, matiere: opts.matiere, pageIndex: 0, theme });
  measureShell.flow.style.width = `${COURS_A4_W - PAD_X * 2}px`;
  host.appendChild(measureShell.page);
  document.body.appendChild(host);

  try {
    const previewRes = renderMarkdownPreview(measureShell.flow, md, {
      matiere: opts.matiere,
      hidePageMarkers: true,
      wikipediaLinks: false,
    });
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

    const shells = paginateCoursNodes(nodes, pagesWrap, {
      title: naturalTitle,
      matiere: opts.matiere,
      theme,
    });

    const pageCount = shells.length;
    shells.forEach((s, idx) => {
      s.footer.textContent = `${naturalTitle} · Page ${idx + 1} / ${pageCount}`;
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
