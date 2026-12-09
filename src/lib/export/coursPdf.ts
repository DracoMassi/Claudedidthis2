import { renderMarkdownPreview } from '../cours/preview';
import { buildPdfFromPngs, blobIsBlank, verifyPdf, type PdfReport } from './pdfBuild';
import { exportPng, isLikelyBlank } from './png';

const A4_W = 794;
const A4_H = 1123;
const PAD_X = 54;
const HEAD_H = 38;
const FOOT_H = 34;
const PAD_TOP = 36;
const PAD_BOTTOM = 30;
const MAX_BODY_H = A4_H - PAD_TOP - HEAD_H - PAD_BOTTOM - FOOT_H;

function makePageShell(o: { title: string; matiere?: string; pageIndex: number }): {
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
  const cs = window.getComputedStyle(el);
  const mt = parseFloat(cs.marginTop) || 0;
  const mb = parseFloat(cs.marginBottom) || 0;
  return (rect.height || el.offsetHeight || 24) + mt + mb;
}

/**
 * Paginates un cours Markdown rendu (KaTeX, encadrés, tableaux, schémas) sur des feuilles A4
 * hors écran, les capture en haute netteté et assemble un PDF vérifié.
 */
export async function exportCoursPdf(o: {
  title: string;
  matiere?: string;
  md: string;
}): Promise<{ bytes?: Uint8Array; report: PdfReport }> {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:max-content';

  const measureShell = makePageShell({ title: o.title, matiere: o.matiere, pageIndex: 0 });
  const measureBox = measureShell.flow;
  measureBox.style.width = `${A4_W - PAD_X * 2}px`;
  host.appendChild(measureShell.page);
  document.body.appendChild(host);

  try {
    renderMarkdownPreview(measureBox, o.md);
    await document.fonts?.ready;

    const nodes = [...measureBox.children] as HTMLElement[];
    if (nodes.length === 0) {
      return {
        report: { ok: false, pages: 0, expected: 1, bytes: 0, problems: ['Le cours est vide.'], blankPages: [1] },
      };
    }

    const pagesWrap = document.createElement('div');
    pagesWrap.className = 'cours-pdf-stage';
    host.appendChild(pagesWrap);

    const shells: ReturnType<typeof makePageShell>[] = [];
    const newPage = () => {
      const sh = makePageShell({ title: o.title, matiere: o.matiere, pageIndex: shells.length });
      shells.push(sh);
      pagesWrap.appendChild(sh.page);
      return sh;
    };
    let current = newPage();

    const bodyLimit = (sh: ReturnType<typeof makePageShell>) => sh.body.clientHeight || MAX_BODY_H;
    const flowHeight = (sh: ReturnType<typeof makePageShell>) => sh.flow.scrollHeight || sh.flow.getBoundingClientRect().height || 0;
    const bodyOverflows = (sh: ReturnType<typeof makePageShell>) => flowHeight(sh) > bodyLimit(sh) + 2;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const h = measureHeight(node);
      const isHeading = /^H[1-4]$/.test(node.tagName);
      const nextH = isHeading && i + 1 < nodes.length ? measureHeight(nodes[i + 1]) : 0;

      // Évite les titres orphelins en bas de page tout en gardant la hauteur réelle du contenu (flow)
      if (isHeading && current.flow.children.length > 0) {
        const curH = flowHeight(current);
        const limit = bodyLimit(current);
        if (curH + h + Math.min(nextH, 110) > limit) {
          current = newPage();
        }
      }

      const cloned = node.cloneNode(true) as HTMLElement;
      current.flow.appendChild(cloned);

      if (bodyOverflows(current)) {
        if (current.flow.children.length > 1) {
          cloned.remove();
          current = newPage();
          current.flow.appendChild(cloned);
        }
        // Si une grande liste à puces/numérotée dépasse à elle seule une page, on la découpe par élément <li>
        if (bodyOverflows(current) && (cloned.tagName === 'UL' || cloned.tagName === 'OL')) {
          const items = [...cloned.children] as HTMLElement[];
          let activeList: HTMLElement = cloned;
          activeList.replaceChildren();
          for (const li of items) {
            activeList.appendChild(li);
            if (bodyOverflows(current) && activeList.children.length > 1) {
              li.remove();
              current = newPage();
              activeList = document.createElement(cloned.tagName.toLowerCase());
              activeList.appendChild(li);
              current.flow.appendChild(activeList);
            }
          }
        }
      }
    }

    const total = shells.length;
    shells.forEach((s, idx) => {
      s.footer.textContent = `Séquentia · Page ${idx + 1} / ${total}`;
    });

    const pageEls = shells.map((s) => s.page);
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
export function printCours(o: { title: string; matiere?: string; md: string }, onAfter?: () => void): void {
  const existing = document.getElementById('cours-print-host');
  existing?.remove();

  const host = document.createElement('div');
  host.id = 'cours-print-host';
  host.className = 'cours-print-host';

  const header = document.createElement('div');
  header.className = 'cours-pdf-head';
  header.textContent = [o.matiere?.toUpperCase(), o.title].filter(Boolean).join(' · ') || 'Cours Séquentia';

  const body = document.createElement('div');
  body.className = 'cours-pdf-body md-preview';
  renderMarkdownPreview(body, o.md);

  host.append(header, body);
  document.body.appendChild(host);

  let style = document.getElementById('print-page-style') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'print-page-style';
    document.head.appendChild(style);
  }
  style.textContent = '@page { size: A4 portrait; margin: 14mm; }';

  const cleanup = () => {
    host.remove();
    onAfter?.();
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
}
