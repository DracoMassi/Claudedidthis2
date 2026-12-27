import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadLastClassification,
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { printCours } from '../lib/export/coursPdf';
import { analyzePdfPages, filterPdfPages, mergePdfs, splitPdf, type Lot } from '../lib/cours/chunk';
import { checkMarkdown, parseCoursMd, type CoursMeta } from '../lib/cours/checks';
import { estimateCoursImport, formatImportEstimate } from '../lib/cours/estimate';
import { extractFigureContext, findFigureOriginalInMarkdown, inferFigurePage, updateFigureInMarkdown, type FigureActionPayload } from '../lib/cours/figureBlocks';
import { parseDataUrlBytes, runUniversalFigurePipeline, type PipelineDiscipline } from '../lib/cours/figureQuality';
import { fetchRssPdfAsFile, type RssItem } from '../lib/cours/kholle';
import { computeLotCacheKey, getCachedLotMarkdown, setCachedLotMarkdown } from '../lib/cours/lotCache';
import { deduplicateCoursMarkdown } from '../lib/cours/mathPdfKit';
import { extractCoursTitle, extractCoursToc, mergePdfScanPageBreaks, renderMarkdownPreview, setAllSpoilersOpen } from '../lib/cours/preview';
import { ImportQueue, type LotInfo } from '../lib/cours/queue';
import { transcribeLot, transcribeRobust, transcriptionContextSignature } from '../lib/cours/transcribe';
import { captureCoursRenderSnapshot } from '../lib/cours/renderSnapshot';
import {
  auditAndRepairFinalCours,
  findIllisibleOffsets,
  optimizeCoursLayoutForPdf,
  pickIllisibleLots,
  quickCleanCoursMarkdown,
  repairCoursWithGemini,
} from '../lib/cours/repair';
import { enrichCoursWikipediaWithGemini, isWikipediaFriendlyMatiere } from '../lib/cours/wikipedia';
import { saveCours } from '../lib/cours/save';
import { verifyLot } from '../lib/cours/verify';
import { ConflictError } from '../lib/errors';
import { getProgrammeLabel, isProgramNiveau } from '../lib/generate/programmes';
import { RequestBudget } from '../lib/gemini/budget';
import { type RobustCfg } from '../lib/gemini/robust';
import { resolveModelsForTask } from '../lib/gemini/router';
import { dismissJob } from '../lib/jobs/store';
import { slugify } from '../lib/slug';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Problem } from '../lib/types';
import AbbreviationBanner from './AbbreviationBanner';
import ActionsMenu from './ActionsMenu';
import AnnotationPdfBar from './AnnotationPdfBar';
import { CoursAuditDiff, type AuditStatusKind } from './CoursAuditDiff';
import { CoursReaderControls, CoursReaderModal, CoursToc, useCoursFontStep } from './CoursReader';
import PdfExportModal from './PdfExportModal';
import { FigureCropModal } from './FigureCropModal';
import CdpRssInlinePicker from './CdpRssInlinePicker';
import DocumentScanner from './DocumentScanner';
import DrivePickerPanel from './DrivePickerPanel';
import { TextArea, TextField } from './Field';
import { FxButton } from './fx';
import { Camera, FolderOpen } from './icons';
import RadialMatiereSelector from './RadialMatiereSelector';
import SegmentedField from './SegmentedField';
import { useCorpus } from './hooks';
import { Empty, Notice, Quota, Section, capitalizeFirst } from './kit';
import LiveProgress from './LiveProgress';
import { messageFor } from './messages';
import ModelSwitch from './ModelSwitch';
import SlidingGroup from './SlidingGroup';
import ProgramAndRefsPanel, { useProgramAndRefs } from './ProgramAndRefsPanel';
import { cancelAuto, rerunCoursLot, resumeNow, startCoursRun } from './runCours';
import { AttemptLog, SegmentBar, StatusBadge, describeLot } from './status';
import { useDriveAuth } from './useDriveAuth';
import { useJob } from './useJobs';

type Meta = Omit<CoursMeta, 'statut'>;
export type CoursEditSeed = { path: string; sha?: string; meta: Meta; md: string; appendPrompt?: boolean };
type View = { id: string | null; originalPath?: string; baseSha?: string; meta: Meta; md: string };
type Row = { id: string; done: number; total: number; lots: LotInfo[]; meta?: Meta };

const EDITOR_LAYOUT_OPTIONS = [
  { value: 'split', label: 'Édition + Aperçu' },
  { value: 'edit', label: 'Édition seule' },
  { value: 'preview', label: 'Lecture seule' },
] as const;

const RIGHT_PANE_OPTIONS = [
  { value: 'rendu', label: 'Rendu' },
  { value: 'source', label: 'Source' },
] as const;

const PRIMARY_INSERTS: { label: string; snippet: string }[] = [
  { label: 'Théorème', snippet: '\n> **Théorème (Nom).** Soit $...$ alors $...$.\n' },
  { label: 'Définition', snippet: '\n> **Définition (Terme).** On appelle ... tout ...\n' },
  { label: 'Méthode', snippet: '\n> **Méthode.** Pour montrer que ..., procéder ainsi :\n> 1. ...\n> 2. ...\n' },
  {
    label: 'Schéma circuit',
    snippet:
      '\n```circuit\n{\n  "legende": "Filtre RC passe-bas",\n  "entree": "uₑ(t)",\n  "sortie": "uₛ(t)",\n  "composants": [\n    { "type": "R", "position": "serie", "label": "R" },\n    { "type": "C", "position": "parallele", "label": "C" }\n  ]\n}\n```\n',
  },
];

const MORE_INSERTS: { label: string; snippet: string }[] = [
  { label: 'Propriété', snippet: '\n> **Propriété.** ...\n' },
  { label: 'Exemple', snippet: '\n> **Exemple.** ...\n' },
  { label: 'Piège', snippet: '\n> **Piège.** Attention à ne pas confondre ...\n' },
  { label: 'Formule $$', snippet: '\n$$\n\\begin{aligned}\n  ...\n\\end{aligned}\n$$\n' },
  {
    label: 'Graphe',
    snippet:
      '\n```graphe\n{\n  "legende": "Courbe de f(x)",\n  "axes": { "x": { "min": -3, "max": 3, "label": "x" }, "y": { "min": -1, "max": 5, "label": "y" }, "grille": true },\n  "courbes": [{ "expr": "x^2", "label": "x²", "style": "plein" }]\n}\n```\n',
  },
  {
    label: 'Graphe animé',
    snippet:
      '\n```graphe\n{\n  "legende": "Oscillateur harmonique amorti",\n  "axes": { "x": { "min": 0, "max": 10, "label": "t" }, "y": { "min": -1.2, "max": 1.2, "label": "u(t)" }, "grille": true },\n  "parametres": [\n    { "nom": "Q", "label": "Q", "min": 0.3, "max": 5, "pas": 0.1, "valeur": 1.2 },\n    { "nom": "w", "label": "ω₀", "min": 1, "max": 4, "pas": 0.1, "valeur": 2 }\n  ],\n  "courbes": [\n    { "expr": "exp(-w*x/(2*Q))*cos(w*x)", "label": "u(t)", "style": "plein" },\n    { "expr": "exp(-w*x/(2*Q))", "style": "tirets" },\n    { "expr": "-exp(-w*x/(2*Q))", "style": "tirets" }\n  ]\n}\n```\n',
  },
  { label: 'Tableau', snippet: '\n| Hypothèse | Résultat | Condition |\n| --- | --- | --- |\n| ... | ... | ... |\n' },
];

async function renderPdfPage(canvas: HTMLCanvasElement, data: Uint8Array, pageNumber: number): Promise<void> {
  const { loadPdfJs } = await import('../lib/pdfjs');
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: data.slice() });
  const doc = await loadingTask.promise;
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.3 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: canvas.getContext('2d') as CanvasRenderingContext2D, viewport }).promise;
  } finally {
    await loadingTask.destroy();
  }
}

