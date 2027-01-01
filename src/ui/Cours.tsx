import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadLastClassification,
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { printCours } from '../lib/export/coursPdf';
import type { Lot } from '../lib/cours/chunk';
import { checkMarkdown } from '../lib/cours/checks';
import { estimateCoursImport, formatImportEstimate } from '../lib/cours/estimate';
import { extractFigureContext, findFigureOriginalInMarkdown, inferFigurePage, updateFigureInMarkdown, type FigureActionPayload } from '../lib/cours/figureBlocks';
import { inspectSvgGeometry, parseDataUrlBytes, runUniversalFigurePipeline, type PipelineDiscipline } from '../lib/cours/figureQuality';
import { showFigureInlineError, syncFigureBusyState } from '../lib/cours/figureSvg';
import { addSvgFeedback } from '../lib/cours/svgLibrary';
import { deduplicateCoursMarkdown } from '../lib/cours/mathPdfKit';
import { extractCoursTitle, extractCoursToc, mergePdfScanPageBreaks, renderMarkdownPreview, setAllSpoilersOpen } from '../lib/cours/preview';
import type { LotInfo } from '../lib/cours/queue';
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
import { ConflictError } from '../lib/errors';
import { RequestBudget } from '../lib/gemini/budget';
import { type RobustCfg } from '../lib/gemini/robust';
import { resolveModelsForTask } from '../lib/gemini/router';
import { dismissJob } from '../lib/jobs/store';
import type { Db } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Problem } from '../lib/types';
import AbbreviationBanner from './AbbreviationBanner';
import ActionsMenu, { type ActionsMenuSection } from './ActionsMenu';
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
import { Empty, Notice, Section, capitalizeFirst } from './kit';
import LiveProgress from './LiveProgress';
import { messageFor } from './messages';
import SlidingGroup from './SlidingGroup';
import ProgramAndRefsPanel, { useProgramAndRefs } from './ProgramAndRefsPanel';
import ShareBundleModal from './ShareBundleModal';
import { cancelAuto, resumeNow } from './runCours';
import { SegmentBar, StatusBadge, describeLot } from './status';
import { useDriveAuth } from './useDriveAuth';
import { useJob } from './useJobs';
import {
  captureSourcePageForGemini,
  EDITOR_LAYOUT_OPTIONS,
  MORE_INSERTS,
  PRIMARY_INSERTS,
  renderPdfPage,
  RIGHT_PANE_OPTIONS,
  type CoursEditSeed,
  type CoursMetaDraft,
  type CoursView,
} from './cours/coursHelpers';
import { useImportPipeline } from './cours/useImportPipeline';

