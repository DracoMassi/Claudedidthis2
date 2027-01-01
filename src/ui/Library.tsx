import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  loadLastClassification,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { coursBrief } from '../lib/cours/brief';
import { buildCoursMd, parseCoursMd } from '../lib/cours/checks';
import { extractCoursTitle, extractCoursToc, renderMarkdownPreview, setAllSpoilersOpen } from '../lib/cours/preview';
import { optimizeCoursLayoutForPdf, proofreadScannedCoursWithGemini } from '../lib/cours/repair';
import { saveCours } from '../lib/cours/save';
import { enrichCoursWikipediaWithGemini, isWikipediaFriendlyMatiere } from '../lib/cours/wikipedia';
import { ensureSequentiaFolder, findDriveFileInFolder, uploadDriveFile } from '../lib/drive/client';
import { AuthError, ConflictError } from '../lib/errors';
import { exportCoursPdf, printCours } from '../lib/export/coursPdf';
import { withOffscreenPages } from '../lib/export/offscreen';
import { printPages } from '../lib/export/pdf';
import { exportVerifiedPdf, type PdfReport } from '../lib/export/pdfBuild';
import { exportPng, isLikelyBlank } from '../lib/export/png';
import { RequestBudget } from '../lib/gemini/budget';
import { type RobustCfg } from '../lib/gemini/robust';
import { resolveModelsForTask, type GeminiTaskId } from '../lib/gemini/router';
import { refFromFiche, type Ref } from '../lib/generate/refs';
import { buildLibrarySearchIndex, searchLibraryIndex, type SnippetPart } from '../lib/library/fullTextSearch';
import { itemDisplayTitle, loadIndex, setExemple, type LibraryItem } from '../lib/library/index';
import { reclassifyFiche } from '../lib/relire/valider';
import { renderFiche } from '../lib/render/renderFiche';
import { validateFiche } from '../lib/schema/validate';
import { slugify } from '../lib/slug';
import { readLocalCorpus, seedStarterExample, type CorpusMap } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import { getSettings, saveSettings, type CoursPdfStyle } from '../lib/storage/settings';
import {
  copyTextToClipboard,
  exportSingleCoursFile,
  exportSingleFicheFile,
  importSharedDocuments,
} from '../lib/storage/share';
import type { ShareBundleItem } from '../lib/storage/shareBundle';
import type { Brief, Fiche, Format, Statut } from '../lib/types';
import ActionsMenu, { type ActionsMenuSection } from './ActionsMenu';
import AsyncButton from './AsyncButton';
import BlockPicker from './BlockPicker';
import type { CoursEditSeed } from './Cours';
import AnnotationPdfBar from './AnnotationPdfBar';
import { CoursFontStepper, CoursReaderControls, CoursReaderModal, CoursToc, useCoursFontStep } from './CoursReader';
import DriveConfirmModal, { type DriveUploadPending } from './DriveConfirmModal';
import CustomSelect from './CustomSelect';
import { SelectField, TextField } from './Field';
import FitPreview from './FitPreview';
import PaletteQuick from './PaletteQuick';
import PdfExportModal from './PdfExportModal';
import ShareBundleModal from './ShareBundleModal';
import SlidingGroup from './SlidingGroup';
import { useCorpus } from './hooks';
import {
  BookOpenText,
  Check,
  CheckCircle,
  DownloadSimple,
  FileText,
  getMatiereMeta,
  LinkSimple,
  MagnifyingGlass,
  MatiereIcon,
  ShareNetwork,
  SidebarSimple,
  SlidersHorizontal,
  Square,
  Trash,
  UploadSimple,
  Warning,
  X,
} from './icons';
import { Empty, Notice } from './kit';
import { messageFor } from './messages';
import { StatusBadge } from './status';
import { useDriveAuth } from './useDriveAuth';
import { useFicheStyle } from './useFicheStyle';
import { deleteLibraryItemWithSidecar, filterAndSortLibraryItems, type LibrarySortBy } from './library/libraryUtils';
import { useLibrarySelection } from './library/useLibrarySelection';

const libraryMessage = (e: unknown): string => messageFor(e, { offline: typeof navigator !== 'undefined' && !navigator.onLine });

type Props = {
  db: Db | null;
  onEdit?: (path: string) => void;
  onEditCours?: (seed: CoursEditSeed) => void;
  onStudy?: (path: string) => void;
  onRedo?: (brief: Brief) => void;
  onSendRefs?: (ref: Ref) => void;
  onItemDeleted?: (deletedPath: string) => void;
  openDocPath?: string | null;
  onOpenDocConsumed?: () => void;
  refreshSignal?: number;
  resetSignal?: number;
};