async function captureSourcePageForGemini(
  lots: Lot[],
  pageNumber: number,
): Promise<{ mime: string; data: Uint8Array } | undefined> {
  const lot = lots.find((l) => pageNumber >= l.fromPage && pageNumber <= l.toPage);
  if (!lot) return undefined;
  if (lot.mime?.startsWith('image/')) {
    return { mime: lot.mime, data: lot.data };
  }
  try {
    const { loadPdfJs } = await import('../lib/pdfjs');
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({ data: lot.data.slice() });
    const doc = await loadingTask.promise;
    try {
      const pdfPage = await doc.getPage(pageNumber - lot.fromPage + 1);
      const viewport = pdfPage.getViewport({ scale: 1.4 });
      const c = document.createElement('canvas');
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      const ctx = c.getContext('2d');
      if (!ctx) return undefined;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      await pdfPage.render({ canvas: c, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.84));
      if (!blob) return undefined;
      return { mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
    } finally {
      await loadingTask.destroy();
    }
  } catch {
    return undefined;
  }
}

export default function Cours({
  db,
  initialEdit,
  onEditConsumed,
  onCreateAnki,
  onQueueChange,
}: {
  db: Db | null;
  initialEdit?: CoursEditSeed | null;
  onEditConsumed?: () => void;
  onCreateAnki?: (cours: { title: string; matiere: string; markdown: string }) => void;
  onQueueChange?: () => void;
}) {
  const corpus = useCorpus(db);
  const [meta, setMeta] = useState<Meta>(() => ({ ...loadLastClassification(), chapitre: '', source: '' }));
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [repairBusy, setRepairBusy] = useState(false);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [wikiBusy, setWikiBusy] = useState(false);
  const [wikiOverride, setWikiOverride] = useState<boolean | null>(null);
  const [wikiLinkCount, setWikiLinkCount] = useState(0);
  const [repairInstruction, setRepairInstruction] = useState('');
  const [undoMd, setUndoMd] = useState<string | null>(null);
  const [auditStatus, setAuditStatus] = useState<AuditStatusKind | null>(null);
  const [auditNote, setAuditNote] = useState<string | undefined>(undefined);
  const [auditBusy, setAuditBusy] = useState(false);
  const [illisibleCursor, setIllisibleCursor] = useState(0);
  const [autoAuditFinal, setAutoAuditFinal] = useState(true);
  const [mergeMultiPdfs, setMergeMultiPdfs] = useState(true);
  const [presortBlankPages, setPresortBlankPages] = useState(true);
  const [remainingDayQuota, setRemainingDayQuota] = useState<number | undefined>(undefined);
  const [pasted, setPasted] = useState('');
  const [view, setView] = useState<View | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [page, setPage] = useState(1);
  const [conflict, setConflict] = useState<'a_verifier' | 'verifie' | null>(null);
  const [used, setUsed] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const modalPreview = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const appendInputRef = useRef<HTMLInputElement>(null);
  const rawMdForPagesRef = useRef<string>('');
  const lastPreviewDocKeyRef = useRef<string>('');
  const skipNextPreviewDebounceRef = useRef<boolean>(false);
  const [appendBusy, setAppendBusy] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const [showDrive, setShowDrive] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showEditorScanner, setShowEditorScanner] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const [generatingFigureKey, setGeneratingFigureKey] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<{
    caption: string;
    desc: string;
    rawKind: 'placeholder' | 'block' | 'svg';
    blockIndex?: number;
    initialPage: number;
  } | null>(null);
  const [maskMode, setMaskMode] = useState(false);
  const [maskCount, setMaskCount] = useState(0);
  const [fontStep, setFontStep] = useCoursFontStep();
  const [desktopLayout, setDesktopLayout] = useState<'split' | 'edit' | 'preview'>('split');
  const [rightPane, setRightPane] = useState<'rendu' | 'source'>('rendu');
  const [mobilePane, setMobilePane] = useState<'editer' | 'rendu' | 'source'>('editer');
  const drive = useDriveAuth();

  const activeMatiere = view ? view.meta.matiere : meta.matiere;
  const activeNiveau = view ? view.meta.niveau : meta.niveau;
  const activeQuery = view
    ? `${view.meta.chapitre} ${view.md.slice(0, 600)}`
    : `${meta.chapitre} ${pasted.slice(0, 400)}`;
  const programCtrl = useProgramAndRefs({
    db,
    matiere: activeMatiere,
    niveau: activeNiveau,
    query: activeQuery,
    onNotice: setMsg,
  });

  // La transcription vit hors de ce composant : elle continue quand on change d'onglet, et son état est relu ici au retour.
  const job = useJob('cours');
  const jobBusy = job?.state === 'running';
  const runningId = jobBusy ? (job?.ref ?? null) : null;
  const finished = job && (job.state === 'done' || job.state === 'error') && !job.dismissed ? job : null;

  const queue = useCallback((t?: (l: Lot) => Promise<string>) => new ImportQueue(db as Db, t ?? (async () => ''), (lot, md) => verifyLot(lot, md)), [db]);

  const refresh = useCallback(async () => {
    if (!db) return;
    const q = queue();
    const out: Row[] = [];
    for (const id of await q.ids()) out.push({ id, ...(await q.progress(id)), lots: await q.lotInfos(id), meta: (await db.get(`import-meta:${id}`)) as Meta | undefined });
    setRows(out);
    onQueueChange?.();
    const s = getSettings();
    const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
    setUsed(`${u.day}/${u.limit}`);
    setRemainingDayQuota(Math.max(0, u.limit - u.day));
  }, [db, queue, onQueueChange]);
  // Les lots changent à chaque étape : on relit la liste quand la tâche avance ou change d'état (pas à chaque message).
  useEffect(() => { void refresh(); }, [refresh, job?.step, job?.state]);

  useEffect(() => {
    if (!initialEdit) return;
    rawMdForPagesRef.current = '';
    setView({
      id: null,
      originalPath: initialEdit.path,
      baseSha: initialEdit.sha,
      meta: initialEdit.meta,
      md: mergePdfScanPageBreaks(initialEdit.md),
    });
    setLots([]);
    setConflict(null);
    setUndoMd(null);
    setWikiOverride(null);
    setIllisibleCursor(0);
    setMsg(
      initialEdit.appendPrompt
        ? 'Cours ouvert — clique sur « + Ajouter des pages » pour importer la suite du chapitre (PDF, photos ou texte).'
        : '',
    );
    setRightPane('rendu');
    setMobilePane('editer');
    onEditConsumed?.();
  }, [initialEdit, onEditConsumed]);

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

      // 1. Fichiers texte / Markdown ajoutés directement (0 token)
      for (const f of texts) {
        const raw = (await f.text()).trim();
        if (!raw) continue;
        const parsed = parseCoursMd(raw, { matiere: view.meta.matiere, niveau: view.meta.niveau, chapitre: view.meta.chapitre });
        appendedParts.push(parsed.body.trim());
      }

      // 2. PDF(s) et photos transcrits puis ajoutés à la suite
      if (needsOcr) {
        const presort = async (input: ArrayBuffer): Promise<ArrayBuffer> => {
          if (!presortBlankPages) return input;
          try {
            const report = await analyzePdfPages(input);
            if (report.skippedBlankPages.length > 0 && report.keptPages.length > 0) {
              const filtered = await filterPdfPages(input, report.keptPages);
              return filtered.data;
            }
          } catch {
            // Garde le PDF intact si l'analyse échoue
          }
          return input;
        };

        const existingMaxPage = lots.reduce((m, l) => Math.max(m, l.toPage), 0);
        const rawLots: Lot[] = [];

        if (pdfs.length > 1) {
          const buffers: ArrayBuffer[] = [];
          for (const f of pdfs) buffers.push(await f.arrayBuffer());
          const merged = await presort(await mergePdfs(buffers));
          buffers.length = 0;
          const split = await splitPdf(merged, s.lotPages, { maxLotBytes: 8 * 1024 * 1024 });
          rawLots.push(...split);
        } else {
          for (const f of pdfs) {
            const buf = await presort(await f.arrayBuffer());
            const split = await splitPdf(buf, s.lotPages, { maxLotBytes: 8 * 1024 * 1024 });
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

        const ctx = await programCtrl.resolveContext();
        const context = {
          programme: ctx.programme,
          referenceLabels: ctx.referenceLabels,
          referenceSnippets: ctx.referenceSnippets,
          referenceFiles: ctx.referenceFiles,
          compareMode: ctx.compareMode,
        };
        const sig = await transcriptionContextSignature(context);
        const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
        const route = resolveModelsForTask('ocr_scan', getSettings());
        const cfg: RobustCfg = {
          key: s.geminiKey,
          models: route.models,
          budget,
          task: route.task,
          taskLabel: route.taskLabel,
          reason: route.reason,
          onEvent: (e) => setMsg(`Ajout de pages · ${e.message}`),
        };

        for (let i = 0; i < rawLots.length; i++) {
          const lot: Lot = {
            ...rawLots[i],
            index: lots.length + i,
            fromPage: existingMaxPage + rawLots[i].fromPage,
            toPage: existingMaxPage + rawLots[i].toPage,
          };
          setMsg(`Ajout des pages : lot ${i + 1}/${rawLots.length} (p. ${lot.fromPage}${lot.toPage > lot.fromPage ? `–${lot.toPage}` : ''})…`);
          const cacheKey = await computeLotCacheKey(lot, sig);
          const cached = await getCachedLotMarkdown(db, cacheKey);
          let md = cached ?? '';
          if (!md) {
            md = await transcribeLot(lot, { llm: (l) => transcribeRobust({ cfg, lot: l, context }) });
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
    setBusy(true); setMsg('');
    try {
      const arr = [...files];
      const q = queue();
      const images = arr.filter((f) => f.type.startsWith('image/'));
      const pdfs = arr.filter((x) => x.type === 'application/pdf' || x.name.toLowerCase().endsWith('.pdf'));
      const presortNotes: string[] = [];
      const maybePresort = async (input: ArrayBuffer): Promise<ArrayBuffer> => {
        if (!presortBlankPages) return input;
        try {
          const report = await analyzePdfPages(input);
          if (report.summaryPages.length > 0) {
            presortNotes.push(`sommaire détecté p. ${report.summaryPages.join(', ')}`);
          }
          if (report.skippedBlankPages.length > 0) {
            const filtered = await filterPdfPages(input, report.keptPages);
            if (filtered.droppedCount > 0) {
              presortNotes.push(
                `${filtered.droppedCount} page${filtered.droppedCount > 1 ? 's' : ''} blanche${filtered.droppedCount > 1 ? 's' : ''} écartée${filtered.droppedCount > 1 ? 's' : ''} (p. ${report.skippedBlankPages.join(', ')})`,
              );
            }
            return filtered.data;
          }
        } catch {
          // En cas d'erreur d'analyse locale, on garde le PDF intact.
        }
        return input;
      };
      if (pdfs.length > 1 && mergeMultiPdfs) {
        const buffers: ArrayBuffer[] = [];
        for (const f of pdfs) buffers.push(await f.arrayBuffer());
        const merged = await maybePresort(await mergePdfs(buffers));
        buffers.length = 0;
        const l = await splitPdf(merged, s.lotPages, { maxLotBytes: 8 * 1024 * 1024 });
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
          const buf = await maybePresort(await f.arrayBuffer());
          const l = await splitPdf(buf, s.lotPages, { maxLotBytes: 8 * 1024 * 1024 });
          const id = `${slugify(f.name.replace(/\.pdf$/i, ''))}-${Date.now().toString(36)}`;
          await q.enqueue(id, l);
          await db.put(`import-meta:${id}`, { ...meta, chapitre: meta.chapitre || f.name.replace(/\.pdf$/i, ''), source: `${f.name} (p. 1-${l[l.length - 1].toPage})` });
        }
        if (presortNotes.length) setMsg(`Pré-tri local : ${presortNotes.join(' ; ')}.`);
      }
      if (images.length) {
        const l: Lot[] = [];
        for (const [i, f] of images.entries()) l.push({ index: i, fromPage: i + 1, toPage: i + 1, data: new Uint8Array(await f.arrayBuffer()), mime: f.type });
        const id = `photos-${Date.now().toString(36)}`;
        await q.enqueue(id, l);
        await db.put(`import-meta:${id}`, { ...meta, chapitre: meta.chapitre || 'Photos de cours', source: `${images.length} photo${images.length > 1 ? 's' : ''}` });
      }
      for (const f of arr.filter((x) => /\.(md|tex|txt)$/i.test(x.name))) {
        // Enregistrés sans conversion : pas de transcription, relecture directe.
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
    } catch { setMsg("Impossible de lire ce fichier. Vérifie que c'est un PDF, une image ou un fichier texte"); } finally { setBusy(false); }
  };

  const run = async (id: string, title: string) => {
    if (!getSettings().geminiKey) { setMsg('Ajoute ta clé Gemini dans Réglages'); return; }
    if (!db) return;
    setMsg('');
    const ctx = await programCtrl.resolveContext();
    void startCoursRun(db, id, title, false, {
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
      if (pdfFiles.length > 0) {
        await onFiles(pdfFiles);
      }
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

  const rerunLot = async (id: string, i: number, title: string) => {
    if (!getSettings().geminiKey) { setMsg('Ajoute ta clé Gemini dans Réglages'); return; }
    if (!db) return;
    setMsg('');
    const ctx = await programCtrl.resolveContext();
    void rerunCoursLot(db, id, i, title, {
      programme: ctx.programme,
      referenceLabels: ctx.referenceLabels,
      referenceSnippets: ctx.referenceSnippets,
      referenceFiles: ctx.referenceFiles,
      compareMode: ctx.compareMode,
      autoAudit: autoAuditFinal,
    });
  };

  const openReview = async (id: string) => {
    if (!db) return;
    const q = queue();
    const [loadedMd, loadedLots, audit] = await Promise.all([
      q.markdown(id),
      q.lots(id),
      q.finalAuditInfo(id),
    ]);
    rawMdForPagesRef.current = loadedMd;
    const loadedMeta = ((await db.get(`import-meta:${id}`)) as Meta | undefined) ?? meta;
    const strippedLoadedMd = mergePdfScanPageBreaks(loadedMd);
    const dedupLoaded = deduplicateCoursMarkdown(quickCleanCoursMarkdown(strippedLoadedMd, loadedMeta.chapitre || 'Cours'));
    const cleanLoadedMd = dedupLoaded.md;
    const cleanBeforeMd = audit.beforeMd ? mergePdfScanPageBreaks(audit.beforeMd) : null;
    const autoRemoved = dedupLoaded.removedBlocks + dedupLoaded.removedSections + dedupLoaded.removedEmptyPages;
    const autoNote = autoRemoved > 0
      ? `${audit.note ? `${audit.note} · ` : ''}${autoRemoved} doublon${autoRemoved > 1 ? 's' : ''}/résidu${autoRemoved > 1 ? 's' : ''} supprimé${autoRemoved > 1 ? 's' : ''} automatiquement.`
      : audit.note;
    setView({ id, meta: loadedMeta, md: cleanLoadedMd });
    setLots(loadedLots);
    setPage(1);
    setConflict(null);
    setUndoMd(cleanBeforeMd && cleanBeforeMd !== cleanLoadedMd ? cleanBeforeMd : dedupLoaded.changed ? strippedLoadedMd : null);
    setAuditStatus(audit.status ?? (audit.audited ? 'clean' : null));
    setAuditNote(autoNote);
    setMsg(autoNote ?? '');
    setIllisibleCursor(0);
    setRightPane('rendu');
    setMobilePane('editer');
  };

  const insertAtCursor = (snippet: string) => {
    if (!view) return;
    skipNextPreviewDebounceRef.current = true;
    const el = editorRef.current;
    if (!el) {
      setView({ ...view, md: `${view.md}${snippet}` });
      return;
    }
    const start = el.selectionStart ?? view.md.length;
    const end = el.selectionEnd ?? start;
    const nextMd = `${view.md.slice(0, start)}${snippet}${view.md.slice(end)}`;
    setView({ ...view, md: nextMd });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const illisibleHits = useMemo(() => (view ? findIllisibleOffsets(view.md) : []), [view]);

  const jumpToNextIllisible = () => {
    if (!view || !illisibleHits.length) return;
    const hit = illisibleHits.find((h) => h.start >= illisibleCursor) ?? illisibleHits[0];
    setIllisibleCursor(hit.end);
    setMobilePane('editer');
    if (hit.page && lots.some((l) => hit.page! >= l.fromPage && hit.page! <= l.toPage)) {
      setPage(hit.page);
    }
    const el = editorRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(hit.start, hit.end);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(hit.start, hit.end);
      });
    }
  };

  const cleanCoursQuick = () => {
    if (!view) return;
    const next = deduplicateCoursMarkdown(quickCleanCoursMarkdown(view.md, view.meta.chapitre || 'Cours')).md;
    if (next === view.md) {
      setMsg('Aucun résidu ni doublon détecté dans le Markdown.');
      return;
    }
    setUndoMd(view.md);
    setView({ ...view, md: next });
    setMsg('Résidus et doublons nettoyés automatiquement.');
  };

  const runRepairWithGemini = async () => {
    if (!view) return;
    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour réparer le cours.');
      return;
    }
    setRepairBusy(true);
    setMsg('');
    try {
      const ctx = await programCtrl.resolveContext();
      const snapshot = await captureCoursRenderSnapshot(view.md, {
        title: view.meta.chapitre || 'Cours Séquentia',
        matiere: view.meta.matiere,
        maxPages: 4,
      });
      const sourceLots = pickIllisibleLots(view.md, lots, 2);
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const r = resolveModelsForTask('ocr_scan', s);
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => setMsg(`${r.taskLabel} · ${e.message}`),
      };
      const repaired = await repairCoursWithGemini({
        cfg,
        md: view.md,
        matiere: view.meta.matiere,
        niveau: view.meta.niveau,
        problems: snapshot.problems.length ? snapshot.problems : problems,
        programme: ctx.programme,
        referenceLabels: ctx.referenceLabels,
        referenceSnippets: ctx.referenceSnippets,
        compareMode: ctx.compareMode,
        userInstruction: repairInstruction,
        sourceLots,
        referenceFiles: ctx.referenceFiles,
        renderedImages: snapshot.renderedImages,
      });
      if (!repaired) {
        setMsg('Gemini n’a renvoyé aucun texte.');
        return;
      }
      setUndoMd(view.md);
      setView((prev) => (prev ? { ...prev, md: repaired } : prev));
      setAuditStatus('corrected');
      setAuditNote('Réparation et relecture effectuées par Gemini.');
      setIllisibleCursor(0);
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      setMsg('Cours réparé et vérifié avec Gemini. Tu peux annuler en un clic si besoin.');
    } catch (e) {
      setAuditStatus('failed');
      setMsg(messageFor(e));
    } finally {
      setRepairBusy(false);
    }
  };

  const runVisualAuditNow = async () => {
    if (!view) return;
    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour relancer l’audit visuel.');
      return;
    }
    setAuditBusy(true);
    setMsg('');
    try {
      const ctx = await programCtrl.resolveContext();
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const r = resolveModelsForTask('layout', s);
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => setMsg(`${r.taskLabel} · ${e.message}`),
      };
      const res = await auditAndRepairFinalCours({
        cfg,
        md: view.md,
        title: view.meta.chapitre || 'Cours Séquentia',
        matiere: view.meta.matiere,
        niveau: view.meta.niveau,
        lots,
        programme: ctx.programme,
        referenceLabels: ctx.referenceLabels,
        referenceSnippets: ctx.referenceSnippets,
        referenceFiles: ctx.referenceFiles,
        compareMode: ctx.compareMode,
      });
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      const nextStatus: AuditStatusKind = res.problemsAfter.length > 0 ? 'partial' : res.aiCorrected ? 'corrected' : 'clean';
      const note = res.aiCorrected
        ? `Audit visuel terminé (${res.snapshotCount} page${res.snapshotCount > 1 ? 's' : ''}) : corrections appliquées.`
        : res.problemsAfter.length > 0
          ? `Audit visuel terminé : ${res.problemsAfter.length} point${res.problemsAfter.length > 1 ? 's' : ''} à vérifier.`
          : 'Audit visuel terminé : aucune anomalie majeure.';
      if (res.changed) {
        setUndoMd(view.md);
        setView((prev) => (prev ? { ...prev, md: res.md } : prev));
      }
      setAuditStatus(nextStatus);
      setAuditNote(note);
      if (view.id && db) {
        await queue().saveFinalResult(view.id, res.md, {
          ...(res.changed ? { beforeMd: view.md } : {}),
          note,
          status: nextStatus === 'clean' ? 'corrected' : nextStatus,
        });
      }
      setMsg(note);
    } catch (e) {
      setAuditStatus('failed');
      setAuditNote('L’audit visuel Gemini n’a pas abouti.');
      setMsg(messageFor(e));
    } finally {
      setAuditBusy(false);
    }
  };

  const runPdfLayoutWithGemini = async () => {
    if (!view) return;
    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour optimiser la mise en page PDF.');
      return;
    }
    setLayoutBusy(true);
    setMsg('');
    try {
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const r = resolveModelsForTask('layout', s);
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => setMsg(`${r.taskLabel} · ${e.message}`),
      };
      const res = await optimizeCoursLayoutForPdf({
        cfg,
        md: view.md,
        title: view.meta.chapitre || 'Cours Séquentia',
        matiere: view.meta.matiere,
        niveau: view.meta.niveau,
        userInstruction: repairInstruction,
      });
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      if (!res.changed) {
        setMsg(`Mise en page déjà équilibrée (${res.pagesAfter} page${res.pagesAfter > 1 ? 's' : ''} A4).`);
        return;
      }
      setUndoMd(view.md);
      setView((prev) => (prev ? { ...prev, md: res.md } : prev));
      setIllisibleCursor(0);
      setMsg(
        `Mise en page PDF optimisée par Gemini (${res.pagesBefore} → ${res.pagesAfter} page${res.pagesAfter > 1 ? 's' : ''} A4). Exporte le PDF ou annule en un clic.`,
      );
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setLayoutBusy(false);
    }
  };

  const runWikiEnrichWithGemini = async () => {
    if (!view) return;
    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour ajouter des liens Wikipédia.');
      return;
    }
    setWikiBusy(true);
    setMsg('');
    try {
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const r = resolveModelsForTask('lite_meta', s);
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => setMsg(`${r.taskLabel} · ${e.message}`),
      };
      const res = await enrichCoursWikipediaWithGemini({
        cfg,
        md: view.md,
        title: view.meta.chapitre || 'Cours Séquentia',
        matiere: view.meta.matiere,
      });
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      setWikiOverride(true);
      if (!res.changed) {
        setMsg('Les références principales sont déjà liées à Wikipédia.');
        return;
      }
      setUndoMd(view.md);
      setView((prev) => (prev ? { ...prev, md: res.md } : prev));
      setMsg(
        res.linkedCount > 0
          ? `${res.linkedCount} lien${res.linkedCount > 1 ? 's' : ''} Wikipédia ajouté${res.linkedCount > 1 ? 's' : ''} par Gemini.`
          : 'Liens Wikipédia mis à jour par Gemini.',
      );
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setWikiBusy(false);
    }
  };

  const wikiLinksActive = view ? (wikiOverride ?? isWikipediaFriendlyMatiere(view.meta.matiere)) : false;
  const coursToc = useMemo(() => (view ? extractCoursToc(view.md) : []), [view]);

  const total = lots.length ? lots[lots.length - 1].toPage : 0;
  const lotOf = lots.find((l) => page >= l.fromPage && page <= l.toPage);

  const handleFigureAction = useCallback(async (action: FigureActionPayload) => {
    if (!view) return;

    if (action.kind === 'switch') {
      setView((prev) => {
        if (!prev) return prev;
        const next = updateFigureInMarkdown(
          prev.md,
          { rawKind: 'block', blockIndex: action.blockIndex, caption: action.caption, desc: action.desc },
          (old) => ({ ...old, active: action.choice }),
        );
        return next.updated ? { ...prev, md: next.md } : prev;
      });
      return;
    }

    if (action.kind === 'crop') {
      setCropTarget({
        caption: action.caption,
        desc: action.desc,
        rawKind: action.rawKind,
        blockIndex: action.blockIndex,
        initialPage: inferFigurePage(rawMdForPagesRef.current || view.md, action.desc, page),
      });
      return;
    }

    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour générer un schéma vectoriel.');
      return;
    }
    const busyKey = action.rawKind === 'block' ? `block:${action.blockIndex}` : `${action.rawKind}:${action.desc}`;
    setGeneratingFigureKey(busyKey);
    setMsg('');
    try {
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const r = resolveModelsForTask('layout', s);
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: r.models,
        budget,
        task: r.task,
        taskLabel: r.taskLabel,
        reason: r.reason,
        onEvent: (e) => setMsg(`Schéma SVG — ${e.message}`),
      };
      const existingOriginalUrl =
        action.rawKind === 'block' ? findFigureOriginalInMarkdown(view.md, action.blockIndex) : undefined;
      const croppedBytes = parseDataUrlBytes(existingOriginalUrl);
      const sourceImage = croppedBytes
        ?? (lots.length > 0
          ? await captureSourcePageForGemini(lots, inferFigurePage(rawMdForPagesRef.current || view.md, action.desc, page))
          : undefined);
      const matNorm = (view.meta.matiere || '').toLowerCase();
      const discipline: PipelineDiscipline = /sii|si\b|ing[eé]nieur|m[eé]ca|cin[eé]mat/.test(matNorm)
        ? 'si'
        : /chimie/.test(matNorm)
          ? 'chimie'
          : /physique|optique|cristal/.test(matNorm)
            ? 'physique'
            : /math/.test(matNorm)
              ? 'maths'
              : 'auto';
      const result = await runUniversalFigurePipeline({
        cfg,
        description: action.desc || action.caption,
        caption: action.caption,
        matiere: view.meta.matiere,
        discipline,
        surroundingContext: extractFigureContext(view.md, action.desc),
        sourceImage,
        isCropped: Boolean(croppedBytes),
        qaMode: 'auto',
        onStatus: (m) => setMsg(m),
      });
      const svg = result.svg;
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      setUndoMd(view.md);
      let applied = false;
      setView((prev) => {
        if (!prev) return prev;
        const next = updateFigureInMarkdown(
          prev.md,
          { rawKind: action.rawKind, blockIndex: action.blockIndex, caption: action.caption, desc: action.desc },
          (old) => ({
            ...old,
            active: 'svg',
            caption: old.caption || action.desc || action.caption,
            svg,
          }),
        );
        applied = next.updated;
        return next.updated ? { ...prev, md: next.md } : prev;
      });
      const detail = result.visualQaVerdict === 'corrected'
        ? `vérifié et corrigé (${result.callsUsed} appels)`
        : result.autoExpanded
          ? `marges ajustées localement (${result.callsUsed} appel)`
          : `${result.callsUsed} appel${result.callsUsed > 1 ? 's' : ''}`;
      setMsg(
        applied
          ? `Schéma SVG généré · ${detail}.${croppedBytes ? ' Extrait original réutilisé.' : ''}`
          : 'Schéma généré, mais l’emplacement n’a pas pu être remplacé automatiquement.',
      );
    } catch (e) {
      setMsg(messageFor(e));
    } finally {
      setGeneratingFigureKey(null);
    }
  }, [view, lots, page]);

  const applyCroppedOriginal = (dataUrl: string) => {
    if (!view || !cropTarget) return;
    setUndoMd(view.md);
    setView((prev) => {
      if (!prev) return prev;
      const next = updateFigureInMarkdown(
        prev.md,
        { rawKind: cropTarget.rawKind, blockIndex: cropTarget.blockIndex, caption: cropTarget.caption, desc: cropTarget.desc },
        (old) => ({
          ...old,
          active: 'original',
          caption: old.caption || cropTarget.desc || cropTarget.caption,
          original: dataUrl,
        }),
      );
      return next.updated ? { ...prev, md: next.md } : prev;
    });
    setCropTarget(null);
    setMsg('Ton schéma original est enregistré. Tu peux basculer librement entre « Mon schéma » et « Schéma généré ».');
  };

  useEffect(() => {
    if (!view || readerOpen) return;
    const docKey = `${view.id ?? view.originalPath ?? 'draft'}:${rightPane}:${mobilePane}:${desktopLayout}:${wikiLinksActive}:${maskMode}:${lots.length}:${generatingFigureKey ?? ''}`;
    const immediate = docKey !== lastPreviewDocKeyRef.current || skipNextPreviewDebounceRef.current;
    lastPreviewDocKeyRef.current = docKey;
    skipNextPreviewDebounceRef.current = false;

    const runPreview = () => {
      const baseChecks = checkMarkdown(view.md, { matiere: view.meta.matiere, niveau: view.meta.niveau });
      if (preview.current) {
        const r = renderMarkdownPreview(preview.current, view.md, {
          wikipediaLinks: wikiLinksActive,
          matiere: view.meta.matiere,
          hidePageMarkers: true,
          interactiveFigures: true,
          maskMode,
          onFigureAction: (a) => { void handleFigureAction(a); },
          hasSource: lots.length > 0,
          generatingFigureKey,
        });
        setWikiLinkCount(r.wikiLinkCount);
        setMaskCount(r.maskableCount);
        setProblems([...baseChecks.filter((p) => p.code !== 'katex'), ...r.katexErrors.map((message): Problem => ({ code: 'katex', message }))]);
      } else {
        setProblems(baseChecks);
      }
    };

    if (immediate) {
      runPreview();
      return;
    }
    const timer = window.setTimeout(runPreview, 160);
    return () => window.clearTimeout(timer);
  }, [view, readerOpen, rightPane, mobilePane, desktopLayout, wikiLinksActive, maskMode, handleFigureAction, lots.length, generatingFigureKey]);

  useEffect(() => {
    if (!view || !readerOpen || !modalPreview.current) return;
    const r = renderMarkdownPreview(modalPreview.current, view.md, {
      wikipediaLinks: wikiLinksActive,
      matiere: view.meta.matiere,
      hidePageMarkers: true,
      interactiveFigures: true,
      maskMode,
      onFigureAction: (a) => { void handleFigureAction(a); },
      hasSource: lots.length > 0,
      generatingFigureKey,
    });
    setWikiLinkCount(r.wikiLinkCount);
    setMaskCount(r.maskableCount);
  }, [view, readerOpen, wikiLinksActive, maskMode, handleFigureAction, lots.length, generatingFigureKey]);

  useEffect(() => {
    setImgUrl('');
    if (!lotOf) return;
    if (lotOf.mime?.startsWith('image/')) {
      const u = URL.createObjectURL(new Blob([lotOf.data.slice()], { type: lotOf.mime }));
      setImgUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    if (canvas.current) void renderPdfPage(canvas.current, lotOf.data, page - lotOf.fromPage + 1).catch(() => setMsg("Impossible d'afficher la page source"));
  }, [lotOf, page, rightPane, mobilePane]);

  const save = async (statut: 'a_verifier' | 'verifie', force = false) => {
    if (!corpus || !view) return;
    setBusy(true); setMsg('');
    try {
      const autoCleanedMd = deduplicateCoursMarkdown(
        quickCleanCoursMarkdown(mergePdfScanPageBreaks(view.md), view.meta.chapitre || 'Cours'),
      ).md;
      const savedPath = await saveCours(corpus, { ...view.meta, statut }, autoCleanedMd, {
        baseSha: view.baseSha,
        force,
        oldPath: view.originalPath,
      });
      saveLastClassification({ matiere: view.meta.matiere, niveau: view.meta.niveau });
      let nextSha = view.baseSha;
      try {
        nextSha = (await corpus.readFile(savedPath)).sha;
      } catch { /* ignore */ }
      setView((prev) => (prev ? { ...prev, md: autoCleanedMd, originalPath: savedPath, baseSha: nextSha } : prev));
      if (view.id && db) { await queue().remove(view.id); await refresh(); }
      setConflict(null);
      setMsg(`Cours enregistré dans ta bibliothèque (${statut === 'verifie' ? 'vérifié' : 'à vérifier'})`);
    } catch (e) {
      if (e instanceof ConflictError) setConflict(statut);
      setMsg(e instanceof ConflictError ? 'Ce cours existe déjà. Écraser ou annuler' : messageFor(e, { source: 'gemini', offline: !navigator.onLine }));
    } finally { setBusy(false); }
  };

  if (!db) return <div className="card muted">Chargement…</div>;

  if (view) {
    const showSourceTab = lots.length > 0;
    const mobileTabOptions = showSourceTab
      ? ([
          { value: 'editer', label: 'Éditer' },
          { value: 'rendu', label: 'Rendu' },
          { value: 'source', label: 'Source' },
        ] as const)
      : ([
          { value: 'editer', label: 'Éditer' },
          { value: 'rendu', label: 'Rendu' },
        ] as const);
    const closeEditor = () => {
      setView(null);
      setLots([]);
      setUndoMd(null);
      setAuditStatus(null);
      setAuditNote(undefined);
      setConflict(null);
      setMsg('');
    };
    return (
      <div className="cours-editor-shell">
        <div className="card cours-header-card">
          <div className="cours-editor-exit-row">
            <div className="cours-editor-exit-meta">
              <b>Édition du cours</b>
              <span className="muted">{view.meta.chapitre || 'Sans titre'}</span>
            </div>
            <button type="button" className="btn ghost cours-close-editor-btn" onClick={closeEditor}>
              Fermer l’éditeur
            </button>
          </div>
          <RadialMatiereSelector
            compact
            value={view.meta.matiere}
            options={withCurrentOption(MATIERE_OPTIONS, view.meta.matiere)}
            onChange={(val) => { saveLastClassification({ matiere: val }); setWikiOverride(null); setView({ ...view, meta: { ...view.meta, matiere: val } }); }}
          />
          <SegmentedField
            label="Niveau"
            value={view.meta.niveau}
            primaryCount={6}
            options={withCurrentOption(NIVEAU_OPTIONS, view.meta.niveau)}
            onChange={(val) => { saveLastClassification({ niveau: val }); setView({ ...view, meta: { ...view.meta, niveau: val } }); }}
          />
          <div className="cours-chapter-field">
            <TextField
              label="Chapitre"
              value={view.meta.chapitre}
              onChange={(e) => setView({ ...view, meta: { ...view.meta, chapitre: e.target.value } })}
              onBlur={() => {
                const next = capitalizeFirst(view.meta.chapitre);
                if (next !== view.meta.chapitre) setView({ ...view, meta: { ...view.meta, chapitre: next } });
              }}
            />
          </div>
          {problems.length === 0 ? <Notice kind="ok">Tous les contrôles sont au vert.</Notice> : <Notice kind="error"><ul style={{ margin: 0, paddingLeft: 18 }}>{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul></Notice>}

          <CoursAuditDiff
            status={auditStatus}
            note={auditNote}
            beforeMd={undoMd}
            afterMd={view.md}
            busy={auditBusy || repairBusy || layoutBusy || wikiBusy}
            onRerunAudit={() => void runVisualAuditNow()}
            onRestoreBefore={undoMd !== null ? () => {
              setView({ ...view, md: undoMd });
              setUndoMd(null);
              setAuditStatus('clean');
              setAuditNote('Version précédente restaurée.');
              setMsg('Version précédente restaurée.');
            } : undefined}
          />

          <div className="cours-repair-bar" role="region" aria-label="Outils de réparation et appui programme">
            <div className="cours-repair-row">
              <input
                type="text"
                className="cours-repair-input"
                aria-label="Consigne de réparation ou de mise en page"
                placeholder="Consigne IA (optionnel) : ex. déchiffrer [illisible], aérer pour PDF A4…"
                value={repairInstruction}
                onChange={(e) => setRepairInstruction(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                disabled={repairBusy || layoutBusy || wikiBusy || auditBusy}
                onClick={() => void runRepairWithGemini()}
              >
                {repairBusy ? 'Réparation Gemini…' : 'Réparer / Enrichir avec Gemini'}
              </button>
            </div>
            <div className="cours-repair-subrow">
              {illisibleHits.length > 0 && (
                <button type="button" className="btn ghost expert-mini-btn" onClick={jumpToNextIllisible}>
                  Aller au prochain [illisible] ({illisibleHits.length})
                </button>
              )}
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                disabled={repairBusy || layoutBusy || wikiBusy || auditBusy}
                onClick={() => void runPdfLayoutWithGemini()}
              >
                {layoutBusy ? 'Mise en page PDF…' : 'Mise en page PDF (IA)'}
              </button>
              <ActionsMenu label="Plus d’outils ▾" buttonClassName="btn ghost expert-mini-btn" align="left">
                {(close) => (
                  <div className="lib-menu-group">
                    <span className="lib-menu-title">Nettoyage &amp; enrichissement</span>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        close();
                        cleanCoursQuick();
                      }}
                    >
                      Nettoyer résidus mécaniques
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={repairBusy || layoutBusy || wikiBusy || auditBusy}
                      onClick={() => {
                        close();
                        void runWikiEnrichWithGemini();
                      }}
                    >
                      {wikiBusy ? 'Liens Wikipédia…' : 'Lier à Wikipédia (IA)'}
                    </button>
                  </div>
                )}
              </ActionsMenu>
              {undoMd !== null && (
                <button
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => {
                    setView({ ...view, md: undoMd });
                    setUndoMd(null);
                    setMsg('Version précédente restaurée.');
                  }}
                >
                  Annuler la réparation
                </button>
              )}
            </div>
          </div>

          <details className="adv">
            <summary>
              {isProgramNiveau(view.meta.niveau) ? `Programme officiel ${getProgrammeLabel(view.meta.niveau)}` : 'Programme officiel'} &amp; manuels de référence
              {programCtrl.selectedProgramEntries.length > 0 || programCtrl.activeReferenceSelections.length > 0
                ? ` (${programCtrl.selectedProgramEntries.length} BO · ${programCtrl.activeReferenceSelections.length} PDF)`
                : ''}
            </summary>
            <div style={{ marginTop: 12 }}>
              <ProgramAndRefsPanel
                ctrl={programCtrl}
                niveau={view.meta.niveau}
                compareLabel={
                  isProgramNiveau(view.meta.niveau)
                    ? `Croise le cours avec le BO ${getProgrammeLabel(view.meta.niveau)} et les manuels joints pour lever les [illisible], corriger les hypothèses et signaler le hors-programme.`
                    : 'Croise le cours avec les manuels ou programmes joints pour lever les [illisible] et vérifier la précision des notions.'
                }
              />
            </div>
          </details>
        </div>

        <div className="cours-editor-top-controls">
          <div className="cours-mobile-tabs-wrap">
            <SlidingGroup
              ariaLabel="Vue de l’éditeur"
              value={mobilePane}
              options={mobileTabOptions}
              onChange={(v) => {
                const next = v as 'editer' | 'rendu' | 'source';
                setMobilePane(next);
                if (next === 'rendu' || next === 'source') setRightPane(next);
              }}
              className="cours-mobile-tabs"
            />
          </div>
          <div className="review-desktop-bar" role="group" aria-label="Disposition de l’éditeur de cours">
            <SlidingGroup
              ariaLabel="Disposition de l’éditeur de cours"
              value={desktopLayout}
              options={EDITOR_LAYOUT_OPTIONS}
              onChange={(v) => setDesktopLayout(v as 'split' | 'edit' | 'preview')}
            />
          </div>
        </div>

        <div className="cours-editor-split" data-layout={desktopLayout}>
          <div className={`card cours-edit-pane${mobilePane !== 'editer' ? ' is-mobile-hidden' : ''}`}>
            <div className="cours-insert-bar" role="toolbar" aria-label="Inserts pédagogiques rapides">
              {PRIMARY_INSERTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => insertAtCursor(item.snippet)}
                >
                  + {item.label}
                </button>
              ))}
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                onClick={() => setShowEditorScanner(true)}
              >
                + Scanner / Live Text
              </button>
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                disabled={appendBusy || repairBusy || layoutBusy || wikiBusy || auditBusy}
                onClick={() => appendInputRef.current?.click()}
                title="Ajouter la suite du chapitre (PDF, photos ou fichier texte) à la fin de ce cours"
              >
                {appendBusy ? 'Ajout des pages…' : '+ Ajouter des pages'}
              </button>
              <input
                ref={appendInputRef}
                type="file"
                multiple
                accept="application/pdf,image/*,.md,.tex,.txt"
                hidden
                onChange={(e) => void appendPagesToOpenCours(e.target.files)}
              />
              <ActionsMenu label="+ Plus d’inserts ▾" buttonClassName="btn ghost expert-mini-btn" align="left">
                {(close) => (
                  <div className="lib-menu-group">
                    <span className="lib-menu-title">Blocs &amp; formats</span>
                    {MORE_INSERTS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          close();
                          insertAtCursor(item.snippet);
                        }}
                      >
                        + {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </ActionsMenu>
            </div>

            {showEditorScanner && (
              <DocumentScanner
                title="Insérer un scan ou Live Text dans ce cours"
                onCompleteFiles={async (files) => {
                  await onFiles(files);
                  setShowEditorScanner(false);
                }}
                onCompleteText={(txt) => insertAtCursor(`\n${txt}\n`)}
                onClose={() => setShowEditorScanner(false)}
              />
            )}

            <label className="cours-md-label">
              <span>Texte du cours (Markdown & LaTeX)</span>
              <textarea
                ref={editorRef}
                className="cours-md-textarea"
                rows={18}
                value={view.md}
                onChange={(e) => setView({ ...view, md: e.target.value })}
              />
            </label>

            <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
              <FxButton fx="shine" className="btn" disabled={busy || !corpus || !view.meta.chapitre.trim() || problems.some((p) => p.code === 'katex')} onClick={() => void save('verifie')}>Valider le cours</FxButton>
              <button className="btn ghost" disabled={busy || !corpus || !view.meta.chapitre.trim()} onClick={() => void save('a_verifier')}>Enregistrer sans valider</button>
              <button type="button" className="btn ghost" onClick={() => setPdfExportOpen(true)}>Exporter le rendu en PDF</button>
              {onCreateAnki && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => onCreateAnki({ title: view.meta.chapitre || 'Cours', matiere: view.meta.matiere, markdown: view.md })}
                >
                  Créer des flashcards
                </button>
              )}
              <span className="sp" />
              {conflict && <button onClick={() => void save(conflict, true)}>Écraser le cours existant</button>}
              <button type="button" className="btn ghost cours-close-editor-btn" onClick={closeEditor}>
                Fermer l’éditeur
              </button>
              <ActionsMenu label="Autres ▾">
                {(close) => (
                  <div className="lib-menu-group">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        close();
                        printCours({
                          title: extractCoursTitle(view.md, view.meta.chapitre || 'Cours'),
                          matiere: view.meta.matiere,
                          md: view.md,
                          pdfStyle: getSettings().coursPdfStyle,
                        });
                      }}
                    >
                      Imprimer
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        close();
                        setReaderOpen(true);
                      }}
                    >
                      Mode lecture plein écran
                    </button>
                  </div>
                )}
              </ActionsMenu>
            </div>
            {msg && <Notice kind={msg.startsWith('Cours enregistré') || msg.includes('enregistré') || msg.includes('réparé') || msg.includes('auto-corrigé') || msg.includes('optimisée') || msg.includes('Wikipédia') ? 'ok' : 'info'}>{msg}</Notice>}
          </div>

          <div className={`card cours-live-pane${mobilePane === 'editer' ? ' is-mobile-hidden' : ''}`}>
            <div className="cours-live-head">
              <h3 className="page-title" style={{ margin: 0 }}>
                {rightPane === 'source' && showSourceTab ? 'Page source' : 'Rendu KaTeX en direct'}
              </h3>
              {showSourceTab && (
                <SlidingGroup
                  ariaLabel="Panneau de droite"
                  value={rightPane}
                  options={RIGHT_PANE_OPTIONS}
                  onChange={(v) => {
                    const next = v as 'rendu' | 'source';
                    setRightPane(next);
                    setMobilePane(next);
                  }}
                />
              )}
            </div>

            {rightPane === 'source' && showSourceTab ? (
              <div>
                {total > 0 && (
                  <div className="toolbar">
                    <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédente</button>
                    <span className="muted tabular" aria-live="polite">Page {page} sur {total}</span>
                    <button disabled={page >= total} onClick={() => setPage(page + 1)}>Suivante</button>
                  </div>
                )}
                {imgUrl ? <img src={imgUrl} alt={`Page ${page}`} style={{ maxWidth: '100%' }} /> : lotOf ? <canvas ref={canvas} style={{ maxWidth: '100%' }} /> : <p>Pas de page source.</p>}
              </div>
            ) : (
              <div className="cours-rendered-wrap">
                <CoursReaderControls
                  fontStep={fontStep}
                  onFontStep={setFontStep}
                  wikiActive={wikiLinksActive}
                  wikiCount={wikiLinkCount}
                  onToggleWiki={() => setWikiOverride(!wikiLinksActive)}
                  maskMode={maskMode}
                  maskCount={maskCount}
                  onToggleMask={() => setMaskMode((v) => !v)}
                  onRevealAll={() => setAllSpoilersOpen(preview.current, true)}
                  onHideAll={() => setAllSpoilersOpen(preview.current, false)}
                  onOpenModal={() => setReaderOpen(true)}
                />
                <AnnotationPdfBar />
                <AbbreviationBanner />
                <CoursToc entries={coursToc} containerRef={preview} />
                <div ref={preview} className="md-preview cours-live-preview cours-reader-surface" data-font-step={fontStep} />
              </div>
            )}
          </div>
        </div>
        <CoursReaderModal
          open={readerOpen}
          title={extractCoursTitle(view.md, view.meta.chapitre || 'Cours')}
          subtitle={view.meta.matiere}
          toc={coursToc}
          fontStep={fontStep}
          onFontStep={setFontStep}
          wikiActive={wikiLinksActive}
          wikiCount={wikiLinkCount}
          onToggleWiki={() => setWikiOverride(!wikiLinksActive)}
          maskMode={maskMode}
          maskCount={maskCount}
          onToggleMask={() => setMaskMode((v) => !v)}
          onRevealAll={() => setAllSpoilersOpen(modalPreview.current, true)}
          onHideAll={() => setAllSpoilersOpen(modalPreview.current, false)}
          previewRef={modalPreview}
          onClose={() => setReaderOpen(false)}
        />
        <PdfExportModal
          target={
            pdfExportOpen
              ? {
                  kind: 'cours',
                  title: extractCoursTitle(view.md, view.meta.chapitre || 'Cours Séquentia'),
                  matiere: view.meta.matiere,
                  md: view.md,
                }
              : null
          }
          onClose={() => setPdfExportOpen(false)}
        />
        <FigureCropModal
          open={cropTarget !== null}
          title={cropTarget?.caption || cropTarget?.desc || 'Figure du cours'}
          lots={lots}
          initialPage={cropTarget?.initialPage ?? page}
          onCrop={applyCroppedOriginal}
          onClose={() => setCropTarget(null)}
        />
      </div>
    );
  }

  return (
    <div className="cours-shell">
      <AbbreviationBanner />
      <div className="card cours-import-card">
        <Section title="Quel cours ?">
          <RadialMatiereSelector
            compact
            value={meta.matiere}
            options={withCurrentOption(MATIERE_OPTIONS, meta.matiere)}
            onChange={(val) => { saveLastClassification({ matiere: val }); setMeta({ ...meta, matiere: val }); }}
          />
          <SegmentedField
            label="Niveau"
            value={meta.niveau}
            primaryCount={6}
            options={withCurrentOption(NIVEAU_OPTIONS, meta.niveau)}
            onChange={(val) => { saveLastClassification({ niveau: val }); setMeta({ ...meta, niveau: val }); }}
          />
          <div className="cours-chapter-field">
            <TextField
              label="Chapitre"
              hint="Astuce : tape #cdp suivi d’un mot-clé pour chercher un document dans ton flux RSS."
              value={meta.chapitre}
              onChange={(e) => setMeta({ ...meta, chapitre: e.target.value })}
              onBlur={() => {
                if (/#cdp/i.test(meta.chapitre)) return;
                const next = capitalizeFirst(meta.chapitre);
                if (next !== meta.chapitre) setMeta({ ...meta, chapitre: next });
              }}
            />
            <CdpRssInlinePicker
              value={meta.chapitre}
              busy={busy}
              onSelect={(item, clean) => { void useRssInCours(item, clean); }}
              onSelectMany={(items, clean) => { void useManyRssInCours(items, clean); }}
              onDismiss={(clean) => setMeta({ ...meta, chapitre: clean })}
            />
          </div>
        </Section>
        <Section title="D’où vient-il ?" hint="PDF, photos ou fichiers texte sont découpés en lots, transcrits puis contrôlés.">
          <div className="drop-row">
            <label className="drop">
              <FolderOpen weight="fill" size={22} aria-hidden="true" className="icon-neon-hover" />
              <div><b>Choisir dans Fichiers</b><span>PDF, images, .md, .tex, .txt</span></div>
              <input type="file" multiple accept="application/pdf,image/*,.md,.tex,.txt" onChange={(e) => void onFiles(e.target.files)} />
            </label>
            <label className="drop">
              <Camera weight="fill" size={22} aria-hidden="true" className="icon-neon-hover" />
              <div><b>Prendre une photo</b><span>Appareil photo de l’iPad / iPhone</span></div>
              <input type="file" accept="image/*" capture="environment" onChange={(e) => void onFiles(e.target.files)} />
            </label>
          </div>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            <button type="button" className="btn ghost" onClick={() => setShowScanner(true)}>
              Scanner (iPhone / iPad)
            </button>
            <button type="button" className="btn ghost" onClick={() => setShowDrive((v) => !v)}>
              {showDrive ? 'Masquer Google Drive' : 'Importer depuis Google Drive'}
            </button>
          </div>
          {showScanner && (
            <DocumentScanner
              title="Scanner un cours (iPhone / iPad)"
              onCompleteFiles={async (files) => { await onFiles(files); }}
              onCompleteText={(txt) => setPasted((prev) => (prev ? `${prev}\n\n${txt}` : txt))}
              onClose={() => setShowScanner(false)}
            />
          )}
          {showDrive && (
            <DrivePickerPanel
              drive={drive}
              onImport={async (imported) => { await onFiles(imported); }}
              onClose={() => setShowDrive(false)}
            />
          )}
          <TextArea label="Ou coller du texte" rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} />
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button className="btn" disabled={!pasted.trim()} onClick={() => {
              rawMdForPagesRef.current = pasted;
              const nextChap = meta.chapitre || 'Cours collé';
              const autoMd = deduplicateCoursMarkdown(quickCleanCoursMarkdown(mergePdfScanPageBreaks(pasted), nextChap)).md;
              setView({ id: null, meta: { ...meta, chapitre: nextChap, source: 'texte collé' }, md: autoMd });
              setLots([]);
              setUndoMd(autoMd !== pasted ? mergePdfScanPageBreaks(pasted) : null);
              setIllisibleCursor(0);
              setRightPane('rendu');
            }}>Utiliser ce texte</button>
            <span className="sp" />
            <ModelSwitch compact />
            <Quota used={used} />
          </div>
        </Section>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={mergeMultiPdfs}
            onChange={(e) => setMergeMultiPdfs(e.target.checked)}
          />
          <span>
            <b>Fusionner plusieurs PDF en un seul cours</b>
            <small className="muted" style={{ display: 'block' }}>
              Si tu sélectionnes plusieurs PDF à la fois, leurs pages sont rassemblées à la suite (numérotation continue) dans un seul import.
            </small>
          </span>
        </label>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={presortBlankPages}
            onChange={(e) => setPresortBlankPages(e.target.checked)}
          />
          <span>
            <b>Écarter les pages blanches avant OCR</b>
            <small className="muted" style={{ display: 'block' }}>
              Analyse rapide locale (texte + miniature) pour éviter d’envoyer à l’IA des pages vierges ; les scans manuscrits sont toujours conservés.
            </small>
          </span>
        </label>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={autoAuditFinal}
            onChange={(e) => setAutoAuditFinal(e.target.checked)}
          />
          <span>
            <b>Auto-contrôle du rendu final par Gemini après le scan</b>
            <small className="muted" style={{ display: 'block' }}>
              Transmet automatiquement à l’IA une copie du rendu final avant affichage pour qu’elle corrige d’elle-même les formules, résidus et passages [illisible].
            </small>
          </span>
        </label>

        <details className="adv">
          <summary>
            {isProgramNiveau(meta.niveau) ? `Programme officiel ${getProgrammeLabel(meta.niveau)}` : 'Programme officiel'} &amp; manuels de référence (appui transcription)
            {programCtrl.selectedProgramEntries.length > 0 || programCtrl.activeReferenceSelections.length > 0
              ? ` · ${programCtrl.selectedProgramEntries.length} BO · ${programCtrl.activeReferenceSelections.length} PDF`
              : ''}
          </summary>
          <div style={{ marginTop: 12 }}>
            <ProgramAndRefsPanel
              ctrl={programCtrl}
              niveau={meta.niveau}
              compareLabel={
                isProgramNiveau(meta.niveau)
                  ? `Fournit le BO ${getProgrammeLabel(meta.niveau)} et tes manuels à Gemini pendant la transcription pour résoudre les symboles ambigus et réduire les [illisible].`
                  : 'Fournit tes manuels et programmes à Gemini pendant la transcription pour clarifier les notions et réduire les [illisible].'
              }
            />
          </div>
        </details>
      </div>
      {msg && <Notice kind={/impossible|refus|échec|erreur/i.test(msg) ? 'error' : 'info'}>{msg}</Notice>}
      {!msg && finished && (
        <Notice kind={finished.outcome === 'ok' ? 'ok' : 'error'} action={<button onClick={() => dismissJob(finished.kind)}>Fermer</button>}>{finished.message}</Notice>
      )}
      <h2 className="h2">Imports en cours <small className="tabular">{rows.length > 0 ? `${rows.length}` : ''}</small></h2>
      {rows.length === 0 && <Empty title="Aucun import">Dépose un PDF ou des photos ci-dessus : la progression de chaque lot s’affichera ici.</Empty>}
      {job && (job.state === 'running' || job.state === 'waiting') && (
        <div className="card"><LiveProgress job={job} onResume={resumeNow} onCancel={cancelAuto} /></div>
      )}
      <ul className="rows cours-import-rows">
      {rows.map((r) => {
        const bad = r.lots.filter((l) => l.state === 'suspect' || l.state === 'failed').length;
        const ok = r.lots.filter((l) => l.state === 'ok').length;
        const stateOf = (l: LotInfo, i: number) => (runningId === r.id && i === r.done && l.state === 'pending' ? 'running' as const : l.state);
        return (
          <li key={r.id} className="card cours-import-item" style={{ marginBottom: 0 }}>
            <div className="rowcard" style={{ padding: 0, background: 'transparent', border: 0 }}>
              <div className="what">
                <b>{r.meta?.chapitre ?? r.id}</b>
                <small>{r.meta?.source} · {r.done} sur {r.total} lots</small>
                {r.done < r.total && (
                  <small className="muted" style={{ display: 'block' }}>
                    {formatImportEstimate(
                      estimateCoursImport({
                        pendingLots: r.total - r.done,
                        autoAudit: autoAuditFinal,
                        remainingDayQuota,
                      }),
                    )}
                  </small>
                )}
              </div>
              <div className="acts">
                <button className="btn" disabled={busy || jobBusy || r.done >= r.total} onClick={() => void run(r.id, r.meta?.chapitre ?? r.id)}>{r.done === 0 ? 'Lancer' : 'Reprendre'}</button>
                <button disabled={r.done === 0} onClick={() => void openReview(r.id)}>Relire</button>
                <button onClick={async () => { await queue().remove(r.id); await refresh(); }}>Supprimer</button>
              </div>
            </div>
            <SegmentBar label={`${r.done} lots traités sur ${r.total}, ${bad} à contrôler`} segments={r.lots.map((l, i) => ({ state: stateOf(l, i), title: `Lot ${i + 1}` }))} />
            <details className="adv" style={{ marginTop: 8, paddingTop: 8 }} open={bad > 0}>
              <summary>{ok} lot{ok > 1 ? 's' : ''} vérifié{ok > 1 ? 's' : ''}{bad > 0 ? `, ${bad} à contrôler` : ''}</summary>
              <ul className="lots">
                {r.lots.map((l, i) => (
                  <li key={i}>
                    <StatusBadge state={stateOf(l, i)} />
                    <span>Lot {i + 1} (p. {l.fromPage}-{l.toPage})</span>
                    <span className="note">{describeLot(l)}</span>
                    {i < r.done && l.state !== 'pending' && (
                      <button
                        className="btn ghost"
                        style={{ minHeight: 36, padding: '0 16px', fontSize: 14 }}
                        disabled={busy || jobBusy}
                        onClick={() => void rerunLot(r.id, i, r.meta?.chapitre ?? r.id)}
                      >
                        {l.state === 'suspect' || l.state === 'failed' ? 'Relancer ce lot' : 'Relancer'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
      </ul>
      <AttemptLog refreshKey={`${msg}|${rows.length}|${job?.state}|${job?.step}`} />
    </div>
  );
}
