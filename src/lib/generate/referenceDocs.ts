import { PDFDocument } from 'pdf-lib';
import { fromBase64, toBase64 } from '../bytes';
import type { Db } from '../storage/db';

export const REF_DOCS_KV_KEY = 'sequentia.refDocs';

export type ReferenceCategory = 'manuel' | 'programme' | 'annales';

export type ReferencePagePreview = {
  page: number;
  text: string;
};

export type ReferenceDocRecord = {
  id: string;
  title: string;
  category: ReferenceCategory;
  matiere: string;
  niveau: string;
  fileName: string;
  mime: string;
  pageCount: number;
  sizeBytes: number;
  addedAt: number;
  dataB64?: string;
  textContent?: string;
  pagePreviews?: ReferencePagePreview[];
};

export type ReferenceDocMeta = Omit<ReferenceDocRecord, 'dataB64'>;

export const CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  manuel: 'Livre / Tout-en-un / Vrai cours',
  programme: 'Programme officiel (BO / Syllabus)',
  annales: 'Annales / DS / Colles',
};

export async function loadReferenceDocs(db: Db): Promise<ReferenceDocRecord[]> {
  const raw = await db.get(REF_DOCS_KV_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is ReferenceDocRecord => Boolean(d && typeof d.id === 'string' && typeof d.title === 'string'));
}

export async function saveReferenceDocs(db: Db, docs: ReferenceDocRecord[]): Promise<void> {
  await db.put(REF_DOCS_KV_KEY, docs);
}

export async function deleteReferenceDoc(db: Db, id: string): Promise<ReferenceDocRecord[]> {
  const cur = await loadReferenceDocs(db);
  const next = cur.filter((d) => d.id !== id);
  await saveReferenceDocs(db, next);
  return next;
}

export async function clearReferenceDocs(db: Db): Promise<void> {
  await saveReferenceDocs(db, []);
}

/**
 * Indexe rapidement le texte d'un PDF (si pdfjs est disponible en navigateur) afin de repérer
 * automatiquement les pages pertinentes dans un manuel Tout-en-un de plusieurs centaines de pages.
 */
async function indexPdfPages(bytes: Uint8Array, maxIndexed = 320): Promise<{ pageCount: number; previews: ReferencePagePreview[] }> {
  let pageCount = 1;
  try {
    const doc = await PDFDocument.load(bytes);
    pageCount = doc.getPageCount();
  } catch {
    throw new Error('Impossible de lire ce PDF (vérifie qu’il n’est pas chiffré ni corrompu).');
  }

  const previews: ReferencePagePreview[] = [];
  if (typeof window === 'undefined') return { pageCount, previews };

  try {
    const { loadPdfJs } = await import('../pdfjs');
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdf = await loadingTask.promise;
    try {
      const limit = Math.min(pdf.numPages, maxIndexed);
      for (let p = 1; p <= limit; p++) {
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        const text = tc.items
          .map((it) => ('str' in it ? String(it.str) : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 750);
        if (text) previews.push({ page: p, text });
      }
    } finally {
      await loadingTask.destroy();
    }
  } catch {
    // Repli silencieux si le worker PDF.js n'est pas initialisé (ex. environnement restreint) : l'utilisateur peut toujours choisir une plage de pages.
  }
  return { pageCount, previews };
}

/** Importe un PDF de livre/cours ou un fichier texte/Markdown de référence dans IndexedDB. */
export async function importReferenceFile(
  db: Db,
  file: File,
  opts: { title?: string; category: ReferenceCategory; matiere: string; niveau: string },
): Promise<ReferenceDocRecord> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isText = /\.(md|tex|txt)$/i.test(file.name) || file.type.startsWith('text/');
  if (!isPdf && !isText) {
    throw new Error('Format accepté : PDF (livre, Tout-en-un, BO officiel) ou texte (.md, .tex, .txt).');
  }

  const title = (opts.title ?? '').trim() || file.name.replace(/\.[^.]+$/, '');
  const id = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  let record: ReferenceDocRecord;
  if (isPdf) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { pageCount, previews } = await indexPdfPages(bytes);
    record = {
      id,
      title,
      category: opts.category,
      matiere: opts.matiere,
      niveau: opts.niveau,
      fileName: file.name,
      mime: 'application/pdf',
      pageCount,
      sizeBytes: bytes.length,
      addedAt: Date.now(),
      dataB64: toBase64(bytes),
      pagePreviews: previews,
    };
  } else {
    const textContent = await file.text();
    record = {
      id,
      title,
      category: opts.category,
      matiere: opts.matiere,
      niveau: opts.niveau,
      fileName: file.name,
      mime: 'text/plain',
      pageCount: Math.max(1, Math.ceil(textContent.length / 3000)),
      sizeBytes: textContent.length,
      addedAt: Date.now(),
      textContent,
    };
  }

  const cur = await loadReferenceDocs(db);
  await saveReferenceDocs(db, [record, ...cur]);
  return record;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Recherche les pages les plus pertinentes d'un PDF de référence pour un chapitre / sujet donné. */
