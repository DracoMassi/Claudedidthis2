import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { mergePdfs, splitPdf, type Lot } from '../../lib/cours/chunk';
import { checkMarkdown, parseCoursMd } from '../../lib/cours/checks';
import { fetchRssPdfAsFile, type RssItem } from '../../lib/cours/kholle';
import { computeLotCacheKey, getCachedLotMarkdown, setCachedLotMarkdown } from '../../lib/cours/lotCache';
import { deduplicateCoursMarkdown } from '../../lib/cours/mathPdfKit';
import { extractCoursTitle, mergePdfScanPageBreaks } from '../../lib/cours/preview';
import { ImportQueue } from '../../lib/cours/queue';
import { quickCleanCoursMarkdown } from '../../lib/cours/repair';
import { transcribeLot, transcribeRobust, transcriptionContextSignature } from '../../lib/cours/transcribe';
import { verifyLot } from '../../lib/cours/verify';
import { RequestBudget } from '../../lib/gemini/budget';
import { slugify } from '../../lib/slug';
import type { Db } from '../../lib/storage/db';
import { getSettings } from '../../lib/storage/settings';
import type { Problem } from '../../lib/types';
import type { ResolvedProgramContext } from '../ProgramAndRefsPanel';
import { capitalizeFirst } from '../kit';
import { messageFor } from '../messages';
import { dequeueCoursRun, enqueueCoursRun, getQueuedCoursIds, rerunCoursLot, subscribeCoursQueue } from '../runCours';
import { buildGeminiTaskCfg, maybePresortPdfBuffer, type CoursMetaDraft, type CoursQueueRow, type CoursView } from './coursHelpers';

type Params = {
  db: Db | null;
  meta: CoursMetaDraft;
  setMeta: Dispatch<SetStateAction<CoursMetaDraft>>;
  view: CoursView | null;
  setView: Dispatch<SetStateAction<CoursView | null>>;
  lots: Lot[];
  setLots: Dispatch<SetStateAction<Lot[]>>;
  setProblems: Dispatch<SetStateAction<Problem[]>>;
  setUndoMd: Dispatch<SetStateAction<string | null>>;
  setIllisibleCursor: Dispatch<SetStateAction<number>>;
  setRightPane: Dispatch<SetStateAction<'rendu' | 'source'>>;
  setPasted: Dispatch<SetStateAction<string>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setMsg: Dispatch<SetStateAction<string>>;
  rawMdForPagesRef: MutableRefObject<string>;
  resolveProgramContext: () => Promise<ResolvedProgramContext>;
  jobStep?: number;
  jobState?: string;
  onQueueChange?: () => void;
};