export default function Library({ db, onEdit, onEditCours, onStudy, onRedo, onSendRefs, onItemDeleted, openDocPath, onOpenDocConsumed, refreshSignal, resetSignal }: Props) {
  const corpus = useCorpus(db);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [corpusMap, setCorpusMap] = useState<CorpusMap>({});
  const [msg, setMsg] = useState('');
  const [openFailedItem, setOpenFailedItem] = useState<LibraryItem | null>(null);
  const [driveOk, setDriveOk] = useState('');
  const [matiere, setMatiere] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | 'fiche' | 'cours'>('');
  const [statutFilter, setStatutFilter] = useState<'' | Statut>('');
  const [sortBy, setSortBy] = useState<LibrarySortBy>('titre');
  const [text, setText] = useState('');
  const [sel, setSel] = useState<LibraryItem | null>(null);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [cours, setCours] = useState('');
  const [coursSha, setCoursSha] = useState<string | undefined>(undefined);
  const [coursMode, setCoursMode] = useState<'rendu' | 'brut'>('rendu');
  const [coursFontStep, setCoursFontStep] = useCoursFontStep();
  const [coursReaderOpen, setCoursReaderOpen] = useState(false);
  const [coursMaskMode, setCoursMaskMode] = useState(false);
  const [coursMaskCount, setCoursMaskCount] = useState(0);
  const [coursUndo, setCoursUndo] = useState<string | null>(null);
  const [coursLayoutBusy, setCoursLayoutBusy] = useState(false);
  const [coursProofBusy, setCoursProofBusy] = useState(false);
  const [coursLayoutNote, setCoursLayoutNote] = useState('');
  const [coursLayoutDirty, setCoursLayoutDirty] = useState(false);
  const [coursWikiOverride, setCoursWikiOverride] = useState<boolean | null>(null);
  const [coursWikiCount, setCoursWikiCount] = useState(0);
  const [coursWikiBusy, setCoursWikiBusy] = useState(false);
  const [reclassOpen, setReclassOpen] = useState(false);
  const [reclassBusy, setReclassBusy] = useState(false);
  const [reclassDraft, setReclassDraft] = useState<{
    matiere: string;
    niveau: string;
    chapitre: string;
    titre: string;
    format: Format;
  }>({ matiere: 'maths', niveau: 'mpsi', chapitre: '', titre: '', format: 'fiche' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [itemSha, setItemSha] = useState<string | undefined>(undefined);
  const [drivePending, setDrivePending] = useState<DriveUploadPending | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [pdfStyle, setPdfStyle] = useState<CoursPdfStyle>(() => getSettings().coursPdfStyle ?? 'auto');
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<PdfReport | null>(null);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [shareModalMode, setShareModalMode] = useState<'export' | 'import' | null>(null);
  const [shareExportItems, setShareExportItems] = useState<ShareBundleItem[]>([]);
  const [sharePrepBusy, setSharePrepBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const coursPreview = useRef<HTMLDivElement>(null);
  const coursModalPreview = useRef<HTMLDivElement>(null);
  const drive = useDriveAuth();

  const reloadIndex = useCallback(() => {
    if (!corpus || !db) return;
    Promise.all([loadIndex(corpus, db), readLocalCorpus(db).catch(() => ({} as CorpusMap))])
      .then(([idx, local]) => {
        setItems(idx);
        setCorpusMap(local);
      })
      .catch((e) => setMsg(libraryMessage(e)));
  }, [corpus, db]);

  useEffect(() => {
    reloadIndex();
  }, [reloadIndex, refreshSignal]);

  useEffect(() => {
    if (!openDocPath || !items.length) return;
    const match = items.find((i) => i.path === openDocPath);
    if (match) {
      void open(match);
      onOpenDocConsumed?.();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDocPath, items]);

  const deferredText = useDeferredValue(text);
  const searchQuery = deferredText.trim();
  const searchIndex = useMemo(
    () => (searchQuery ? buildLibrarySearchIndex(items, corpusMap) : null),
    [items, corpusMap, searchQuery],
  );

  const { shown, searchSnippets } = useMemo((): { shown: LibraryItem[]; searchSnippets: Map<string, SnippetPart[]> } => {
    if (!searchQuery || !searchIndex) {
      return {
        shown: filterAndSortLibraryItems(items, {
          matiere: matiere || undefined,
          kind: kindFilter || undefined,
          statut: statutFilter || undefined,
          sortBy,
        }),
        searchSnippets: new Map(),
      };
    }
    const res = searchLibraryIndex(searchIndex, searchQuery);
    const filtered = res.items.filter((i) => {
      if (matiere && i.matiere !== matiere) return false;
      if (kindFilter && i.kind !== kindFilter) return false;
      if (statutFilter && i.statut !== statutFilter) return false;
      return true;
    });
    return { shown: filtered, searchSnippets: res.snippets };
  }, [items, searchIndex, matiere, kindFilter, statutFilter, searchQuery, sortBy]);
  const matieres = useMemo(() => [...new Set(items.map((i) => i.matiere))], [items]);
  const hasFilters = !!(text.trim() || matiere || kindFilter || statutFilter);

  const coursToc = useMemo(() => (cours ? extractCoursToc(cours) : []), [cours]);
  const coursMeta = useMemo(
    () => (sel?.kind === 'cours' && cours ? parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug }).meta : null),
    [sel, cours],
  );
  const coursWikiActive = coursWikiOverride ?? isWikipediaFriendlyMatiere(sel?.matiere);

  const activeFilterCount = (matiere ? 1 : 0) + (kindFilter ? 1 : 0) + (statutFilter ? 1 : 0);

  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filtersRef.current && !filtersRef.current.contains(e.target as Node)) setFiltersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

  const closeSelection = useCallback(() => {
    setSel(null);
    setFiche(null);
    setCours('');
    setCoursReaderOpen(false);
    setConfirmDelete(false);
    setReclassOpen(false);
    setOpenFailedItem(null);
    setListCollapsed(false);
  }, []);

  const {
    selectMode,
    setSelectMode,
    selectedSet,
    selectedItems,
    allShownSelected,
    confirmBulkDelete,
    setConfirmBulkDelete,
    bulkBusy,
    toggleSelectPath,
    toggleSelectAllShown,
    exitSelectMode,
    bulkDownloadSelected,
    bulkDeleteSelected,
  } = useLibrarySelection({
    corpus,
    items,
    shown,
    activePath: sel?.path ?? null,
    closeSelection,
    reloadIndex,
    onItemDeleted,
    setMsg,
    setDriveOk,
    formatError: libraryMessage,
  });

  useEffect(() => {
    if (!resetSignal) return;
    closeSelection();
  }, [resetSignal, closeSelection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (coursReaderOpen || pdfExportOpen || drivePending) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if (document.querySelector('.cmdk-backdrop, [role="dialog"]')) return;

      if (e.key === '/') {
        const searchInput = document.querySelector<HTMLInputElement>('[data-ui="lib-search"] input');
        if (searchInput && searchInput.offsetParent !== null) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
        return;
      }
      if (e.key.toLowerCase() === 'm' && sel?.kind === 'cours' && cours) {
        e.preventDefault();
        if (coursMode !== 'rendu') setCoursMode('rendu');
        setCoursReaderOpen(true);
        return;
      }
      if (e.key !== 'Escape' || !sel || selectMode) return;
      if (confirmDelete) {
        setConfirmDelete(false);
        return;
      }
      if (reclassOpen) {
        setReclassOpen(false);
        return;
      }
      closeSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, selectMode, cours, coursMode, coursReaderOpen, pdfExportOpen, drivePending, confirmDelete, reclassOpen, closeSelection]);

  const open = async (item: LibraryItem) => {
    if (!corpus || !db) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 959 && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 });
    }
    setSel(item);
    setFiche(null);
    setCours('');
    setCoursSha(undefined);
    setCoursReaderOpen(false);
    setCoursUndo(null);
    setCoursLayoutNote('');
    setCoursLayoutDirty(false);
    setCoursWikiOverride(null);
    setReclassOpen(false);
    setMsg('');
    setOpenFailedItem(null);
    setDriveOk('');
    setReport(null);
    setConfirmDelete(false);
    setItemSha(undefined);
    try {
      const { content, sha } = await corpus.readFile(item.path);
      setItemSha(sha);
      if (item.kind === 'cours') {
        const parsed = parseCoursMd(content, { matiere: item.matiere, chapitre: item.slug });
        const title = extractCoursTitle(content, parsed.meta.chapitre || itemDisplayTitle(item));
        setCours(content);
        setCoursSha(sha);
        setSel({ ...item, title, statut: parsed.meta.statut });
        setReclassDraft({
          matiere: parsed.meta.matiere,
          niveau: parsed.meta.niveau,
          chapitre: parsed.meta.chapitre || item.slug,
          titre: title,
          format: 'fiche',
        });
        return;
      }
      if (/^\s*</.test(content)) {
        setOpenFailedItem(item);
        setMsg("Impossible de lire cette fiche pour l'instant (réponse invalide au lieu des données). Ta fiche n'est pas perdue.");
        return;
      }
      let data: unknown;
      try {
        data = JSON.parse(content) as unknown;
      } catch {
        setOpenFailedItem(item);
        setMsg("Impossible de lire cette fiche (fichier JSON incomplet ou illisible). Ta fiche n'est pas perdue.");
        return;
      }
      if (validateFiche(data).length) {
        setMsg('Cette fiche ne respecte plus le schéma. Ouvre-la dans Relire');
        return;
      }
      const f = data as Fiche;
      setFiche(f);
      setSel({ ...item, title: f.meta.titre, statut: f.meta.statut });
      setReclassDraft({
        matiere: f.meta.matiere,
        niveau: f.meta.niveau,
        chapitre: f.meta.chapitre,
        titre: f.meta.titre,
        format: f.meta.format ?? 'fiche',
      });
    } catch {
      setOpenFailedItem(item);
      setMsg("Impossible d'ouvrir ce fichier pour l'instant. Tes données sont conservées.");
    }
  };

  const applyReclassify = async (force = false) => {
    if (!corpus || !db || !sel) return;
    setReclassBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      saveLastClassification({ matiere: reclassDraft.matiere, niveau: reclassDraft.niveau });
      if (sel.kind === 'fiche' && fiche) {
        const res = await reclassifyFiche(
          corpus,
          sel.path,
          {
            matiere: reclassDraft.matiere,
            niveau: reclassDraft.niveau,
            chapitre: reclassDraft.chapitre,
            titre: reclassDraft.titre,
            format: reclassDraft.format,
          },
          { force },
        );
        setFiche(res.fiche);
        const nextSlug = slugify(res.fiche.meta.titre);
        setSel({
          ...sel,
          matiere: res.fiche.meta.matiere,
          slug: nextSlug,
          title: res.fiche.meta.titre,
          path: res.path,
          statut: res.fiche.meta.statut,
        });
        setReclassDraft({
          matiere: res.fiche.meta.matiere,
          niveau: res.fiche.meta.niveau,
          chapitre: res.fiche.meta.chapitre,
          titre: res.fiche.meta.titre,
          format: res.fiche.meta.format ?? 'fiche',
        });
        setDriveOk(`Fiche reclassée : ${res.fiche.meta.matiere}, ${res.fiche.meta.niveau}`);
      } else if (sel.kind === 'cours' && cours) {
        const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
        const nextMeta = {
          ...parsed.meta,
          matiere: reclassDraft.matiere,
          niveau: reclassDraft.niveau,
          chapitre: reclassDraft.chapitre.trim() || parsed.meta.chapitre || sel.slug,
        };
        const savedPath = await saveCours(corpus, nextMeta, parsed.body, {
          baseSha: coursSha,
          force,
          oldPath: sel.path,
        });
        const nextFull = buildCoursMd(nextMeta, parsed.body);
        const readAfter = await corpus.readFile(savedPath);
        const nextSlug = slugify(nextMeta.chapitre);
        setCours(nextFull);
        setCoursSha(readAfter.sha);
        setSel({
          ...sel,
          matiere: nextMeta.matiere,
          slug: nextSlug,
          title: extractCoursTitle(nextFull, nextMeta.chapitre),
          path: savedPath,
          ...(sel.json ? { json: `corpus/cours-json/${nextMeta.matiere}/${nextSlug}.json` } : {}),
        });
        setDriveOk(`Cours reclassé : ${nextMeta.matiere}, ${nextMeta.niveau}`);
      }
      setReclassOpen(false);
      reloadIndex();
    } catch (e) {
      if (e instanceof ConflictError) {
        setMsg('Un élément du même nom existe déjà dans cette matière.');
      } else {
        setMsg(libraryMessage(e));
      }
    } finally {
      setReclassBusy(false);
    }
  };

  const makeGeminiCfg = (task: GeminiTaskId = 'layout'): RobustCfg | null => {
    const s = getSettings();
    if (!s.geminiKey) return null;
    const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
    const r = resolveModelsForTask(task, s);
    return {
      key: s.geminiKey,
      models: r.models,
      budget,
      task: r.task,
      taskLabel: r.taskLabel,
      reason: r.reason,
      onEvent: (e) => setCoursLayoutNote(`${r.taskLabel} — ${e.message}`),
    };
  };

  const proofreadSelectedCours = async () => {
    if (!sel || sel.kind !== 'cours' || !cours) return;
    const cfg = makeGeminiCfg();
    if (!cfg) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour relire et corriger ce scan.');
      return;
    }
    setCoursProofBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
      const res = await proofreadScannedCoursWithGemini({
        cfg,
        md: parsed.body,
        title: parsed.meta.chapitre || sel.slug,
        matiere: parsed.meta.matiere,
        niveau: parsed.meta.niveau,
      });
      if (!res.changed) {
        setCoursLayoutNote('Phrases, majuscules et formules déjà propres après relecture Gemini.');
        return;
      }
      setCoursUndo(cours);
      setCours(buildCoursMd(parsed.meta, res.md));
      setCoursLayoutDirty(true);
      setCoursLayoutNote(
        res.remainingIllisibles > 0
          ? `Scan relu et corrigé par Gemini (${res.remainingIllisibles} passage${res.remainingIllisibles > 1 ? 's' : ''} encore incertain${res.remainingIllisibles > 1 ? 's' : ''}).`
          : 'Scan relu et corrigé par Gemini : phrases clarifiées, majuscules rétablies et [illisible] résolus.',
      );
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setCoursProofBusy(false);
    }
  };

  const optimizeSelectedCoursPdf = async () => {
    if (!sel || sel.kind !== 'cours' || !cours) return;
    const cfg = makeGeminiCfg();
    if (!cfg) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour optimiser la mise en page PDF.');
      return;
    }
    setCoursLayoutBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
      const res = await optimizeCoursLayoutForPdf({
        cfg,
        md: parsed.body,
        title: parsed.meta.chapitre || sel.slug,
        matiere: parsed.meta.matiere,
        niveau: parsed.meta.niveau,
      });
      if (!res.changed) {
        setCoursLayoutNote(`Mise en page PDF déjà équilibrée (${res.pagesAfter} page${res.pagesAfter > 1 ? 's' : ''} A4).`);
        return;
      }
      setCoursUndo(cours);
      setCours(buildCoursMd(parsed.meta, res.md));
      setCoursLayoutDirty(true);
      setCoursLayoutNote(
        `Mise en page PDF optimisée par Gemini (${res.pagesBefore} → ${res.pagesAfter} page${res.pagesAfter > 1 ? 's' : ''} A4). Tu peux exporter en PDF ou enregistrer.`,
      );
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setCoursLayoutBusy(false);
    }
  };

  const enrichSelectedCoursWikipedia = async () => {
    if (!sel || sel.kind !== 'cours' || !cours) return;
    const cfg = makeGeminiCfg();
    if (!cfg) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour ajouter des liens Wikipédia.');
      return;
    }
    setCoursWikiBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
      const res = await enrichCoursWikipediaWithGemini({
        cfg,
        md: parsed.body,
        title: parsed.meta.chapitre || sel.slug,
        matiere: parsed.meta.matiere,
      });
      setCoursWikiOverride(true);
      if (!res.changed) {
        setCoursLayoutNote('Les références principales sont déjà liées à Wikipédia.');
        return;
      }
      setCoursUndo(cours);
      setCours(buildCoursMd(parsed.meta, res.md));
      setCoursLayoutDirty(true);
      setCoursLayoutNote(
        `${res.linkedCount > 0 ? `${res.linkedCount} lien${res.linkedCount > 1 ? 's' : ''} Wikipédia ajouté${res.linkedCount > 1 ? 's' : ''}` : 'Liens Wikipédia mis à jour'} par Gemini. Tu peux enregistrer dans la bibliothèque.`,
      );
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setCoursWikiBusy(false);
    }
  };

  const saveOptimizedCours = async () => {
    if (!corpus || !sel || sel.kind !== 'cours' || !cours) return;
    setReclassBusy(true);
    setMsg('');
    try {
      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
      const savedPath = await saveCours(corpus, parsed.meta, parsed.body, {
        baseSha: coursSha,
        oldPath: sel.path,
      });
      const after = await corpus.readFile(savedPath);
      setCoursSha(after.sha);
      setCoursLayoutDirty(false);
      setCoursUndo(null);
      setCoursLayoutNote('');
      setDriveOk('Modifications enregistrées dans la bibliothèque.');
      reloadIndex();
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setReclassBusy(false);
    }
  };

  const supprimerItem = async () => {
    if (!corpus || !sel) return;
    setDeleteBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const deletedPath = sel.path;
      const deletedKind = sel.kind;
      const deletedLabel = selectedTitle;
      await deleteLibraryItemWithSidecar(corpus, sel, itemSha ?? coursSha, deletedLabel);
      closeSelection();
      setDriveOk(`${deletedKind === 'cours' ? 'Cours supprimé' : 'Fiche supprimée'} : ${deletedLabel}.`);
      onItemDeleted?.(deletedPath);
      reloadIndex();
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setDeleteBusy(false);
    }
  };

  const chargerExemple = async (): Promise<boolean> => {
    if (!corpus) return false;
    await seedStarterExample(corpus);
    reloadIndex();
    return true;
  };

  const handlePdfStyleChange = (next: CoursPdfStyle) => {
    setPdfStyle(next);
    saveSettings({ coursPdfStyle: next });
  };

  const handleImportShared = async (files: FileList | null) => {
    if (!corpus || !files?.length) return;
    setImporting(true);
    setMsg('');
    setDriveOk('');
    try {
      const defaults = loadLastClassification();
      const res = await importSharedDocuments(corpus, files, defaults);
      reloadIndex();
      const parts: string[] = [];
      if (res.cours > 0) parts.push(`${res.cours} cours`);
      if (res.fiches > 0) parts.push(`${res.fiches} fiche${res.fiches > 1 ? 's' : ''}`);
      if (res.drafts > 0) parts.push(`${res.drafts} brouillon${res.drafts > 1 ? 's' : ''}`);
      if (parts.length > 0) {
        setDriveOk(
          `Importé : ${parts.join(', ')}.${res.skipped ? ` ${res.skipped} fichier${res.skipped > 1 ? 's' : ''} ignoré${res.skipped > 1 ? 's' : ''}.` : ''}`,
        );
      } else {
        setMsg('Aucun fichier .md, .tex, .txt ou .json compatible détecté.');
      }
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setImporting(false);
    }
  };

  const handleShareCoursFile = async () => {
    if (!sel || !cours) return;
    setMsg('');
    setDriveOk('');
    try {
      const outcome = await exportSingleCoursFile(cours, sel.slug);
      if (outcome === 'shared') setDriveOk('Cours partagé.');
      else if (outcome === 'downloaded') setDriveOk(`Cours téléchargé (${sel.slug}.md) pour envoi à un ami.`);
    } catch {
      setMsg('Impossible de partager ce cours.');
    }
  };

  const handleCopyCoursMarkdown = async () => {
    if (!cours) return;
    setMsg('');
    setDriveOk('');
    const ok = await copyTextToClipboard(cours);
    if (ok) setDriveOk('Texte Markdown du cours copié dans le presse-papiers.');
    else setMsg('Impossible de copier automatiquement le texte.');
  };

  const handleShareFicheFile = async () => {
    if (!sel || !fiche) return;
    setMsg('');
    setDriveOk('');
    try {
      const outcome = await exportSingleFicheFile(fiche, sel.slug);
      if (outcome === 'shared') setDriveOk('Fiche partagée.');
      else if (outcome === 'downloaded') setDriveOk(`Fiche téléchargée (${sel.slug}.fiche.json) pour envoi à un ami.`);
    } catch {
      setMsg('Impossible de partager cette fiche.');
    }
  };

  const openBulkShare = async () => {
    if (!corpus || selectedItems.length === 0) return;
    setSharePrepBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const bundleItems: ShareBundleItem[] = [];
      for (const item of selectedItems) {
        const { content } = await corpus.readFile(item.path);
        bundleItems.push({
          kind: item.kind,
          name: itemDisplayTitle(item),
          content,
        });
      }
      if (!bundleItems.length) {
        setMsg('Aucun document sélectionné à partager.');
        return;
      }
      setShareExportItems(bundleItems);
      setShareModalMode('export');
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setSharePrepBusy(false);
    }
  };

  const openCurrentDocShare = () => {
    if (!sel) return;
    if (sel.kind === 'cours' && cours) {
      setShareExportItems([{ kind: 'cours', name: selectedTitle || sel.slug, content: cours }]);
      setShareModalMode('export');
      return;
    }
    if (sel.kind === 'fiche' && fiche) {
      setShareExportItems([{ kind: 'fiche', name: fiche.meta.titre || sel.slug, content: `${JSON.stringify(fiche, null, 2)}\n` }]);
      setShareModalMode('export');
    }
  };

  const style = useFicheStyle();
  useEffect(() => {
    if (fiche && preview.current) renderFiche(preview.current, fiche, style);
  }, [fiche, style]);

  useEffect(() => {
    if (cours && !coursReaderOpen && coursMode === 'rendu' && coursPreview.current) {
      const r = renderMarkdownPreview(coursPreview.current, cours, {
        wikipediaLinks: coursWikiActive,
        matiere: sel?.matiere,
        maskMode: coursMaskMode,
      });
      setCoursWikiCount(r.wikiLinkCount);
      setCoursMaskCount(r.maskableCount);
    }
  }, [cours, coursReaderOpen, coursMode, coursWikiActive, sel?.matiere, coursMaskMode]);

  useEffect(() => {
    if (cours && coursReaderOpen && coursModalPreview.current) {
      const r = renderMarkdownPreview(coursModalPreview.current, cours, {
        wikipediaLinks: coursWikiActive,
        matiere: sel?.matiere,
        maskMode: coursMaskMode,
      });
      setCoursWikiCount(r.wikiLinkCount);
      setCoursMaskCount(r.maskableCount);
    }
  }, [cours, coursReaderOpen, coursWikiActive, sel?.matiere, coursMaskMode]);

  const exporterPng = async (): Promise<boolean> => {
    if (!sel || !fiche) return false;
    try {
      const blobs = await withOffscreenPages(fiche, style, (pages) => exportPng(pages));
      if (blobs.some(isLikelyBlank)) {
        setMsg("L'image semble vide. Utilise l'export PDF");
        return false;
      }
      blobs.forEach((b, n) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `${sel.slug}-${n + 1}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      });
      return true;
    } catch {
      setMsg("L'export PNG a échoué. Utilise l'export PDF");
      return false;
    }
  };

  const preparerEnvoiDrive = async (): Promise<boolean> => {
    if (!sel || (!fiche && !cours)) return false;
    setReport(null);
    setMsg('');
    setDriveOk('');
    try {
      const token = drive.token ?? (await drive.signIn());
      if (!token) return false;
      const result = fiche
        ? await withOffscreenPages(fiche, style, (pages) => exportVerifiedPdf(pages, fiche.meta.format ?? 'fiche'))
        : await exportCoursPdf({
            title: extractCoursTitle(cours, sel.slug),
            matiere: sel.matiere,
            md: cours,
            pdfStyle,
          });
      setReport(result.report);
      if (!result.bytes) return false;
      const folder = await ensureSequentiaFolder(token, 'Séquentia');
      const fileName = `${sel.slug}.pdf`;
      const existing = await findDriveFileInFolder(token, folder.id, fileName);
      setDrivePending({
        folderId: folder.id,
        folderName: folder.name,
        fileName,
        mimeType: 'application/pdf',
        bytes: result.bytes,
        existingFileId: existing?.id,
        existingModifiedTime: existing?.modifiedTime,
      });
      return true;
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setMsg('Session Google Drive expirée. Reconnecte-toi puis réessaie.');
      } else {
        setMsg("Impossible de préparer l'envoi vers Google Drive. Réessayer.");
      }
      return false;
    }
  };

  const confirmerEnvoiDrive = async () => {
    if (!drivePending) return;
    const token = drive.token;
    if (!token) {
      setDrivePending(null);
      setMsg('Session Google Drive expirée. Reconnecte-toi puis réessaie.');
      return;
    }
    setDriveBusy(true);
    setMsg('');
    try {
      const saved = await uploadDriveFile({
        token,
        folderId: drivePending.folderId,
        name: drivePending.fileName,
        mimeType: drivePending.mimeType,
        data: drivePending.bytes,
        overwriteFileId: drivePending.existingFileId,
      });
      const action = drivePending.existingFileId ? 'mis à jour' : 'enregistré';
      setDriveOk(`PDF ${action} sur Google Drive : ${drivePending.folderName}/${saved.name}`);
      setDrivePending(null);
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setMsg('Session Google Drive expirée. Reconnecte-toi puis réessaie.');
      } else {
        setMsg("L'envoi vers Google Drive a échoué. Réessayer.");
      }
      setDrivePending(null);
    } finally {
      setDriveBusy(false);
    }
  };

  if (!corpus) return <div className="card muted">Chargement de ton espace…</div>;

  const anyAiBusy = coursProofBusy || coursLayoutBusy || coursWikiBusy;
  const selectedTitle = sel ? (fiche?.meta.titre ?? (cours ? extractCoursTitle(cours, itemDisplayTitle(sel)) : itemDisplayTitle(sel))) : '';

  return (
    <div>
      <div className={sel ? 'lib-bar search has-sel' : 'lib-bar search'} data-ui="lib-toolbar">
        <div className="lib-search-row">
          <div className="lib-search-wrap" data-ui="lib-search">
            <MagnifyingGlass weight="bold" size={16} aria-hidden="true" className="lib-search-ico" />
            <TextField label="Rechercher (titre, théorème, formule…)" value={text} onChange={(e) => setText(e.target.value)} fieldStyle={{ margin: 0 }} />
          </div>
          <div className="lib-filters-pop-wrap" ref={filtersRef}>
            <button
              type="button"
              className={`btn ghost lib-filters-btn${filtersOpen || activeFilterCount > 0 ? ' is-active' : ''}`}
              aria-expanded={filtersOpen}
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <SlidersHorizontal weight={activeFilterCount > 0 ? 'fill' : 'regular'} size={15} aria-hidden="true" />
              <span>Filtres</span>
              {activeFilterCount > 0 && <span className="lib-filters-badge tabular">{activeFilterCount}</span>}
            </button>
            {filtersOpen && (
              <div className="lib-filters-popover" role="dialog" aria-label="Filtres et import">
                <div className="lib-filters-pop-head">
                  <b>Filtres</b>
                  <button
                    type="button"
                    className="btn ghost expert-mini-btn lib-filters-close"
                    aria-label="Fermer les filtres"
                    onClick={() => setFiltersOpen(false)}
                  >
                    <X weight="bold" size={13} aria-hidden="true" />
                  </button>
                </div>
                <div className="lib-filters-pop-sec">
                  <span className="lib-filters-pop-label">Matière</span>
                  <CustomSelect
                    label="Matière"
                    value={matiere}
                    showMatiereIcon
                    style={{ width: '100%' }}
                    options={[
                      { value: '', label: 'Toutes les matières' },
                      ...matieres.map((m) => ({ value: m, label: m })),
                    ]}
                    onChange={setMatiere}
                  />
                </div>
                <div className="lib-filters-pop-sec">
                  <span className="lib-filters-pop-label">Type</span>
                  <SlidingGroup
                    ariaLabel="Filtrer par type"
                    value={kindFilter}
                    onChange={(val) => setKindFilter(val as '' | 'fiche' | 'cours')}
                    options={[
                      { value: '', label: 'Tout' },
                      { value: 'fiche', label: 'Fiches' },
                      { value: 'cours', label: 'Cours' },
                    ]}
                  />
                </div>
                <div className="lib-filters-pop-sec">
                  <span className="lib-filters-pop-label">Statut</span>
                  <SlidingGroup
                    ariaLabel="Filtrer par statut"
                    value={statutFilter}
                    onChange={(val) => setStatutFilter(val as '' | Statut)}
                    options={[
                      { value: '', label: 'Tous statuts' },
                      { value: 'verifie', label: 'Validés' },
                      { value: 'a_verifier', label: 'À vérifier' },
                    ]}
                  />
                </div>
                <div className="lib-filters-pop-foot">
                  <button
                    type="button"
                    className="btn ghost lib-import-btn"
                    disabled={importing}
                    onClick={() => {
                      setFiltersOpen(false);
                      importInputRef.current?.click();
                    }}
                  >
                    <UploadSimple weight="fill" size={15} aria-hidden="true" />
                    <span>{importing ? 'Import…' : 'Importer (.md, .json)'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn ghost lib-import-btn"
                    onClick={() => {
                      setFiltersOpen(false);
                      setShareExportItems([]);
                      setShareModalMode('import');
                    }}
                  >
                    <LinkSimple weight="bold" size={15} aria-hidden="true" />
                    <span>Recevoir un lien</span>
                  </button>
                  {hasFilters && (
                    <button
                      type="button"
                      className="btn ghost expert-mini-btn"
                      onClick={() => {
                        setText('');
                        setMatiere('');
                        setKindFilter('');
                        setStatutFilter('');
                      }}
                    >
                      Réinitialiser
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          <input
            ref={importInputRef}
            type="file"
            multiple
            hidden
            accept=".md,.markdown,.txt,.tex,.json,application/json,text/markdown,text/plain"
            aria-label="Importer des fiches ou des cours partagés"
            onChange={(e) => {
              void handleImportShared(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {items.length > 0 && (
          <div className="lib-filters-row lib-filters-row-clean">
            <div className="lib-filters-left">
              {sel && (
                <button
                  type="button"
                  className={`btn ghost lib-pane-toggle${listCollapsed ? ' is-active' : ''}`}
                  aria-pressed={listCollapsed}
                  aria-label={listCollapsed ? 'Afficher la liste latérale' : 'Masquer la liste latérale'}
                  title={listCollapsed ? 'Afficher la liste latérale' : 'Lire en pleine largeur'}
                  onClick={() => setListCollapsed((v) => !v)}
                >
                  {listCollapsed ? (
                    <Square weight="regular" size={16} aria-hidden="true" />
                  ) : (
                    <SidebarSimple weight="regular" size={16} aria-hidden="true" />
                  )}
                </button>
              )}
              <CustomSelect
                label="Trier"
                value={sortBy}
                style={{ width: 150, flex: '0 0 150px' }}
                options={[
                  { value: 'titre', label: 'Titre A–Z' },
                  { value: 'matiere', label: 'Matière' },
                  { value: 'type', label: 'Type' },
                  { value: 'statut', label: 'Statut' },
                ]}
                onChange={(val) => setSortBy(val as 'titre' | 'matiere' | 'type' | 'statut')}
              />
              <button
                type="button"
                className={selectMode ? 'btn' : 'btn ghost'}
                aria-pressed={selectMode}
                onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
              >
                {selectMode ? 'Terminer' : 'Sélectionner'}
              </button>
              <span className="muted tabular" style={{ fontSize: 13 }}>
                {shown.length} sur {items.length}
              </span>
            </div>
            {sel && (
              <button
                type="button"
                className="btn ghost expert-mini-btn lib-desktop-back"
                aria-label="Fermer le document et revenir à la mosaïque"
                onClick={closeSelection}
              >
                ← Mosaïque
              </button>
            )}
          </div>
        )}
      </div>

      {selectMode && items.length > 0 && (
        <div className="lib-bulk-bar" role="region" aria-label="Actions groupées">
          <div className="lib-bulk-left">
            <button type="button" className="btn ghost" onClick={toggleSelectAllShown}>
              {allShownSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>
            <span className="muted tabular" style={{ fontSize: 13 }}>
              {selectedItems.length} sélectionné{selectedItems.length > 1 ? 's' : ''}
            </span>
          </div>
          <div className="lib-bulk-acts">
            <button
              type="button"
              className="btn ghost"
              disabled={bulkBusy || sharePrepBusy || selectedItems.length === 0}
              onClick={() => void openBulkShare()}
            >
              <ShareNetwork weight="regular" size={15} aria-hidden="true" />
              <span>{sharePrepBusy ? 'Préparation…' : 'Partager'}</span>
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={bulkBusy || selectedItems.length === 0}
              onClick={() => void bulkDownloadSelected()}
            >
              <DownloadSimple weight="regular" size={15} aria-hidden="true" />
              <span>Télécharger</span>
            </button>
            <button
              type="button"
              className="btn ghost lib-bulk-del"
              disabled={bulkBusy || selectedItems.length === 0}
              onClick={() => setConfirmBulkDelete(true)}
            >
              <Trash weight="regular" size={15} aria-hidden="true" />
              <span>Supprimer</span>
            </button>
          </div>
        </div>
      )}

      {confirmBulkDelete && selectedItems.length > 0 && (
        <div className="reclass-panel" role="alertdialog" aria-label="Confirmer la suppression multiple" style={{ marginBottom: 14 }}>
          <p style={{ margin: '0 0 10px' }}>
            Supprimer définitivement <b>{selectedItems.length}</b> document{selectedItems.length > 1 ? 's' : ''} de cet appareil ?
          </p>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button type="button" className="btn" disabled={bulkBusy} onClick={() => void bulkDeleteSelected()}>
              {bulkBusy ? 'Suppression…' : 'Confirmer la suppression'}
            </button>
            <button type="button" className="btn ghost" disabled={bulkBusy} onClick={() => setConfirmBulkDelete(false)}>Annuler</button>
          </div>
        </div>
      )}

      {msg && (
        <Notice
          kind="error"
          action={
            openFailedItem ? (
              <button
                type="button"
                className="btn ghost"
                onClick={() => void open(openFailedItem)}
              >
                Réessayer
              </button>
            ) : undefined
          }
        >
          {msg}
        </Notice>
      )}
      {driveOk && <Notice kind="ok">{driveOk}</Notice>}

      <div className={sel ? `lib-workspace has-sel${listCollapsed ? ' is-list-collapsed' : ''}` : 'lib-workspace'}>
        <div className="lib-list-pane">
          {shown.length === 0 ? (
            <Empty
              title={items.length === 0 ? 'Aucune fiche ni aucun cours pour l’instant' : 'Aucun résultat'}
              action={
                items.length === 0 ? (
                  <div className="lib-empty-acts">
                    <AsyncButton className="btn" successLabel="Exemple ajouté" run={chargerExemple}>
                      Charger un exemple de démonstration
                    </AsyncButton>
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={importing}
                      onClick={() => importInputRef.current?.click()}
                    >
                      Importer un cours ou une fiche
                    </button>
                  </div>
                ) : hasFilters ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setText('');
                      setMatiere('');
                      setKindFilter('');
                      setStatutFilter('');
                    }}
                  >
                    Réinitialiser les filtres
                  </button>
                ) : undefined
              }
            >
              {items.length === 0
                ? 'Valide une fiche ou enregistre un cours : il apparaîtra ici sur ton appareil.'
                : 'Essaie un autre mot ou élargis les filtres.'}
            </Empty>
          ) : (
            <ul
              key={`${matiere}|${kindFilter}|${statutFilter}|${sortBy}`}
              className="libgrid"
              data-ui="lib-grid"
            >
              {shown.map((i) => {
                const meta = getMatiereMeta(i.matiere);
                const checked = selectedSet.has(i.path);
                return (
                  <li key={i.path}>
                    <button
                      className={selectMode ? (checked ? 'libcard is-selecting is-selected' : 'libcard is-selecting') : 'libcard'}
                      data-ui="lib-card"
                      data-slug={i.slug}
                      data-matiere={i.matiere}
                      style={{ ['--card-hue' as string]: meta.hue }}
                      aria-pressed={selectMode ? checked : sel?.path === i.path}
                      title={!selectMode && sel?.path === i.path ? 'Recliquer pour revenir à la mosaïque' : undefined}
                      onClick={() => {
                        if (selectMode) toggleSelectPath(i.path);
                        else if (sel?.path === i.path) closeSelection();
                        else void open(i);
                      }}
                    >
                      <span className="lib-card-head">
                        <span className="lib-card-ico" style={{ color: meta.hue }} aria-hidden="true">
                          <MatiereIcon value={i.matiere} size={16} />
                        </span>
                        <span className="lib-kicker">{i.matiere}</span>
                        {selectMode && (
                          <span className={checked ? 'lib-check is-checked' : 'lib-check'} aria-hidden="true">
                            {checked && <Check weight="bold" size={12} />}
                          </span>
                        )}
                      </span>
                      <b>{itemDisplayTitle(i)}</b>
                      {text.trim() && searchSnippets.get(i.path) && (
                        <span className="lib-search-snippet">
                          {searchSnippets.get(i.path)!.map((part, pi) =>
                            part.hit ? <mark key={pi}>{part.text}</mark> : <span key={pi}>{part.text}</span>,
                          )}
                        </span>
                      )}
                      <span className="lib-meta-line">
                        {i.kind === 'cours' ? (
                          <BookOpenText weight="fill" size={13} aria-hidden="true" className="lib-meta-ico" />
                        ) : (
                          <FileText weight="fill" size={13} aria-hidden="true" className="lib-meta-ico" />
                        )}
                        <span>{i.kind === 'cours' ? 'Cours' : 'Fiche'}</span>
                        {i.statut === 'verifie' && (
                          <>
                            <span aria-hidden="true">—</span>
                            <span className="lib-meta-ok">
                              <CheckCircle weight="fill" size={13} aria-hidden="true" />
                              <span>{i.kind === 'cours' ? 'Validé' : 'Validée'}</span>
                            </span>
                          </>
                        )}
                        {i.statut === 'a_verifier' && (
                          <>
                            <span aria-hidden="true">—</span>
                            <span className="lib-meta-warn">
                              <Warning weight="fill" size={13} aria-hidden="true" />
                              <span>À vérifier</span>
                            </span>
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {sel && (
          <div id="lib-reader" className="card screen lib-reader-pane" key={sel.path}>
            <div className="lib-mobile-back">
              <button
                type="button"
                className="btn ghost expert-mini-btn"
                aria-label="Fermer le document et revenir à la mosaïque"
                onClick={closeSelection}
              >
                ← Mosaïque
              </button>
              <span className="lib-back-hint" aria-hidden="true">Échap</span>
            </div>
            <div className="lib-doc-head">
              <div className="lib-doc-head-top">
                <div className="lib-doc-title-block">
                  <h2 className="h2" style={{ margin: 0 }}>{selectedTitle}</h2>
                  <div className="lib-doc-meta-row">
                    <p className="lib-doc-meta">
                      <span>{fiche?.meta.matiere ?? coursMeta?.matiere ?? sel.matiere}</span>
                      <span aria-hidden="true">—</span>
                      <span>{fiche?.meta.niveau ?? coursMeta?.niveau ?? 'cpge'}</span>
                      <span aria-hidden="true">—</span>
                      <span>{sel.kind === 'cours' ? 'Cours' : 'Fiche'}</span>
                    </p>
                    {onEditCours && sel.kind === 'cours' && cours && (
                      <button
                        type="button"
                        className="btn ghost expert-mini-btn lib-cours-quick-add"
                        onClick={() => {
                          const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
                          onEditCours({
                            path: sel.path,
                            sha: coursSha,
                            meta: {
                              matiere: parsed.meta.matiere,
                              niveau: parsed.meta.niveau,
                              chapitre: parsed.meta.chapitre || sel.slug,
                              source: parsed.meta.source,
                            },
                            md: parsed.body,
                            appendPrompt: true,
                          });
                        }}
                      >
                        + Compléter (PDF / photos)
                      </button>
                    )}
                  </div>
                </div>
                {cours && coursMode === 'rendu' && (
                  <CoursFontStepper fontStep={coursFontStep} onFontStep={setCoursFontStep} />
                )}
              </div>
            </div>

            <div className="lib-primary-acts lib-sticky-acts">
                {cours && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (coursMode !== 'rendu') setCoursMode('rendu');
                      setCoursReaderOpen(true);
                    }}
                  >
                    Mode lecture
                  </button>
                )}
                {onEdit && sel.kind === 'fiche' && (
                  <button type="button" className="btn ghost" onClick={() => onEdit(sel.path)}>Modifier</button>
                )}
                {onEditCours && sel.kind === 'cours' && cours && (
                  <button
                    type="button"
                    className="btn ghost lib-edit-btn"
                    onClick={() => {
                      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
                      onEditCours({
                        path: sel.path,
                        sha: coursSha,
                        meta: {
                          matiere: parsed.meta.matiere,
                          niveau: parsed.meta.niveau,
                          chapitre: parsed.meta.chapitre || sel.slug,
                          source: parsed.meta.source,
                        },
                        md: parsed.body,
                      });
                    }}
                  >
                    Modifier
                  </button>
                )}
                {(fiche || cours) && (
                  <button
                    type="button"
                    className={cours ? 'btn ghost lib-act-desktop-only' : 'btn lib-act-desktop-only'}
                    onClick={() => setPdfExportOpen(true)}
                  >
                    Exporter en PDF
                  </button>
                )}
                {(fiche || cours) && onStudy && (
                  <button type="button" className="btn ghost lib-act-desktop-only" onClick={() => onStudy(sel.path)}>Khôlles &amp; TD</button>
                )}
                {(fiche || cours) && (
                  <ActionsMenu
                    quickActions={
                      onEditCours && sel.kind === 'cours' && cours
                        ? (close) => (
                            <button
                              type="button"
                              role="menuitem"
                              className="lib-menu-quick-btn"
                              onClick={() => {
                                close();
                                const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
                                onEditCours({
                                  path: sel.path,
                                  sha: coursSha,
                                  meta: {
                                    matiere: parsed.meta.matiere,
                                    niveau: parsed.meta.niveau,
                                    chapitre: parsed.meta.chapitre || sel.slug,
                                    source: parsed.meta.source,
                                  },
                                  md: parsed.body,
                                  appendPrompt: true,
                                });
                              }}
                            >
                              + Ajouter des pages (PDF / photos)
                            </button>
                          )
                        : undefined
                    }
                    sections={[
                      {
                        id: 'mobile-quick',
                        title: 'Actions rapides',
                        subtitle: 'PDF, Khôlles & TD, suppression',
                        mobileOnly: true,
                        render: (close) => (
                          <>
                            <button type="button" role="menuitem" onClick={() => { close(); setPdfExportOpen(true); }}>
                              Exporter en PDF
                            </button>
                            {onStudy && (
                              <button type="button" role="menuitem" onClick={() => { close(); onStudy(sel.path); }}>
                                Khôlles &amp; TD
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              disabled={deleteBusy}
                              onClick={() => { close(); setConfirmDelete(true); }}
                            >
                              Supprimer
                            </button>
                          </>
                        ),
                      },
                      ...(cours
                        ? ([
                            {
                              id: 'ia',
                              title: 'Amélioration IA',
                              subtitle: 'Relecture, mise en page PDF, Wikipédia',
                              render: (close) => (
                                <>
                                  <button type="button" role="menuitem" disabled={anyAiBusy} onClick={() => { close(); void proofreadSelectedCours(); }}>
                                    {coursProofBusy ? 'Relecture du scan…' : 'Relire & corriger le scan (IA)'}
                                  </button>
                                  <button type="button" role="menuitem" disabled={anyAiBusy} onClick={() => { close(); void optimizeSelectedCoursPdf(); }}>
                                    {coursLayoutBusy ? 'Mise en page PDF…' : 'Optimiser mise en page PDF (IA)'}
                                  </button>
                                  <button type="button" role="menuitem" disabled={anyAiBusy} onClick={() => { close(); void enrichSelectedCoursWikipedia(); }}>
                                    {coursWikiBusy ? 'Liens Wikipédia…' : 'Lier à Wikipédia (IA)'}
                                  </button>
                                </>
                              ),
                            },
                          ] satisfies ActionsMenuSection[])
                        : []),
                      {
                        id: 'export',
                        title: 'Export & partage',
                        subtitle: cours ? 'Markdown, Drive, impression, typo PDF' : 'Partage, Drive, PNG, impression',
                        render: (close) => (
                          <>
                            <button type="button" role="menuitem" onClick={() => { close(); openCurrentDocShare(); }}>
                              Partager un lien chiffré
                            </button>
                            {cours && (
                              <>
                                <button type="button" role="menuitem" onClick={() => { close(); void handleShareCoursFile(); }}>
                                  Partager ce cours (.md)
                                </button>
                                <button type="button" role="menuitem" onClick={() => { close(); void handleCopyCoursMarkdown(); }}>
                                  Copier en Markdown
                                </button>
                              </>
                            )}
                            {fiche && (
                              <button type="button" role="menuitem" onClick={() => { close(); void handleShareFicheFile(); }}>
                                Partager cette fiche (.json)
                              </button>
                            )}
                            <AsyncButton role="menuitem" className="lib-menu-btn" successLabel="Prêt" run={async () => { close(); return preparerEnvoiDrive(); }}>
                              Enregistrer sur Drive (PDF)
                            </AsyncButton>
                            {fiche && (
                              <AsyncButton role="menuitem" className="lib-menu-btn" successLabel="Exporté" run={async () => { close(); return exporterPng(); }}>
                                Exporter en PNG
                              </AsyncButton>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                close();
                                const warn = () => setMsg("La boîte d'impression s'est fermée. Vérifie que le fichier est bien dans Fichiers");
                                if (fiche) printPages(fiche.meta.format ?? 'fiche', warn);
                                else if (cours) printCours({ title: extractCoursTitle(cours, sel.slug), matiere: sel.matiere, md: cours, pdfStyle }, warn);
                              }}
                            >
                              Imprimer
                            </button>
                            {cours && (
                              <div className="lib-menu-pdf" role="group" aria-label="Typographie PDF">
                                <span>Typo PDF</span>
                                <div className="segmented">
                                  {([
                                    ['auto', 'Auto'],
                                    ['serif', 'Serif'],
                                    ['sans', 'Sans'],
                                    ['hybride', 'Hybride'],
                                  ] as const).map(([val, label]) => (
                                    <button
                                      key={val}
                                      type="button"
                                      aria-pressed={pdfStyle === val}
                                      onClick={() => handlePdfStyleChange(val)}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        ),
                      },
                      {
                        id: 'org',
                        title: 'Organisation',
                        subtitle: cours ? 'Reclasser, source brute, fiche liée' : 'Reclasser, réutiliser, style',
                        render: (close) => (
                          <>
                            <button type="button" role="menuitem" onClick={() => { close(); setReclassOpen((v) => !v); }}>
                              {reclassOpen ? 'Fermer reclassement' : 'Reclasser'}
                            </button>
                            {cours && (
                              <button type="button" role="menuitem" onClick={() => { close(); setCoursMode((m) => (m === 'rendu' ? 'brut' : 'rendu')); }}>
                                {coursMode === 'rendu' ? 'Voir la source brute' : 'Voir le rendu'}
                              </button>
                            )}
                            {sel.kind === 'cours' && cours && onRedo && (
                              <button type="button" role="menuitem" onClick={() => { close(); onRedo(coursBrief(cours, sel)); }}>
                                Fiche à partir de ce cours
                              </button>
                            )}
                            {fiche && onSendRefs && (
                              <button type="button" role="menuitem" onClick={() => { close(); onSendRefs(refFromFiche(fiche, sel.path)); }}>
                                Envoyer vers Générer
                              </button>
                            )}
                            {fiche && fiche.meta.brief && onRedo && (
                              <button type="button" role="menuitem" onClick={() => { close(); onRedo(fiche.meta.brief!); }}>
                                Refaire à partir du brief
                              </button>
                            )}
                            {fiche && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={async () => {
                                  close();
                                  try {
                                    await setExemple(corpus, sel.path, !fiche.meta.exemple);
                                    setFiche({ ...fiche, meta: { ...fiche.meta, exemple: !fiche.meta.exemple } });
                                  } catch {
                                    setMsg("Impossible d'enregistrer. Réessayer");
                                  }
                                }}
                              >
                                {fiche.meta.exemple ? 'Retirer des exemples de style' : 'Utiliser comme exemple de style'}
                              </button>
                            )}
                          </>
                        ),
                      },
                    ]}
                  />
                )}
                <button
                  type="button"
                  className="btn ghost lib-act-desktop-only"
                  disabled={deleteBusy}
                  onClick={() => setConfirmDelete(true)}
                >
                  Supprimer
                </button>
              </div>

            {confirmDelete && (
              <div className="reclass-panel" role="alertdialog" aria-label="Confirmer la suppression">
                <p style={{ margin: '0 0 10px' }}>
                  Supprimer définitivement {sel.kind === 'cours' ? 'ce cours' : 'cette fiche'} (<b>{selectedTitle}</b>) de cet appareil ?
                </p>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn" disabled={deleteBusy} onClick={() => void supprimerItem()}>
                    {deleteBusy ? 'Suppression…' : 'Confirmer la suppression'}
                  </button>
                  <button type="button" className="btn ghost" disabled={deleteBusy} onClick={() => setConfirmDelete(false)}>Annuler</button>
                </div>
              </div>
            )}

            {reclassOpen && (fiche || cours) && (
              <div className="reclass-panel" role="region" aria-label="Modifier la classification">
                <div className="grid3">
                  <SelectField
                    label="Matière"
                    value={reclassDraft.matiere}
                    onChange={(e) => setReclassDraft((d) => ({ ...d, matiere: e.target.value }))}
                  >
                    {withCurrentOption(MATIERE_OPTIONS, reclassDraft.matiere).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </SelectField>
                  <SelectField
                    label="Niveau"
                    value={reclassDraft.niveau}
                    onChange={(e) => setReclassDraft((d) => ({ ...d, niveau: e.target.value }))}
                  >
                    {withCurrentOption(NIVEAU_OPTIONS, reclassDraft.niveau).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </SelectField>
                  <TextField
                    label="Chapitre"
                    value={reclassDraft.chapitre}
                    onChange={(e) => setReclassDraft((d) => ({ ...d, chapitre: e.target.value }))}
                  />
                </div>
                {sel.kind === 'fiche' && (
                  <div className="grid2">
                    <TextField
                      label="Titre"
                      maxLength={80}
                      value={reclassDraft.titre}
                      onChange={(e) => setReclassDraft((d) => ({ ...d, titre: e.target.value }))}
                    />
                    <SelectField
                      label="Format"
                      value={reclassDraft.format}
                      onChange={(e) => setReclassDraft((d) => ({ ...d, format: e.target.value === 'post' ? 'post' : 'fiche' }))}
                    >
                      <option value="fiche">Fiche A4</option>
                      <option value="post">Post 4:5</option>
                    </SelectField>
                  </div>
                )}
                <div className="toolbar" style={{ marginTop: 8, marginBottom: 0 }}>
                  <button type="button" className="btn" disabled={reclassBusy} onClick={() => void applyReclassify(false)}>
                    {reclassBusy ? 'Enregistrement…' : 'Enregistrer le classement'}
                  </button>
                  <button type="button" className="btn ghost" onClick={() => setReclassOpen(false)}>Annuler</button>
                </div>
              </div>
            )}

            {coursLayoutNote && (
              <Notice kind="ok">
                <div>{coursLayoutNote}</div>
                {(coursLayoutDirty || coursUndo) && (
                  <div className="lib-notice-acts">
                    {coursLayoutDirty && (
                      <button
                        type="button"
                        className="btn"
                        disabled={reclassBusy}
                        onClick={() => void saveOptimizedCours()}
                      >
                        Enregistrer les modifications
                      </button>
                    )}
                    {coursUndo && (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          setCours(coursUndo);
                          setCoursUndo(null);
                          setCoursLayoutDirty(false);
                          setCoursLayoutNote('Version précédente restaurée.');
                        }}
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                )}
              </Notice>
            )}

            {report && (
              <div className="report" role="status">
                <StatusBadge state={report.ok ? 'ok' : 'failed'}>
                  {report.ok ? `PDF créé (${report.pages} page${report.pages > 1 ? 's' : ''}, ${Math.round(report.bytes / 1024)} Ko, aucune page vide)` : 'PDF non créé'}
                </StatusBadge>
                {report.problems.map((p, i) => <span key={i}>{p}</span>)}
              </div>
            )}
            {!fiche && !cours && !msg && (
              <div className="lib-reader-skeleton" role="status" aria-label="Chargement du document">
                <div className="ui-skeleton" style={{ height: 18, width: '36%' }} />
                <div className="ui-skeleton" style={{ height: 220, width: '100%' }} />
                <div className="ui-skeleton" style={{ height: 14, width: '78%' }} />
                <div className="ui-skeleton" style={{ height: 14, width: '58%' }} />
              </div>
            )}
            {(fiche || cours) && (
              <div
                className="lib-reader-content"
                key={fiche ? `${sel.path}:f` : `${sel.path}:c:${coursMode}`}
              >
                {fiche && <PaletteQuick />}
                {fiche && onSendRefs && <BlockPicker fiche={fiche} path={sel.path} onSend={onSendRefs} />}
                {fiche && <FitPreview innerRef={preview} title={fiche.meta.titre} />}
                {cours && (coursMode === 'rendu' ? (
                  <div className="cours-rendered-wrap">
                    <CoursReaderControls
                      fontStep={coursFontStep}
                      onFontStep={setCoursFontStep}
                      wikiActive={coursWikiActive}
                      wikiCount={coursWikiCount}
                      onToggleWiki={() => setCoursWikiOverride(!coursWikiActive)}
                      maskMode={coursMaskMode}
                      maskCount={coursMaskCount}
                      onToggleMask={() => setCoursMaskMode((v) => !v)}
                      onRevealAll={() => setAllSpoilersOpen(coursPreview.current, true)}
                      onHideAll={() => setAllSpoilersOpen(coursPreview.current, false)}
                      hideFontStepper
                      leftSlot={<AnnotationPdfBar />}
                    />
                    <CoursToc entries={coursToc} containerRef={coursPreview} />
                    <div ref={coursPreview} className="md-preview cours-reader-surface" data-font-step={coursFontStep} />
                    <CoursReaderModal
                      open={coursReaderOpen}
                      title={coursMeta?.chapitre || selectedTitle}
                      subtitle={sel.matiere}
                      toc={coursToc}
                      fontStep={coursFontStep}
                      onFontStep={setCoursFontStep}
                      wikiActive={coursWikiActive}
                      wikiCount={coursWikiCount}
                      onToggleWiki={() => setCoursWikiOverride(!coursWikiActive)}
                      maskMode={coursMaskMode}
                      maskCount={coursMaskCount}
                      onToggleMask={() => setCoursMaskMode((v) => !v)}
                      onRevealAll={() => setAllSpoilersOpen(coursModalPreview.current, true)}
                      onHideAll={() => setAllSpoilersOpen(coursModalPreview.current, false)}
                      previewRef={coursModalPreview}
                      onClose={() => setCoursReaderOpen(false)}
                      onEdit={
                        onEditCours && sel.kind === 'cours' && cours
                          ? () => {
                              setCoursReaderOpen(false);
                              const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
                              onEditCours({
                                path: sel.path,
                                sha: coursSha,
                                meta: {
                                  matiere: parsed.meta.matiere,
                                  niveau: parsed.meta.niveau,
                                  chapitre: parsed.meta.chapitre || sel.slug,
                                  source: parsed.meta.source,
                                },
                                md: parsed.body,
                              });
                            }
                          : undefined
                      }
                    />
                  </div>
                ) : (
                  <pre className="cours-text">{cours}</pre>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {drivePending && (
        <DriveConfirmModal
          pending={drivePending}
          busy={driveBusy}
          onConfirm={() => void confirmerEnvoiDrive()}
          onCancel={() => setDrivePending(null)}
        />
      )}
      <PdfExportModal
        target={
          pdfExportOpen && sel
            ? fiche
              ? { kind: 'fiche', fiche, style }
              : cours
                ? { kind: 'cours', title: extractCoursTitle(cours, sel.slug), matiere: sel.matiere, md: cours }
                : null
            : null
        }
        onClose={() => setPdfExportOpen(false)}
        onExported={(rep) => setReport(rep)}
      />
      <ShareBundleModal
        open={shareModalMode !== null}
        mode={shareModalMode ?? 'import'}
        onClose={() => setShareModalMode(null)}
        corpus={corpus}
        exportItems={shareExportItems}
        defaults={loadLastClassification()}
        onImported={({ cours: c, fiches: f }) => {
          reloadIndex();
          const parts: string[] = [];
          if (c > 0) parts.push(`${c} cours`);
          if (f > 0) parts.push(`${f} fiche${f > 1 ? 's' : ''}`);
          if (parts.length > 0) setDriveOk(`Reçu et ajouté : ${parts.join(', ')}.`);
        }}
      />
    </div>
  );
}
