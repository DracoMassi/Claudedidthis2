import { PDFDocument } from 'pdf-lib';

export type Lot = { index: number; fromPage: number; toPage: number; data: Uint8Array; mime?: string };

export type SplitPdfOptions = {
  /** Taille maximale cible d'un lot PDF en octets (ex. 8 Mo pour éviter les dépassements payload/timeout sur les gros scans). */
  maxLotBytes?: number;
};

/**
 * Découpe un PDF en lots d'au plus `pagesPerLot` pages (le dernier peut être plus court) ; pages numérotées à partir de 1.
 * Si `opts.maxLotBytes` est renseigné et qu'un lot le dépasse, réduit automatiquement le nombre de pages de ce lot.
 */
export async function splitPdf(data: ArrayBuffer, pagesPerLot: number, opts?: SplitPdfOptions): Promise<Lot[]> {
  if (!Number.isInteger(pagesPerLot) || pagesPerLot < 1) throw new Error('pagesPerLot doit être un entier au moins égal à 1');
  const src = await PDFDocument.load(data);
  const n = src.getPageCount();
  const maxBytes = opts?.maxLotBytes && opts.maxLotBytes > 0 ? opts.maxLotBytes : Infinity;
  const lots: Lot[] = [];

  let from = 0;
  let index = 0;
  while (from < n) {
    let take = Math.min(pagesPerLot, n - from);
    let bytes: Uint8Array;
    while (true) {
      const doc = await PDFDocument.create();
      const pages = await doc.copyPages(src, Array.from({ length: take }, (_, k) => from + k));
      pages.forEach((p) => doc.addPage(p));
      bytes = await doc.save();
      if (take <= 1 || bytes.byteLength <= maxBytes) break;
      take = Math.max(1, Math.floor(take * (maxBytes / bytes.byteLength)));
    }
    lots.push({ index, fromPage: from + 1, toPage: from + take, data: bytes });
    from += take;
    index++;
  }
  return lots;
}

/**
 * Fusionne plusieurs PDF dans l'ordre fourni en un seul PDF continu.
 * Retourne un ArrayBuffer prêt à être transmis à `splitPdf`.
 */
export async function mergePdfs(buffers: ArrayBuffer[]): Promise<ArrayBuffer> {
  if (!buffers.length) throw new Error('Aucun PDF à fusionner');
  if (buffers.length === 1) return buffers[0];
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf);
    const indices = src.getPageIndices();
    const pages = await merged.copyPages(src, indices);
    pages.forEach((p) => merged.addPage(p));
  }
  const bytes = await merged.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export type PagePresortCategory = 'content' | 'empty_text' | 'summary';

export type PdfPresortReport = {
  totalPages: number;
  keptPages: number[];
  skippedBlankPages: number[];
  summaryPages: number[];
};

/**
 * Classifie le texte extrait d'une page PDF (fonction pure, testable en Node).
 * `summary` repère les sommaires / tables des matières pour informer l'utilisateur.
 */
export function classifyPageText(text: string): PagePresortCategory {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < 12) return 'empty_text';
  const lower = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hasTocTitle = /\b(sommaire|table des matieres|index)\b/.test(lower);
  const dotLeaders = (clean.match(/\.{3,}\s*\d+/g) ?? []).length;
  if (hasTocTitle && (dotLeaders >= 2 || clean.length < 600)) return 'summary';
  if (dotLeaders >= 4) return 'summary';
  return 'content';
}

/**
 * Analyse un PDF côté client avant découpage OCR :
 * - ne classe une page comme « blanche » que si la couche texte est vide ET (si un canvas est disponible)
 *   son taux d'encre est inférieur à `blankInkThreshold` (défaut 0,8 %), afin de ne jamais jeter un scan manuscrit.
 * - repère également les pages de sommaire / table des matières.
 */
export async function analyzePdfPages(
  data: ArrayBuffer,
  opts?: { blankInkThreshold?: number },
): Promise<PdfPresortReport> {
  const { loadPdfJs } = await import('../pdfjs');
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  const doc = await loadingTask.promise;
  const threshold = opts?.blankInkThreshold ?? 0.008;
  const keptPages: number[] = [];
  const skippedBlankPages: number[] = [];
  const summaryPages: number[] = [];
  const canCanvas = typeof document !== 'undefined';

  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items.map((i) => (i as { str?: string }).str ?? '').join(' ');
      const kind = classifyPageText(text);

      if (kind === 'summary') {
        summaryPages.push(p);
        keptPages.push(p);
        continue;
      }

      if (kind === 'empty_text' && canCanvas) {
        try {
          const vp0 = page.getViewport({ scale: 1 });
          const scale = Math.min(1, 56 / Math.max(1, vp0.width));
          const vp = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vp.width));
          canvas.height = Math.max(1, Math.round(vp.height));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let ink = 0;
            const total = canvas.width * canvas.height;
            for (let k = 0; k < pixels.length; k += 4) {
              const r = pixels[k];
              const g = pixels[k + 1];
              const b = pixels[k + 2];
              if (r < 238 || g < 238 || b < 238) ink++;
            }
            if (total > 0 && ink / total < threshold) {
              skippedBlankPages.push(p);
              continue;
            }
          }
        } catch {
          // En cas d'échec de rendu miniature, on garde la page par sécurité.
        }
      }

      keptPages.push(p);
    }

    // Garde-fou : ne jamais retourner un document entièrement vide.
    if (keptPages.length === 0) {
      return {
        totalPages: doc.numPages,
        keptPages: Array.from({ length: doc.numPages }, (_, i) => i + 1),
        skippedBlankPages: [],
        summaryPages,
      };
    }

    return { totalPages: doc.numPages, keptPages, skippedBlankPages, summaryPages };
  } finally {
    await loadingTask.destroy();
  }
}

/** Reconstruit un PDF ne contenant que les pages 1-indexées `keptPages` (triées et sans doublon). */
export async function filterPdfPages(
  data: ArrayBuffer,
  keptPages: number[],
): Promise<{ data: ArrayBuffer; droppedCount: number }> {
  const src = await PDFDocument.load(data);
  const total = src.getPageCount();
  const validIndices = [...new Set(keptPages.filter((p) => Number.isInteger(p) && p >= 1 && p <= total))]
    .sort((a, b) => a - b)
    .map((p) => p - 1);

  if (validIndices.length === 0 || validIndices.length === total) {
    return { data, droppedCount: 0 };
  }

  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, validIndices);
  copied.forEach((p) => out.addPage(p));
  const bytes = await out.save();
  return {
    data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    droppedCount: total - validIndices.length,
  };
}