export type { CoursEditSeed };
type Meta = CoursMetaDraft;
type View = CoursView;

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
  const [pasted, setPasted] = useState('');
  const [view, setView] = useState<View | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [page, setPage] = useState(1);
  const [conflict, setConflict] = useState<'a_verifier' | 'verifie' | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const modalPreview = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const viewMdRef = useRef<string>('');
  viewMdRef.current = view?.md ?? '';
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const rawMdForPagesRef = useRef<string>('');
  const lastPreviewDocKeyRef = useRef<string>('');
  const skipNextPreviewDebounceRef = useRef<boolean>(false);
  const [imgUrl, setImgUrl] = useState('');
  const [showDrive, setShowDrive] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showEditorScanner, setShowEditorScanner] = useState(false);
  const [appendBannerOpen, setAppendBannerOpen] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const [shareImportOpen, setShareImportOpen] = useState(false);
  const figureActionBusyRef = useRef<boolean>(false);
  const figureBusyKeyRef = useRef<string | null>(null);
  const figureBusyStatusRef = useRef<string>('');
  const pendingFigureAnchorRef = useRef<string | null>(null);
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

  const {
    rows,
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
    dequeueRun,
    queuedIds,
    rerunLot,
    useRssInCours,
    useManyRssInCours,
  } = useImportPipeline({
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
    resolveProgramContext: programCtrl.resolveContext,
    jobStep: job?.step,
    jobState: job?.state,
    onQueueChange,
  });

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
    setAppendBannerOpen(Boolean(initialEdit.appendPrompt));
    setMsg(
      initialEdit.appendPrompt
        ? 'Cours ouvert — ajoute la suite du chapitre (PDF, photos ou texte).'
        : '',
    );
    setRightPane('rendu');
    setMobilePane('editer');
    if (typeof window !== 'undefined' && window.innerWidth <= 959) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    onEditConsumed?.();
  }, [initialEdit, onEditConsumed]);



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

  const validateQueuedCours = async (id: string, title: string) => {
    if (!corpus || !db) return;
    setBusy(true);
    setMsg('');
    try {
      const q = queue();
      const loadedMd = await q.markdown(id);
      const loadedMeta = ((await db.get(`import-meta:${id}`)) as Meta | undefined) ?? meta;
      const autoCleanedMd = deduplicateCoursMarkdown(
        quickCleanCoursMarkdown(mergePdfScanPageBreaks(loadedMd), loadedMeta.chapitre || title || 'Cours'),
      ).md;
      await saveCours(corpus, { ...loadedMeta, statut: 'verifie' }, autoCleanedMd, { force: false });
      saveLastClassification({ matiere: loadedMeta.matiere, niveau: loadedMeta.niveau });
      dequeueRun(id);
      await q.remove(id);
      await refresh();
      setMsg(`« ${loadedMeta.chapitre || title} » validé et ajouté à ta bibliothèque.`);
    } catch (e) {
      if (e instanceof ConflictError) {
        await openReview(id);
        setConflict('verifie');
        setMsg('Ce cours existe déjà dans ta bibliothèque : confirme l’écrasement ou modifie le titre.');
      } else {
        setMsg(messageFor(e, { source: 'gemini', offline: !navigator.onLine }));
      }
    } finally {
      setBusy(false);
    }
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

  const applyFigureBusy = useCallback((busyKey: string | null, statusText?: string) => {
    figureBusyKeyRef.current = busyKey;
    figureBusyStatusRef.current = statusText ?? '';
    syncFigureBusyState(preview.current, busyKey, statusText);
    syncFigureBusyState(modalPreview.current, busyKey, statusText);
  }, []);

  const applyFigureError = useCallback((busyKey: string, errorText: string) => {
    showFigureInlineError(preview.current, busyKey, errorText);
    showFigureInlineError(modalPreview.current, busyKey, errorText);
  }, []);

  const handleFigureAction = useCallback(async (action: FigureActionPayload) => {
    if (!view) return;

    if (action.kind === 'switch') {
      if (action.choice === 'original' && action.previousSvg) {
        const qa = inspectSvgGeometry(action.previousSvg);
        addSvgFeedback({
          kind: 'rejected',
          label: action.desc || action.caption,
          discipline: view.meta.matiere,
          reason: 'L’étudiant a préféré le schéma original',
          issues: qa.issues,
        });
      }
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

    if (action.kind === 'feedback') {
      const qaIssues = action.verdict === 'rejected' && action.svg
        ? inspectSvgGeometry(action.svg).issues
        : undefined;
      addSvgFeedback({
        kind: action.verdict,
        label: action.desc || action.caption,
        discipline: view.meta.matiere,
        reason: action.reason,
        svg: action.verdict === 'approved' ? action.svg : undefined,
        issues: qaIssues,
      });
      if (action.verdict === 'approved') {
        setMsg('Schéma ajouté à ta bibliothèque d’exemples SVG.');
        return;
      }
      if (!action.regenerate) {
        setMsg('Refus enregistré : l’IA l’évitera aux prochaines générations.');
        return;
      }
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

    if (action.kind === 'generate' && action.previousSvg) {
      const qa = inspectSvgGeometry(action.previousSvg);
      addSvgFeedback({
        kind: 'rejected',
        label: action.desc || action.caption,
        discipline: view.meta.matiere,
        reason: action.rejectionReason || 'Régénération demandée par l’étudiant',
        issues: qa.issues,
      });
    }

    // Verrou synchrone anti double-clic : empêche deux générations parallèles et un double appel quota
    if (figureActionBusyRef.current) return;

    const busyKey = action.rawKind === 'block' ? `block:${action.blockIndex}` : `${action.rawKind}:${action.desc}`;
    const s = getSettings();
    if (!s.geminiKey) {
      const noKeyMsg = 'Ajoute ta clé Gemini dans Réglages pour générer un schéma.';
      applyFigureError(busyKey, noKeyMsg);
      setMsg(noKeyMsg);
      return;
    }

    figureActionBusyRef.current = true;
    applyFigureBusy(busyKey, 'Régénération du schéma SVG…');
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
        onEvent: (e) => applyFigureBusy(busyKey, `Schéma SVG — ${e.message}`),
      };
      const currentMd = viewMdRef.current || view.md;
      const existingOriginalUrl =
        action.rawKind === 'block' ? findFigureOriginalInMarkdown(currentMd, action.blockIndex) : undefined;
      const croppedBytes = parseDataUrlBytes(existingOriginalUrl);
      const sourceImage = croppedBytes
        ?? (lots.length > 0
          ? await captureSourcePageForGemini(lots, inferFigurePage(rawMdForPagesRef.current || currentMd, action.desc, page))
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
        surroundingContext: extractFigureContext(currentMd, action.desc),
        sourceImage,
        isCropped: Boolean(croppedBytes),
        qaMode: sourceImage ? 'always' : 'auto',
        onStatus: (m) => applyFigureBusy(busyKey, m),
      });
      const svg = result.svg;
      const u = budget.used();
      setUsed(`${u.day}/${u.limit}`);
      const latestMd = viewMdRef.current || currentMd;
      const next = updateFigureInMarkdown(
        latestMd,
        { rawKind: action.rawKind, blockIndex: action.blockIndex, caption: action.caption, desc: action.desc },
        (old) => ({
          ...old,
          active: 'svg',
          caption: old.caption || action.desc || action.caption,
          svg,
        }),
      );
      if (next.updated) {
        pendingFigureAnchorRef.current = busyKey;
        skipNextPreviewDebounceRef.current = true;
        setUndoMd(latestMd);
        viewMdRef.current = next.md;
        setView((prev) => (prev ? { ...prev, md: next.md } : prev));
      } else {
        applyFigureError(busyKey, 'Schéma généré, mais l’emplacement n’a pas pu être remplacé automatiquement.');
      }
      setMsg(
        next.updated
          ? `Schéma SVG mis à jour${croppedBytes ? ' (extrait original réutilisé)' : ''}.`
          : 'Schéma généré, mais l’emplacement n’a pas pu être remplacé automatiquement.',
      );
    } catch (e) {
      const errMsg = messageFor(e);
      applyFigureError(busyKey, errMsg);
      setMsg(errMsg);
    } finally {
      figureActionBusyRef.current = false;
      applyFigureBusy(null);
    }
  }, [view, lots, page, applyFigureBusy, applyFigureError]);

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

  const renderWithScrollAnchor = useCallback(<T,>(container: HTMLElement, anchorKey: string | null, run: () => T): T => {
    const findScrollParent = (el: HTMLElement | null): HTMLElement | null => {
      let cur = el?.parentElement ?? null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        if (/(auto|scroll)/.test(st.overflowY) && cur.scrollHeight > cur.clientHeight + 2) return cur;
        cur = cur.parentElement;
      }
      return null;
    };
    const scrollParent = findScrollParent(container);
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY;
    const prevHeight = container.offsetHeight;
    const prevMinHeight = container.style.minHeight;
    const figsBefore = [...container.querySelectorAll<HTMLElement>('figure[data-figure-busy-key]')];
    const anchorIdx = anchorKey ? figsBefore.findIndex((f) => f.dataset.figureBusyKey === anchorKey) : -1;
    const anchorTopBefore = anchorIdx >= 0 ? figsBefore[anchorIdx].getBoundingClientRect().top : null;

    if (prevHeight > 0) container.style.minHeight = `${prevHeight}px`;
    const result = run();
    if (figureBusyKeyRef.current) {
      syncFigureBusyState(container, figureBusyKeyRef.current, figureBusyStatusRef.current);
    }

    if (anchorKey) {
      const figsAfter = [...container.querySelectorAll<HTMLElement>('figure[data-figure-busy-key]')];
      const matchAfter = figsAfter.find((f) => f.dataset.figureBusyKey === anchorKey)
        ?? (anchorIdx >= 0 && anchorIdx < figsAfter.length ? figsAfter[anchorIdx] : undefined);
      if (matchAfter && anchorTopBefore !== null) {
        const delta = matchAfter.getBoundingClientRect().top - anchorTopBefore;
        if (Math.abs(delta) > 1) {
          if (scrollParent) scrollParent.scrollTop += delta;
          else window.scrollBy({ top: delta, behavior: 'auto' });
        }
      } else if (scrollParent) {
        scrollParent.scrollTop = prevScrollTop;
      } else {
        window.scrollTo({ top: prevScrollTop, behavior: 'auto' });
      }
    }

    window.requestAnimationFrame(() => {
      container.style.minHeight = prevMinHeight;
    });
    return result;
  }, []);

  useEffect(() => {
    if (!view || readerOpen) return;
    const docKey = `${view.id ?? view.originalPath ?? 'draft'}:${rightPane}:${mobilePane}:${desktopLayout}:${wikiLinksActive}:${maskMode}:${lots.length}`;
    const immediate = docKey !== lastPreviewDocKeyRef.current || skipNextPreviewDebounceRef.current;
    lastPreviewDocKeyRef.current = docKey;
    skipNextPreviewDebounceRef.current = false;

    const runPreview = () => {
      const baseChecks = checkMarkdown(view.md, { matiere: view.meta.matiere, niveau: view.meta.niveau });
      if (preview.current) {
        const anchorKey = pendingFigureAnchorRef.current;
        pendingFigureAnchorRef.current = null;
        const r = renderWithScrollAnchor(preview.current, anchorKey, () =>
          renderMarkdownPreview(preview.current!, view.md, {
            wikipediaLinks: wikiLinksActive,
            matiere: view.meta.matiere,
            hidePageMarkers: true,
            interactiveFigures: true,
            maskMode,
            onFigureAction: (a) => { void handleFigureAction(a); },
            hasSource: lots.length > 0,
            generatingFigureKey: figureBusyKeyRef.current,
          }),
        );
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
  }, [view, readerOpen, rightPane, mobilePane, desktopLayout, wikiLinksActive, maskMode, handleFigureAction, lots.length, renderWithScrollAnchor]);

  useEffect(() => {
    if (!view || !readerOpen || !modalPreview.current) return;
    const anchorKey = pendingFigureAnchorRef.current;
    pendingFigureAnchorRef.current = null;
    const r = renderWithScrollAnchor(modalPreview.current, anchorKey, () =>
      renderMarkdownPreview(modalPreview.current!, view.md, {
        wikipediaLinks: wikiLinksActive,
        matiere: view.meta.matiere,
        hidePageMarkers: true,
        interactiveFigures: true,
        maskMode,
        onFigureAction: (a) => { void handleFigureAction(a); },
        hasSource: lots.length > 0,
        generatingFigureKey: figureBusyKeyRef.current,
      }),
    );
    setWikiLinkCount(r.wikiLinkCount);
    setMaskCount(r.maskableCount);
  }, [view, readerOpen, wikiLinksActive, maskMode, handleFigureAction, lots.length, renderWithScrollAnchor]);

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
            <div className="cours-editor-exit-acts">
              <button
                type="button"
                className="btn ghost expert-mini-btn cours-top-append-btn"
                disabled={appendBusy || repairBusy || layoutBusy || wikiBusy || auditBusy}
                onClick={() => appendInputRef.current?.click()}
                title="Ajouter la suite du chapitre (PDF, photos ou texte) à ce cours"
              >
                {appendBusy ? 'Ajout…' : '+ Pages'}
              </button>
              <button type="button" className="btn ghost cours-close-editor-btn" onClick={closeEditor}>
                Fermer
              </button>
            </div>
          </div>
          <input
            ref={appendInputRef}
            type="file"
            multiple
            accept="application/pdf,image/*,.md,.tex,.txt"
            hidden
            onChange={(e) => {
              setAppendBannerOpen(false);
              void appendPagesToOpenCours(e.target.files);
            }}
          />
          {appendBannerOpen && (
            <div className="cours-append-banner" role="region" aria-label="Compléter ce cours">
              <div className="cours-append-banner-text">
                <b>Compléter ce cours</b>
                <span className="muted">Ajoute la suite du chapitre (PDF, photos ou texte) à la fin du cours.</span>
              </div>
              <div className="cours-append-banner-acts">
                <button
                  type="button"
                  className="btn"
                  disabled={appendBusy || repairBusy || layoutBusy || wikiBusy || auditBusy}
                  onClick={() => appendInputRef.current?.click()}
                >
                  {appendBusy ? 'Ajout des pages…' : 'Choisir PDF / photos'}
                </button>
                <button
                  type="button"
                  className="btn ghost expert-mini-btn"
                  onClick={() => setAppendBannerOpen(false)}
                >
                  Masquer
                </button>
              </div>
            </div>
          )}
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
              Programme &amp; manuels de référence
            </summary>
            <div style={{ marginTop: 12 }}>
              <ProgramAndRefsPanel
                ctrl={programCtrl}
                niveau={view.meta.niveau}
                compareLabel="Croise le cours avec tes manuels et le programme pour corriger les notations."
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
              <ActionsMenu
                label="+ Plus d’inserts ▾"
                buttonClassName="btn ghost expert-mini-btn"
                align="left"
                sections={([
                  {
                    id: 'blocs',
                    title: 'Blocs & maths',
                    subtitle: 'Propriété, exemple, piège, formule, tableau',
                    render: (close) => (
                      <>
                        {MORE_INSERTS.filter((i) => ['Propriété', 'Exemple', 'Piège', 'Formule $$', 'Tableau'].includes(i.label)).map((item) => (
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
                      </>
                    ),
                  },
                  {
                    id: 'schemas',
                    title: 'Graphes, chimie & SI',
                    subtitle: 'Graphes, molécules, Bode, blocs, liaisons',
                    render: (close) => (
                      <>
                        {MORE_INSERTS.filter((i) => ['Graphe', 'Graphe animé', 'Molécule', 'Réaction', 'Diagramme de Bode', 'Schéma-bloc SI', 'Liaisons SI'].includes(i.label)).map((item) => (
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
                      </>
                    ),
                  },
                  {
                    id: 'code',
                    title: 'Logique & code',
                    subtitle: 'Chronogramme, code Python',
                    render: (close) => (
                      <>
                        {MORE_INSERTS.filter((i) => ['Chronogramme', 'Code Python'].includes(i.label)).map((item) => (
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
                      </>
                    ),
                  },
                ] satisfies ActionsMenuSection[])}
              />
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
        <Section>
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
        <Section title="Documents source">
          <div className="drop-row">
            <label className="drop">
              <FolderOpen weight="fill" size={22} aria-hidden="true" className="icon-neon-hover" />
              <div><b>Ajouter un fichier</b><span>PDF, TD/DS, images, .md, .tex, .txt</span></div>
              <input
                type="file"
                multiple
                accept="application/pdf,image/*,.md,.tex,.txt"
                onChange={(e) => {
                  const picked = e.target.files ? [...e.target.files] : [];
                  if (picked.length) setPendingFiles((prev) => [...prev, ...picked]);
                  e.target.value = '';
                }}
              />
            </label>
            <label className="drop">
              <Camera weight="fill" size={22} aria-hidden="true" className="icon-neon-hover" />
              <div><b>Prendre une photo</b><span>iPhone / iPad</span></div>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  const picked = e.target.files ? [...e.target.files] : [];
                  if (picked.length) setPendingFiles((prev) => [...prev, ...picked]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {pendingFiles.length > 0 && (
            <div className="card" style={{ margin: '10px 0 12px', padding: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <b>{pendingFiles.length} document{pendingFiles.length > 1 ? 's' : ''} prêt{pendingFiles.length > 1 ? 's' : ''} à envoyer</b>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ minHeight: 30, padding: '0 10px', fontSize: 12.5 }}
                  onClick={() => setPendingFiles([])}
                >
                  Vider
                </button>
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
                {pendingFiles.map((f, idx) => (
                  <li key={`${f.name}-${f.size}-${idx}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.name} <small className="muted">({Math.max(1, Math.round(f.size / 1024))} Ko)</small>
                    </span>
                    <button
                      type="button"
                      className="btn ghost"
                      style={{ minHeight: 28, padding: '0 8px', fontSize: 12 }}
                      aria-label={`Retirer ${f.name}`}
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    const batch = [...pendingFiles];
                    setPendingFiles([]);
                    void onFiles(batch);
                  }}
                >
                  {busy ? 'Préparation…' : `Envoyer ${pendingFiles.length > 1 ? `les ${pendingFiles.length} documents` : 'le document'}`}
                </button>
              </div>
            </div>
          )}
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
              onCompleteFiles={async (files) => {
                setPendingFiles((prev) => [...prev, ...files]);
              }}
              onCompleteText={(txt) => setPasted((prev) => (prev ? `${prev}\n\n${txt}` : txt))}
              onClose={() => setShowScanner(false)}
            />
          )}
          {showDrive && (
            <DrivePickerPanel
              drive={drive}
              onImport={async (imported) => {
                setPendingFiles((prev) => [...prev, ...imported]);
              }}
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
          </div>
        </Section>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={mergeMultiPdfs}
            onChange={(e) => setMergeMultiPdfs(e.target.checked)}
          />
          <span><b>Fusionner plusieurs PDF en un seul cours</b></span>
        </label>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={presortBlankPages}
            onChange={(e) => setPresortBlankPages(e.target.checked)}
          />
          <span><b>Écarter les pages blanches avant OCR</b></span>
        </label>

        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={autoAuditFinal}
            onChange={(e) => setAutoAuditFinal(e.target.checked)}
          />
          <span><b>Auto-contrôle du rendu final par Gemini</b></span>
        </label>

        <details className="adv">
          <summary>
            Programme &amp; manuels de référence
          </summary>
          <div style={{ marginTop: 12 }}>
            <ProgramAndRefsPanel
              ctrl={programCtrl}
              niveau={meta.niveau}
              compareLabel="Appuie la transcription avec tes manuels et le programme."
            />
          </div>
        </details>
      </div>
      {msg && <Notice kind={/impossible|refus|échec|erreur/i.test(msg) ? 'error' : 'info'}>{msg}</Notice>}
      {!msg && finished && (
        <Notice kind={finished.outcome === 'ok' ? 'ok' : 'error'} action={<button onClick={() => dismissJob(finished.kind)}>Fermer</button>}>{finished.message}</Notice>
      )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
        <h2 className="h2" style={{ margin: 0 }}>Imports en cours <small className="tabular">{rows.length > 0 ? `${rows.length}` : ''}</small></h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn ghost"
            style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
            onClick={() => setShareImportOpen(true)}
          >
            Recevoir un partage
          </button>
          {rows.filter((r) => r.done < r.total).length >= 2 && (
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
              disabled={busy}
              onClick={() => void enqueueAll(rows.filter((r) => r.done < r.total).map((r) => ({ id: r.id, title: r.meta?.chapitre ?? r.id })))}
            >
              Tout lancer
            </button>
          )}
        </div>
      </div>
      {rows.length === 0 && <Empty title="Aucun import">Dépose un PDF ou des photos ci-dessus : la progression de chaque lot s’affichera ici.</Empty>}
      {job && (job.state === 'running' || job.state === 'waiting') && (
        <div className="card"><LiveProgress job={job} onResume={resumeNow} onCancel={cancelAuto} /></div>
      )}
      <ul className="rows cours-import-rows">
      {rows.map((r) => {
        const bad = r.lots.filter((l) => l.state === 'suspect' || l.state === 'failed').length;
        const ok = r.lots.filter((l) => l.state === 'ok').length;
        const stateOf = (l: LotInfo, i: number) => (runningId === r.id && i === r.done && l.state === 'pending' ? 'running' as const : l.state);
        const queuePos = queuedIds.indexOf(r.id);
        const isQueued = queuePos >= 0;
        const isComplete = r.total > 0 && r.done >= r.total;
        const isActiveRow = runningId === r.id;
        return (
          <li key={r.id} className="card cours-import-item" style={{ marginBottom: 0 }}>
            <div className="rowcard" style={{ padding: 0, background: 'transparent', border: 0 }}>
              <div className="what">
                <b>{r.meta?.chapitre ?? r.id}</b>
                <small>
                  {r.meta?.source} · {r.done} sur {r.total} lots
                  {isQueued ? ` · En file #${queuePos + 1}` : ''}
                </small>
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
              <div className="acts" style={{ flexWrap: 'wrap' }}>
                {!isComplete && (
                  isQueued ? (
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={busy}
                      onClick={() => dequeueRun(r.id)}
                      title="Retirer de la file d’attente"
                    >
                      En file #{queuePos + 1}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={jobBusy && !isActiveRow ? 'btn ghost' : 'btn'}
                      disabled={busy || isActiveRow}
                      onClick={() => void run(r.id, r.meta?.chapitre ?? r.id)}
                    >
                      {isActiveRow ? 'En cours…' : jobBusy ? 'Mettre en file' : r.done === 0 ? 'Lancer' : 'Reprendre'}
                    </button>
                  )
                )}
                {r.done > 0 && (
                  <button
                    type="button"
                    className={isComplete ? 'btn' : 'btn ghost'}
                    disabled={busy || isActiveRow || !corpus}
                    onClick={() => void validateQueuedCours(r.id, r.meta?.chapitre ?? r.id)}
                    title="Enregistrer directement ce cours comme validé dans ta bibliothèque"
                  >
                    Valider
                  </button>
                )}
                <button type="button" disabled={r.done === 0} onClick={() => void openReview(r.id)}>Relire</button>
                <button type="button" onClick={async () => { dequeueRun(r.id); await queue().remove(r.id); await refresh(); }}>Supprimer</button>
              </div>
            </div>
            <SegmentBar label={`${r.done} lots traités sur ${r.total}, ${bad} à contrôler`} segments={r.lots.map((l, i) => ({ state: stateOf(l, i), title: `Lot ${i + 1}` }))} />
            <details className="adv" name="cours-import-lots" style={{ marginTop: 8, paddingTop: 8 }} open={bad > 0}>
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
      <ShareBundleModal
        open={shareImportOpen}
        mode="import"
        onClose={() => setShareImportOpen(false)}
        corpus={corpus}
        defaults={{ matiere: meta.matiere, niveau: meta.niveau }}
        onImported={(res) => {
          setMsg(`${res.cours + res.fiches} document${res.cours + res.fiches > 1 ? 's' : ''} importé${res.cours + res.fiches > 1 ? 's' : ''} dans ta bibliothèque.`);
        }}
      />
    </div>
  );
}