/** Orchestre la file d’import OCR, la fusion multi-PDF, le pré-tri des pages blanches, #cdp et l’ajout progressif. */
export function useImportPipeline({
  db,
  meta,
  setMeta,
  view,
  setView,
  lots,
  setLots,
  setProblems,
  setUndoMd,
  setIllisibleCursor,
  setRightPane,
  setPasted,
  setBusy,
  setMsg,
  rawMdForPagesRef,
  resolveProgramContext,
  jobStep,
  jobState,
  onQueueChange,
}: Params) {
  const [rows, setRows] = useState<CoursQueueRow[]>([]);
  const [used, setUsed] = useState('');
  const [remainingDayQuota, setRemainingDayQuota] = useState<number | undefined>(undefined);
  const isMobileViewport = () => typeof window !== 'undefined' && window.innerWidth <= 640;
  const [autoAuditFinal, setAutoAuditFinal] = useState(true);
  const [mergeMultiPdfs, setMergeMultiPdfs] = useState(() => !isMobileViewport());
  const [presortBlankPages, setPresortBlankPages] = useState(true);
  const [appendBusy, setAppendBusy] = useState(false);
  const [queuedIds, setQueuedIds] = useState<string[]>(() => getQueuedCoursIds());
  const appendInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => subscribeCoursQueue(() => setQueuedIds(getQueuedCoursIds())), []);

  const queue = useCallback(
    (t?: (l: Lot) => Promise<string>) =>
      new ImportQueue(db as Db, t ?? (async () => ''), (lot, md) => verifyLot(lot, md)),
    [db],
  );

  const refresh = useCallback(async () => {
    if (!db) return;
    const q = queue();
    const out: CoursQueueRow[] = [];
    for (const id of await q.ids()) {
      out.push({
        id,
        ...(await q.progress(id)),
        lots: await q.lotInfos(id),
        meta: (await db.get(`import-meta:${id}`)) as CoursMetaDraft | undefined,
      });
    }
    setRows(out);
    onQueueChange?.();
    const s = getSettings();
    const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
    setUsed(`${u.day}/${u.limit}`);
    setRemainingDayQuota(Math.max(0, u.limit - u.day));
  }, [db, queue, onQueueChange]);

  useEffect(() => {
    void refresh();
  }, [refresh, jobStep, jobState]);

  const appendPagesToOpenCours = async (files: FileList | File[] | null) => {
    if (!files?.length || !view || !db) return;
    const arr = [...files];
    const pdfs = arr.filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    const images = arr.filter((f) => f.type.startsWith('image/'));
    const texts = arr.filter((f) => /\.(md|tex|txt)$/i.test(f.name));
    if (!pdfs.length && !images.length && !texts.length) {
      setMsg('Choisis un PDF, une ou plusieurs photos, ou un fichier .md / .tex / .txt.');
      return;
    }

    const s = getSettings();
    const needsOcr = pdfs.length > 0 || images.length > 0;
    if (needsOcr && !s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour transcrire les pages scannées.');
      return;
    }

    setAppendBusy(true);
    setMsg('Préparation des nouvelles pages…');
    try {
      const appendedParts: string[] = [];
      const newLots: Lot[] = [];
      let addedPagesCount = 0;

      for (const f of texts) {
        const raw = (await f.text()).trim();
        if (!raw) continue;
        const parsed = parseCoursMd(raw, {
          matiere: view.meta.matiere,
          niveau: view.meta.niveau,
          chapitre: view.meta.chapitre,
        });
        appendedParts.push(parsed.body.trim());
      }

      if (needsOcr) {
        const existingMaxPage = lots.reduce((m, l) => Math.max(m, l.toPage), 0);
        const rawLots: Lot[] = [];

        const mobileLotPages = isMobileViewport() ? Math.min(s.lotPages, 2) : s.lotPages;
        const mobileMaxBytes = isMobileViewport() ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
        if (pdfs.length > 1) {
          const buffers: ArrayBuffer[] = [];
          for (const f of pdfs) buffers.push(await f.arrayBuffer());
          const { data: merged } = await maybePresortPdfBuffer(await mergePdfs(buffers), presortBlankPages);
          buffers.length = 0;
          const split = await splitPdf(merged, mobileLotPages, { maxLotBytes: mobileMaxBytes });
          rawLots.push(...split);
        } else {
          for (const f of pdfs) {
            const { data: buf } = await maybePresortPdfBuffer(await f.arrayBuffer(), presortBlankPages);
            const split = await splitPdf(buf, mobileLotPages, { maxLotBytes: mobileMaxBytes });
            rawLots.push(...split);
          }
        }

        for (const img of images) {
          const offset = rawLots.reduce((m, l) => Math.max(m, l.toPage), 0);
          rawLots.push({
            index: rawLots.length,
            fromPage: offset + 1,
            toPage: offset + 1,
            data: new Uint8Array(await img.arrayBuffer()),
            mime: img.type,
          });
        }

        const ctx = await resolveProgramContext();
        const context = {
          programme: ctx.programme,
          referenceLabels: ctx.referenceLabels,
          referenceSnippets: ctx.referenceSnippets,
          referenceFiles: ctx.referenceFiles,
          compareMode: ctx.compareMode,
        };
        const sig = await transcriptionContextSignature(context);
        const built = buildGeminiTaskCfg('ocr_scan', (m) => setMsg(`Ajout de pages · ${m}`));
        if (!built) {
          setMsg('Ajoute ta clé Gemini dans Réglages pour transcrire les pages scannées.');
          return;
        }

        for (let i = 0; i < rawLots.length; i++) {
          const lot: Lot = {
            ...rawLots[i],
            index: lots.length + i,
            fromPage: existingMaxPage + rawLots[i].fromPage,
            toPage: existingMaxPage + rawLots[i].toPage,
          };
          setMsg(
            `Ajout des pages : lot ${i + 1}/${rawLots.length} (p. ${lot.fromPage}${lot.toPage > lot.fromPage ? `–${lot.toPage}` : ''})…`,
          );
          const cacheKey = await computeLotCacheKey(lot, sig);
          const cached = await getCachedLotMarkdown(db, cacheKey);
          let md = cached ?? '';
          if (!md) {
            md = await transcribeLot(lot, { llm: (l) => transcribeRobust({ cfg: built.cfg, lot: l, context }) });
            if (md.trim()) await setCachedLotMarkdown(db, cacheKey, md);
          }
          if (md.trim()) {
            appendedParts.push(md.trim());
            addedPagesCount += lot.toPage - lot.fromPage + 1;
          }
          newLots.push(lot);
        }
      }

      if (!appendedParts.length) {
        setMsg('Aucun nouveau contenu détecté dans les fichiers sélectionnés.');
        return;
      }

      const rawAdded = appendedParts.join('\n\n');
      const cleanedAdded = deduplicateCoursMarkdown(
        quickCleanCoursMarkdown(mergePdfScanPageBreaks(rawAdded), view.meta.chapitre || 'Cours'),
      ).md.trim();

      if (!cleanedAdded) {
        setMsg('Aucun texte exploitable extrait de ces pages.');
        return;
      }

      const prevMd = view.md;
      rawMdForPagesRef.current = `${rawMdForPagesRef.current || prevMd}\n\n${rawAdded}`.trim();
      const nextMd = `${prevMd.trimEnd()}\n\n${cleanedAdded}\n`;
      setUndoMd(prevMd);
      setView((prev) => (prev ? { ...prev, md: nextMd } : prev));
      if (newLots.length) setLots((prev) => [...prev, ...newLots]);
      setProblems(checkMarkdown(nextMd, { matiere: view.meta.matiere, niveau: view.meta.niveau }));
      setRightPane('rendu');
      const label = addedPagesCount > 0
        ? `${addedPagesCount} page${addedPagesCount > 1 ? 's' : ''} ajoutée${addedPagesCount > 1 ? 's' : ''}`
        : `${texts.length} fichier${texts.length > 1 ? 's' : ''} ajouté${texts.length > 1 ? 's' : ''}`;
      setMsg(`${label} à la fin du cours — pense à cliquer sur « Enregistrer » pour sauvegarder.`);
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setAppendBusy(false);
      if (appendInputRef.current) appendInputRef.current.value = '';
    }
  };

  const onFiles = async (files: FileList | File[] | null) => {
    if (!files?.length || !db) return;
    const s = getSettings();
    setBusy(true);
    setMsg('');
    try {
      const arr = [...files];
      const q = queue();
      const images = arr.filter((f) => f.type.startsWith('image/'));
      const pdfs = arr.filter((x) => x.type === 'application/pdf' || x.name.toLowerCase().endsWith('.pdf'));
      const presortNotes: string[] = [];

      const effectiveLotPages = isMobileViewport() ? Math.min(s.lotPages, 2) : s.lotPages;
      const effectiveMaxBytes = isMobileViewport() ? 4 * 1024 * 1024 : 8 * 1024 * 1024;

      if (pdfs.length > 1 && mergeMultiPdfs) {
        const buffers: ArrayBuffer[] = [];
        for (const f of pdfs) buffers.push(await f.arrayBuffer());
        const { data: merged, notes } = await maybePresortPdfBuffer(await mergePdfs(buffers), presortBlankPages);
        presortNotes.push(...notes);
        buffers.length = 0;
        const l = await splitPdf(merged, effectiveLotPages, { maxLotBytes: effectiveMaxBytes });
        const totalPages = l[l.length - 1]?.toPage ?? 0;
        const firstStem = pdfs[0].name.replace(/\.pdf$/i, '');
        const id = `${slugify(firstStem)}-multi-${Date.now().toString(36)}`;
        await q.enqueue(id, l);
        await db.put(`import-meta:${id}`, {
          ...meta,
          chapitre: meta.chapitre || firstStem,
          source: `${pdfs.length} PDF fusionnés (${pdfs.map((f) => f.name).join(', ')}) — p. 1-${totalPages}`,
        });
        setMsg(
          `${pdfs.length} PDF fusionnés en un seul cours (${totalPages} pages, ${l.length} lot${l.length > 1 ? 's' : ''})${presortNotes.length ? ` — ${presortNotes.join(' ; ')}.` : '.'}`,
        );
      } else {
        for (const f of pdfs) {
          const { data: buf, notes } = await maybePresortPdfBuffer(await f.arrayBuffer(), presortBlankPages);
          presortNotes.push(...notes);
          const l = await splitPdf(buf, effectiveLotPages, { maxLotBytes: effectiveMaxBytes });
          const id = `${slugify(f.name.replace(/\.pdf$/i, ''))}-${Date.now().toString(36)}`;
          await q.enqueue(id, l);
          await db.put(`import-meta:${id}`, {
            ...meta,
            chapitre: meta.chapitre || f.name.replace(/\.pdf$/i, ''),
            source: `${f.name} (p. 1-${l[l.length - 1].toPage})`,
          });
        }
        if (presortNotes.length) setMsg(`Pré-tri local : ${presortNotes.join(' ; ')}.`);
      }

      if (images.length) {
        const l: Lot[] = [];
        for (const [i, f] of images.entries()) {
          l.push({ index: i, fromPage: i + 1, toPage: i + 1, data: new Uint8Array(await f.arrayBuffer()), mime: f.type });
        }
        const id = `photos-${Date.now().toString(36)}`;
        await q.enqueue(id, l);
        await db.put(`import-meta:${id}`, {
          ...meta,
          chapitre: meta.chapitre || 'Photos de cours',
          source: `${images.length} photo${images.length > 1 ? 's' : ''}`,
        });
      }

      for (const f of arr.filter((x) => /\.(md|tex|txt)$/i.test(x.name))) {
        const raw = await f.text();
        const stem = f.name.replace(/\.[^.]+$/, '');
        const parsed = parseCoursMd(raw, {
          matiere: meta.matiere,
          niveau: meta.niveau,
          chapitre: meta.chapitre || extractCoursTitle(raw, stem),
          source: f.name,
        });
        setView({
          id: null,
          meta: {
            ...parsed.meta,
            chapitre: parsed.meta.chapitre || meta.chapitre || stem,
            source: parsed.meta.source || f.name,
          },
          md: parsed.body,
        });
        setLots([]);
        setUndoMd(null);
        setIllisibleCursor(0);
        setRightPane('rendu');
      }
      await refresh();
    } catch {
      setMsg("Impossible de lire ce fichier. Vérifie que c'est un PDF, une image ou un fichier texte");
    } finally {
      setBusy(false);
    }
  };

  const run = async (id: string, title: string) => {
    if (!getSettings().geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages');
      return;
    }
    if (!db) return;
    setMsg('');
    const ctx = await resolveProgramContext();
    const res = enqueueCoursRun(db, id, title, {
      programme: ctx.programme,
      referenceLabels: ctx.referenceLabels,
      referenceSnippets: ctx.referenceSnippets,
      referenceFiles: ctx.referenceFiles,
      compareMode: ctx.compareMode,
      autoAudit: autoAuditFinal,
    });
    if (res === 'queued') {
      const pos = getQueuedCoursIds().indexOf(id) + 1;
      setMsg(`« ${title} » ajouté à la file d’attente (#${pos}). Il démarrera automatiquement.`);
    }
  };

  const enqueueAll = async (items: Array<{ id: string; title: string }>) => {
    if (!getSettings().geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages');
      return;
    }
    if (!db || !items.length) return;
    setMsg('');
    const ctx = await resolveProgramContext();
    let added = 0;
    let startedNow = false;
    for (const item of items) {
      const res = enqueueCoursRun(db, item.id, item.title, {
        programme: ctx.programme,
        referenceLabels: ctx.referenceLabels,
        referenceSnippets: ctx.referenceSnippets,
        referenceFiles: ctx.referenceFiles,
        compareMode: ctx.compareMode,
        autoAudit: autoAuditFinal,
      });
      if (res === 'started') startedNow = true;
      if (res === 'queued') added++;
    }
    if (startedNow && added > 0) {
      setMsg(`Import lancé, puis ${added} cours placé${added > 1 ? 's' : ''} en file d’attente.`);
    } else if (added > 0) {
      setMsg(`${added} cours ajouté${added > 1 ? 's' : ''} à la file d’attente.`);
    }
  };

  const rerunLot = async (id: string, i: number, title: string) => {
    if (!getSettings().geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages');
      return;
    }
    if (!db) return;
    setMsg('');
    const ctx = await resolveProgramContext();
    void rerunCoursLot(db, id, i, title, {
      programme: ctx.programme,
      referenceLabels: ctx.referenceLabels,
      referenceSnippets: ctx.referenceSnippets,
      referenceFiles: ctx.referenceFiles,
      compareMode: ctx.compareMode,
      autoAudit: autoAuditFinal,
    });
  };

  const useRssInCours = async (item: RssItem, cleanPrefix?: string) => {
    const nextChap = cleanPrefix || capitalizeFirst(item.title);
    setMeta((m) => ({ ...m, chapitre: nextChap, source: item.link || item.title }));
    if (item.link) {
      const pdf = await fetchRssPdfAsFile(item.link, item.title);
      if (pdf) {
        const file = new File([pdf.data.slice()], pdf.name, { type: pdf.mime || 'application/pdf' });
        await onFiles([file]);
        setMsg(`PDF « ${pdf.name} » importé directement depuis le flux RSS.`);
        return;
      }
    }
    if (item.description?.trim()) {
      setPasted((prev) => (prev ? `${prev}\n\n${item.description.trim()}` : item.description.trim()));
    }
    setMsg(`Document RSS « ${item.title} » sélectionné (PDF direct bloqué par CORS : texte pré-rempli si disponible).`);
  };

  const useManyRssInCours = async (items: RssItem[], cleanPrefix?: string) => {
    if (!items.length) return;
    setBusy(true);
    try {
      const nextChap = cleanPrefix || capitalizeFirst(items[0].title);
      setMeta((m) => ({ ...m, chapitre: nextChap, source: `${items.length} documents RSS` }));
      const fetched = await Promise.all(
        items.map(async (it) => ({
          item: it,
          pdf: it.link ? await fetchRssPdfAsFile(it.link, it.title) : null,
        })),
      );
      const pdfFiles = fetched
        .filter((x): x is { item: RssItem; pdf: NonNullable<typeof x.pdf> } => Boolean(x.pdf))
        .map((x) => new File([x.pdf.data.slice()], x.pdf.name, { type: x.pdf.mime || 'application/pdf' }));
      const missing = fetched.filter((x) => !x.pdf);
      if (pdfFiles.length > 0) await onFiles(pdfFiles);
      if (missing.length > 0) {
        const extraText = missing
          .map((x) => `### ${x.item.title}\n${x.item.description?.trim() || x.item.link || ''}`.trim())
          .join('\n\n');
        setPasted((prev) => (prev ? `${prev}\n\n${extraText}` : extraText));
      }
      setMsg(
        missing.length === 0
          ? `${pdfFiles.length} PDF importé${pdfFiles.length > 1 ? 's' : ''} depuis #cdp${pdfFiles.length > 1 && mergeMultiPdfs ? ' et fusionné(s) en un seul cours' : ''}.`
          : `${pdfFiles.length} PDF importé${pdfFiles.length > 1 ? 's' : ''} (${missing.length} bloqué${missing.length > 1 ? 's' : ''} par CORS : textes/liens ajoutés).`,
      );
    } finally {
      setBusy(false);
    }
  };

  return {
    rows,
    used,
    setUsed,
    remainingDayQuota,
    autoAuditFinal,
    setAutoAuditFinal,
    mergeMultiPdfs,
    setMergeMultiPdfs,
    presortBlankPages,
    setPresortBlankPages,
    appendBusy,
    appendInputRef,
    queue,
    refresh,
    onFiles,
    appendPagesToOpenCours,
    run,
    enqueueAll,
    dequeueRun: dequeueCoursRun,
    queuedIds,
    rerunLot,
    useRssInCours,
    useManyRssInCours,
  };
}
