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