export function suggestReferenceRange(
  doc: ReferenceDocRecord,
  query: string,
  maxSpan = 10,
): { fromPage: number; toPage: number; matchedKeywords: number } {
  const total = Math.max(1, doc.pageCount);
  const words = [...new Set(norm(query).match(/[a-z0-9]{4,}/g) ?? [])];
  if (!doc.pagePreviews?.length || !words.length) {
    return { fromPage: 1, toPage: Math.min(total, maxSpan), matchedKeywords: 0 };
  }

  let bestPage = 1;
  let bestScore = 0;
  for (const prev of doc.pagePreviews) {
    const t = norm(prev.text);
    const sc = words.reduce((acc, w) => acc + (t.includes(w) ? 1 : 0), 0);
    if (sc > bestScore) {
      bestScore = sc;
      bestPage = prev.page;
    }
  }

  if (bestScore === 0) {
    return { fromPage: 1, toPage: Math.min(total, maxSpan), matchedKeywords: 0 };
  }
  const fromPage = Math.max(1, bestPage);
  const toPage = Math.min(total, fromPage + maxSpan - 1);
  return { fromPage, toPage, matchedKeywords: bestScore };
}

/**
 * Extrait un sous-ensemble ciblé de pages (max 16 pages) d'un PDF de référence stocké,
 * ou des extraits texte pertinents si c'est un fichier Markdown/texte.
 */
export async function extractReferenceSlice(
  doc: ReferenceDocRecord,
  fromPage: number,
  toPage: number,
): Promise<{ label: string; textSnippet?: string; file?: { mime: string; data: Uint8Array } }> {
  if (doc.textContent) {
    const clean = doc.textContent.trim();
    return {
      label: `${doc.title} (${CATEGORY_LABELS[doc.category]})`,
      textSnippet: clean.slice(0, 28_000),
    };
  }
  if (!doc.dataB64) {
    throw new Error(`Le fichier « ${doc.title} » est vide ou introuvable.`);
  }

  const rawBytes = fromBase64(doc.dataB64);
  const src = await PDFDocument.load(rawBytes);
  const total = src.getPageCount();
  const start = Math.max(1, Math.min(total, Math.floor(fromPage) || 1));
  const end = Math.max(start, Math.min(total, Math.min(start + 15, Math.floor(toPage) || start)));

  const sub = await PDFDocument.create();
  const indices = Array.from({ length: end - start + 1 }, (_, k) => start - 1 + k);
  const copied = await sub.copyPages(src, indices);
  copied.forEach((p) => sub.addPage(p));
  const outBytes = await sub.save();

  return {
    label: `${doc.title} (p. ${start}–${end} / ${total})`,
    file: { mime: 'application/pdf', data: outBytes },
  };
}
