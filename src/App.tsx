import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { refreshRssCache, type RssItem } from './lib/cours/kholle';
import { ImportQueue } from './lib/cours/queue';
import AppLogo from './ui/AppLogo';
import CommandPalette from './ui/CommandPalette';
import FigureZoomModal from './ui/FigureZoomModal';
import ShortcutsModal from './ui/ShortcutsModal';
import Cours, { type CoursEditSeed } from './ui/Cours';
import KhollesTd from './ui/KhollesTd';
import Generate from './ui/Generate';
import JobBar, { tabOfJob } from './ui/JobBar';
import OfflineIndicator from './ui/OfflineIndicator';
import OnboardingCard from './ui/OnboardingCard';
import PWAInstallButton from './ui/PWAInstallButton';
import { useJobs } from './ui/useJobs';
import { EMPTY_REFS, loadRefs, mergeRef, refFromFiche, saveRefs, type Ref, type RefSet } from './lib/generate/refs';
import Flashcards, { type FlashcardSeed } from './ui/Flashcards';
import Library from './ui/Library';
import Review from './ui/Review';
import SlidingGroup from './ui/SlidingGroup';
import { loadLastClassification } from './lib/classification';
import { slugify } from './lib/slug';
import { createBackup, formatBackupAge } from './lib/storage/backup';
import { parseShareInput } from './lib/storage/shareBundle';
import type { Brief, Fiche } from './lib/types';
import type { Draft } from './lib/storage/db';
import Settings from './ui/Settings';
import ShareBundleModal from './ui/ShareBundleModal';
import { useAccount } from './ui/useAccount';
import { useCorpus, useDb } from './ui/hooks';
import {
  BookOpenText,
  Books,
  CaretRight,
  GearSix,
  MagnifyingGlass,
  PenNib,
  Scroll,
  Stack,
} from './ui/icons';
import { Notice, PageHead } from './ui/kit';
import { useSlidingIndicator } from './ui/useSlidingIndicator';
import { getSettings } from './lib/storage/settings';

export const ENTREES = ['Générer', 'Flashcards', 'Bibliothèque', 'Khôlles & TD', 'Cours', 'Réglages'] as const;
export type Entree = (typeof ENTREES)[number];

const LEAD: Record<Entree, string> = {
  Générer: 'Crée et vérifie une fiche à partir de ton sujet.',
  Flashcards: 'Révise tes cartes Recto / Verso et exporte vers Anki.',
  Bibliothèque: 'Tes fiches et cours, prêts à lire ou exporter.',
  'Khôlles & TD': 'Programmes de khôlle, TD et fusions de cours.',
  Cours: 'Transforme un PDF ou des photos en cours structuré.',
  Réglages: 'Compte Google, clé Gemini et préférences.',
};

const MOBILE_TABS: { id: Entree; label: string; Icon: typeof PenNib }[] = [
  { id: 'Générer', label: 'Générer', Icon: PenNib },
  { id: 'Flashcards', label: 'Cartes', Icon: Scroll },
  { id: 'Bibliothèque', label: 'Biblio', Icon: Books },
  { id: 'Khôlles & TD', label: 'Khôlles', Icon: Stack },
  { id: 'Cours', label: 'Cours', Icon: BookOpenText },
  { id: 'Réglages', label: 'Réglages', Icon: GearSix },
];

type DocWithViewTransition = Document & {
  startViewTransition?: (cb: () => void) => { finished: Promise<void> };
};

export default function App() {
  const appRef = useRef<HTMLDivElement>(null);
  const [entree, setEntree] = useState<Entree>('Générer');
  const [hoveredEntree, setHoveredEntree] = useState<Entree | null>(null);
  const [navScrolled, setNavScrolled] = useState(false);
  const [navExpanded, setNavExpanded] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [dockHovered, setDockHovered] = useState<Entree | null>(null);
  const dockCollapseTimerRef = useRef<number | null>(null);
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const [visited, setVisited] = useState<Entree[]>(['Générer']);
  const [visitSeq, setVisitSeq] = useState<Record<Entree, number>>({
    Générer: 1, Flashcards: 0, Bibliothèque: 0, 'Khôlles & TD': 0, Cours: 0, Réglages: 0,
  });
  const scrollByTabRef = useRef<Partial<Record<Entree, number>>>({});
  const db = useDb();
  const corpus = useCorpus(db);
  const [redo, setRedo] = useState<Brief | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editPath, setEditPath] = useState<string | null>(null);
  const [flashcardsMode, setFlashcardsMode] = useState<'cards' | 'fiche'>('cards');
  const [flashcardSeed, setFlashcardSeed] = useState<FlashcardSeed | null>(null);
  const [coursEdit, setCoursEdit] = useState<CoursEditSeed | null>(null);
  const [libraryOpenPath, setLibraryOpenPath] = useState<string | null>(null);
  const [libraryResetSeq, setLibraryResetSeq] = useState(0);
  const [kholleTargetPath, setKholleTargetPath] = useState<string | null>(null);
  const [kholleSeedMd, setKholleSeedMd] = useState<{ title: string; matiere: string; markdown: string } | null>(null);
  const [nbDrafts, setNbDrafts] = useState(0);
  const [nbImports, setNbImports] = useState(0);
  const [localItemsCount, setLocalItemsCount] = useState(0);
  const [refs, setRefs] = useState<RefSet>(EMPTY_REFS);
  const jobs = useJobs();
  const [, setTick] = useState(0);
  const [backupDismissed, setBackupDismissed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [rssFeedback, setRssFeedback] = useState('');
  const [incomingShare, setIncomingShare] = useState<string | null>(null);

  const entreeRef = useRef<Entree>('Générer');
  entreeRef.current = entree;

  const openTab = useCallback((next: Entree) => {
    const prev = entreeRef.current;
    if (prev === next) return;
    scrollByTabRef.current[prev] = window.scrollY || 0;
    const { navOrder, dedupeNavQuick } = getSettings().uiLayout;
    const visualOrder: Entree[] = dedupeNavQuick
      ? ([...navOrder.filter((e) => e !== 'Bibliothèque' && e !== 'Réglages'), 'Bibliothèque', 'Réglages'] as Entree[])
      : ([...navOrder] as Entree[]);
    const fromIdx = visualOrder.indexOf(prev);
    const toIdx = visualOrder.indexOf(next);
    const dir = toIdx >= fromIdx ? 'next' : 'prev';

    const apply = () => {
      setTabDir(dir);
      setEntree(next);
      setVisited((v) => (v.includes(next) ? v : [...v, next]));
      setVisitSeq((v) => ({ ...v, [next]: v[next] + 1 }));
    };

    const doc = typeof document !== 'undefined' ? (document as DocWithViewTransition) : null;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (doc?.startViewTransition && !reduced) {
      doc.documentElement.dataset.vtDir = dir;
      const vt = doc.startViewTransition(apply);
      vt.finished.finally(() => {
        delete doc.documentElement.dataset.vtDir;
      });
    } else {
      apply();
    }
  }, []);

  const handleRefreshRss = useCallback(async () => {
    const url = (getSettings().cahierPrepaRssUrl ?? '').trim();
    if (!url) {
      openTab('Khôlles & TD');
      setRssFeedback('Ajoute ton URL RSS dans Khôlles & TD ou Réglages.');
      window.setTimeout(() => setRssFeedback(''), 3200);
      return;
    }
    setRssFeedback('');
    const res = await refreshRssCache(url);
    if (res.ok) {
      setRssFeedback(`RSS mis à jour (${res.count} docs).`);
    } else {
      setRssFeedback(res.error ?? 'Impossible d’actualiser le flux RSS.');
    }
    window.setTimeout(() => setRssFeedback(''), 3600);
  }, [openTab]);

  // Restaurer le scroll mémorisé de chaque onglet (conserve réellement l'état & la position)
  useEffect(() => {
    const savedY = scrollByTabRef.current[entree] ?? 0;
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: savedY });
    }
  }, [entree]);

  // Raccourcis globaux : ⌘K / Ctrl+K palette + 1–6 onglets hors champ texte
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setPaletteOpen((v) => !v);
        return;
      }
      if (paletteOpen || shortcutsOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < ENTREES.length && e.key === String(idx + 1)) {
        const order = getSettings().uiLayout.navOrder as Entree[];
        const targetTab = order[idx];
        if (targetTab) {
          e.preventDefault();
          openTab(targetTab);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, shortcutsOpen, openTab]);

  const refreshCounts = useCallback(() => {
    if (db) {
      void db.listDrafts().then((l) => setNbDrafts(l.length));
      void new ImportQueue(db, async () => '').ids().then((ids) => setNbImports(ids.length)).catch(() => undefined);
    }
    if (corpus) void corpus.countLocalItems().then((c) => setLocalItemsCount(c.fiches + c.cours));
  }, [db, corpus]);

  const account = useAccount(db, refreshCounts);

  useEffect(() => { refreshCounts(); }, [refreshCounts, entree]);
  useEffect(() => {
    const f = () => setTick((n) => n + 1);
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  useEffect(() => {
    let rafId: number | null = null;
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const applyVars = () => {
      rafId = null;
      const y = window.scrollY || 0;
      const rawDock = Math.min(1, Math.max(0, (y - 24) / 96));
      const dockP = Math.round(easeOutCubic(rawDock) * 1000) / 1000;
      const headP = Math.round(Math.min(1, Math.max(0, y / 140)) * 1000) / 1000;
      const rootEl = appRef.current;
      if (rootEl) {
        rootEl.style.setProperty('--dock-p', String(dockP));
        rootEl.style.setProperty('--head-p', String(headP));
      }
    };
    const syncThreshold = () => {
      const crossed = (window.scrollY || 0) > 56;
      setNavScrolled((prev) => (prev === crossed ? prev : crossed));
      if (!crossed) {
        if (dockCollapseTimerRef.current !== null) {
          window.clearTimeout(dockCollapseTimerRef.current);
          dockCollapseTimerRef.current = null;
        }
        setDockExpanded(false);
        setDockHovered(null);
      }
    };
    const onScroll = () => {
      syncThreshold();
      if (rafId !== null) return;
      rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(applyVars) : (applyVars(), null);
    };
    syncThreshold();
    applyVars();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      if (dockCollapseTimerRef.current !== null) window.clearTimeout(dockCollapseTimerRef.current);
    };
  }, []);

  const liveTabs = new Set(Object.values(jobs).filter((j) => j && (j.state === 'running' || j.state === 'waiting')).map((j) => tabOfJob(j!)));
  const blocking = Object.values(jobs).find((j) => j && (j.state === 'running' || j.state === 'waiting') && !(j.kind === 'remote' && j.step >= 2));
  useEffect(() => { document.title = 'Séquentia'; }, []);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const href = window.location.href;
    if (!parseShareInput(href)) return;
    setIncomingShare(href);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  useEffect(() => {
    if (!blocking) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [!!blocking]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (db) void loadRefs(db).then(setRefs); }, [db]);
  const changeRefs = (next: RefSet) => { setRefs(next); if (db) void saveRefs(db, next); };
  const sendRef = (ref: Ref) => { changeRefs(mergeRef(refs, ref)); openTab('Générer'); };
  const generateFrom = (f: Fiche) => {
    changeRefs({ ...mergeRef(refs, refFromFiche(f)), mode: 'reprendre' });
    setRedo(f.meta.brief ?? { id: slugify(f.meta.titre), matiere: f.meta.matiere, niveau: f.meta.niveau, chapitre: f.meta.chapitre, sujet: f.meta.titre });
    openTab('Générer');
  };

  const quickBackup = async () => {
    if (!db) return;
    const bundle = await createBackup(db);
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sequentia-sauvegarde-${stamp}.sequentia.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setTick((n) => n + 1);
  };

  const s = getSettings();
  const layout = s.uiLayout;
  const orderedEntrees = layout.navOrder as Entree[];
  const navEntrees = layout.dedupeNavQuick
    ? orderedEntrees.filter((e) => e !== 'Bibliothèque' && e !== 'Réglages')
    : orderedEntrees;
  const navOrderKey = navEntrees.join('|');
  const hasGemini = !!s.geminiKey.trim();
  const hasCloudSync = Boolean(account.user?.emailVerified);
  const showOnboarding = !s.onboardingDismissed && (!hasGemini || (!hasCloudSync && localItemsCount === 0)) && entree !== 'Réglages';
  const backupAge = formatBackupAge(s.lastBackupAt);
  const showBackupReminder = !showOnboarding && !hasCloudSync && !backupDismissed && (localItemsCount >= 2 || nbDrafts >= 1) && backupAge.stale && entree !== 'Réglages';
  const needsGeminiNotice = !showOnboarding && !hasGemini && (entree === 'Générer' || entree === 'Cours') && s.onboardingDismissed;

  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Partial<Record<Entree, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ x: number; y: number; w: number; h: number; ready: boolean; animate: boolean }>({
    x: 0, y: 0, w: 0, h: 0, ready: false, animate: false,
  });

  const navCompact = navScrolled && !navExpanded;
  const dockTrackRef = useRef<HTMLDivElement>(null);
  const dockBtnRefs = useRef<Partial<Record<Entree, HTMLButtonElement | null>>>({});
  const activeInNav = navEntrees.includes(entree);
  const dockTarget = dockExpanded
    ? (dockHovered && navEntrees.includes(dockHovered) ? dockHovered : (activeInNav ? entree : null))
    : (activeInNav ? entree : null);
  const { pill: dockPill } = useSlidingIndicator(dockTrackRef, dockBtnRefs, dockTarget, [entree, navScrolled, nbDrafts, nbImports, liveTabs.size, navOrderKey, layout.dockSide]);

  const pillTarget: Entree | null = navCompact
    ? (activeInNav ? entree : null)
    : (hoveredEntree && navEntrees.includes(hoveredEntree) ? hoveredEntree : (activeInNav ? entree : null));
  const liveKey = [...liveTabs].sort().join(',');
  const measureIndicator = useCallback(() => {
    const navEl = navRef.current;
    if (!pillTarget) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false, animate: false } : prev));
      return;
    }
    const btn = tabRefs.current[pillTarget];
    if (!navEl || !btn || btn.offsetWidth <= 0) return;
    const navRect = navEl.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const useRect = btnRect.width > 0 && navRect.width > 0;
    const x = useRect
      ? Math.round((btnRect.left - navRect.left + navEl.scrollLeft - navEl.clientLeft) * 10) / 10
      : btn.offsetParent === navEl
        ? btn.offsetLeft
        : Math.round(btnRect.left - navRect.left + navEl.scrollLeft - navEl.clientLeft);
    const y = useRect
      ? Math.round((btnRect.top - navRect.top + navEl.scrollTop - navEl.clientTop) * 10) / 10
      : btn.offsetTop;
    const w = useRect ? Math.round(btnRect.width * 10) / 10 : btn.offsetWidth;
    const h = useRect ? Math.round(btnRect.height * 10) / 10 : btn.offsetHeight;
    setIndicator((prev) => {
      if (prev.ready && prev.x === x && prev.y === y && prev.w === w && prev.h === h) return prev;
      return { x, y, w, h, ready: true, animate: prev.ready };
    });
  }, [pillTarget]);

  useLayoutEffect(() => {
    measureIndicator();
  }, [measureIndicator, entree, hoveredEntree, navCompact, nbDrafts, nbImports, liveKey, layout.navAlign, layout.navInTopbar, navOrderKey]);

  useEffect(() => {
    const t = window.setTimeout(measureIndicator, 280);
    return () => window.clearTimeout(t);
  }, [navCompact, layout.navAlign, layout.navInTopbar, navOrderKey, measureIndicator]);

  useLayoutEffect(() => {
    const navEl = navRef.current;
    const btn = tabRefs.current[entree];
    if (!navEl || !btn || !(navEl.clientWidth > 0)) return;
    const left = btn.offsetLeft;
    const right = left + btn.offsetWidth;
    const viewLeft = navEl.scrollLeft;
    const viewRight = viewLeft + navEl.clientWidth;
    const pad = 18;
    if (left - pad < viewLeft || right + pad > viewRight) {
      const targetLeft = Math.max(0, Math.round(left - (navEl.clientWidth - btn.offsetWidth) / 2));
      if (typeof navEl.scrollTo === 'function') {
        try {
          navEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
        } catch {
          navEl.scrollLeft = targetLeft;
        }
      } else {
        navEl.scrollLeft = targetLeft;
      }
    }
  }, [entree]);

  useEffect(() => {
    if (!indicator.ready || indicator.animate) return;
    const id = requestAnimationFrame(() => {
      setIndicator((prev) => (prev.ready ? { ...prev, animate: true } : prev));
    });
    return () => cancelAnimationFrame(id);
  }, [indicator.ready, indicator.animate]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const onResize = () => measureIndicator();
    window.addEventListener('resize', onResize);
    window.addEventListener('sequentia-fonts-changed', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(navEl);
    }
    const fontSet = typeof document !== 'undefined' ? document.fonts : undefined;
    fontSet?.addEventListener?.('loadingdone', onResize);
    void fontSet?.ready?.then(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('sequentia-fonts-changed', onResize);
      fontSet?.removeEventListener?.('loadingdone', onResize);
      ro?.disconnect();
    };
  }, [measureIndicator]);

  const primaryNav = (
    <nav
      ref={navRef}
      data-ui="nav-primary"
      className="nav"
      data-measured={indicator.ready ? '1' : '0'}
      data-compact={navCompact ? '1' : '0'}
      aria-label="Navigation"
      onMouseEnter={() => setNavExpanded(true)}
      onMouseLeave={() => { setHoveredEntree(null); setNavExpanded(false); }}
      onPointerLeave={() => { setHoveredEntree(null); setNavExpanded(false); }}
      onFocus={() => setNavExpanded(true)}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
          setHoveredEntree(null);
          setNavExpanded(false);
        }
      }}
    >
      <span
        className="nav-indicator"
        data-animate={indicator.animate ? '1' : '0'}
        aria-hidden="true"
        style={indicator.ready ? { transform: `translate3d(${indicator.x}px, 0, 0)`, width: `${indicator.w}px`, ...(indicator.h > 0 ? { top: `${indicator.y}px`, height: `${indicator.h}px` } : {}) } : undefined}
      />
      {navEntrees.map((e) => (
        <button
          key={e}
          ref={(el) => { tabRefs.current[e] = el; }}
          aria-current={e === entree ? 'page' : undefined}
          data-pill={e === pillTarget ? '1' : '0'}
          onMouseEnter={() => setHoveredEntree(e)}
          onFocus={() => { setNavExpanded(true); setHoveredEntree(e); }}
          onBlur={() => setHoveredEntree((prev) => (prev === e ? null : prev))}
          onClick={() => {
            if (e === 'Bibliothèque' && entree === 'Bibliothèque') setLibraryResetSeq((n) => n + 1);
            else openTab(e);
          }}
        >
          {e}
          {liveTabs.has(e) && <span className="live" role="img" aria-label="tâche en cours" />}
          {e === 'Générer' && nbDrafts > 0 && <span className="dot" aria-label={`${nbDrafts} brouillon${nbDrafts > 1 ? 's' : ''}`}>{nbDrafts}</span>}
          {e === 'Cours' && nbImports > 0 && <span className="dot" aria-label={`${nbImports} import${nbImports > 1 ? 's' : ''} en attente`}>{nbImports}</span>}
        </button>
      ))}
    </nav>
  );

  return (
    <div
      ref={appRef}
      data-ui="app-shell"
      className="app"
      data-ui-style={s.uiStyle}
      data-ui-bg="arcs"
      data-density={s.uiDensity}
      data-measure={s.uiMeasure}
      data-nav-align={layout.navAlign}
      data-title-align={layout.titleAlign}
      data-dock-side={layout.dockSide}
      data-nav-topbar={layout.navInTopbar ? '1' : '0'}
    >
      <div className="obsidian-arcs" aria-hidden="true" />
      <div className="topbar" data-ui="topbar">
        <AppLogo config={s.appLogo} />
        {layout.navInTopbar && primaryNav}
        <div className="topbar-actions">
          <OfflineIndicator />
          <PWAInstallButton compact />
          <div className="topbar-quick" data-ui="topbar-quick" aria-label="Accès rapides">
            <button
              type="button"
              className="topbar-icon-btn cmdk-trigger"
              onClick={() => setPaletteOpen(true)}
              title="Recherche rapide (⌘K)"
              aria-label="Ouvrir la palette de commandes"
            >
              <MagnifyingGlass weight="regular" size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="topbar-chip"
              onClick={() => {
                if (entree === 'Bibliothèque') setLibraryResetSeq((n) => n + 1);
                else openTab('Bibliothèque');
              }}
              title={entree === 'Bibliothèque' ? 'Revenir à la mosaïque' : 'Ouvrir la Bibliothèque'}
              aria-current={entree === 'Bibliothèque' ? 'page' : undefined}
            >
              <Books weight={entree === 'Bibliothèque' ? 'fill' : 'regular'} size={14} aria-hidden="true" />
              <span className="tabular">
                {localItemsCount > 0 ? `${localItemsCount} doc${localItemsCount > 1 ? 's' : ''}` : 'Bibliothèque'}
              </span>
            </button>
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => openTab('Réglages')}
              title="Réglages et clé Gemini"
              aria-label="Ouvrir les réglages"
              aria-current={entree === 'Réglages' ? 'page' : undefined}
            >
              <GearSix weight={entree === 'Réglages' ? 'fill' : 'regular'} size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {rssFeedback && (
        <div className="rss-inline-toast" role="status" aria-live="polite">
          {rssFeedback}
        </div>
      )}
      {!layout.navInTopbar && (
        <div className="nav-slot">
          {primaryNav}
        </div>
      )}
      <nav
        data-ui="nav-dock"
        className="nav-dock nav-island"
        data-active={navScrolled ? '1' : '0'}
        data-expanded={dockExpanded ? '1' : '0'}
        data-measured={dockPill.ready ? '1' : '0'}
        aria-label="Navigation rapide"
        aria-hidden={!navScrolled}
        onMouseEnter={() => {
          if (dockCollapseTimerRef.current !== null) {
            window.clearTimeout(dockCollapseTimerRef.current);
            dockCollapseTimerRef.current = null;
          }
          setDockExpanded(true);
        }}
        onMouseLeave={() => {
          setDockHovered(null);
          if (dockCollapseTimerRef.current !== null) window.clearTimeout(dockCollapseTimerRef.current);
          dockCollapseTimerRef.current = window.setTimeout(() => {
            dockCollapseTimerRef.current = null;
            setDockExpanded(false);
          }, 90);
        }}
        onPointerLeave={() => {
          setDockHovered(null);
          if (dockCollapseTimerRef.current !== null) window.clearTimeout(dockCollapseTimerRef.current);
          dockCollapseTimerRef.current = window.setTimeout(() => {
            dockCollapseTimerRef.current = null;
            setDockExpanded(false);
          }, 90);
        }}
        onFocus={() => {
          if (dockCollapseTimerRef.current !== null) {
            window.clearTimeout(dockCollapseTimerRef.current);
            dockCollapseTimerRef.current = null;
          }
          setDockExpanded(true);
        }}
        onBlur={(ev) => {
          if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
            setDockHovered(null);
            if (dockCollapseTimerRef.current !== null) {
              window.clearTimeout(dockCollapseTimerRef.current);
              dockCollapseTimerRef.current = null;
            }
            setDockExpanded(false);
          }
        }}
      >
        <div
          className="nav-dock-summary"
          aria-hidden="true"
          onClick={() => setDockExpanded(true)}
        >
          <span className="nav-dock-cue">
            <CaretRight weight="fill" size={11} />
          </span>
          <span className="nav-dock-active-pill">
            {entree}
            {liveTabs.has(entree) && <span className="live" />}
          </span>
        </div>
        <div ref={dockTrackRef} className="nav-dock-track">
          <span
            className="nav-dock-indicator"
            data-animate={dockPill.animate ? '1' : '0'}
            aria-hidden="true"
            style={dockPill.ready ? {
              transform: `translate3d(${dockPill.x}px, ${dockPill.y}px, 0)`,
              width: `${dockPill.w}px`,
              height: `${dockPill.h}px`,
            } : undefined}
          />
          {navEntrees.map((e) => (
            <button
              key={e}
              ref={(el) => { dockBtnRefs.current[e] = el; }}
              type="button"
              aria-current={e === entree ? 'page' : undefined}
              data-pill={e === dockTarget ? '1' : '0'}
              tabIndex={navScrolled && (dockExpanded || e === entree) ? 0 : -1}
              onMouseEnter={() => setDockHovered(e)}
              onFocus={() => { setDockExpanded(true); setDockHovered(e); }}
              onBlur={() => setDockHovered((prev) => (prev === e ? null : prev))}
              onClick={() => {
                if (!dockExpanded) {
                  setDockExpanded(true);
                  return;
                }
                if (e === entree) {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  openTab(e);
                }
                setDockExpanded(false);
                setDockHovered(null);
              }}
            >
              {e}
              {liveTabs.has(e) && <span className="live" role="img" aria-label="tâche en cours" />}
              {e === 'Générer' && nbDrafts > 0 && <span className="dot" aria-label={`${nbDrafts} brouillon${nbDrafts > 1 ? 's' : ''}`}>{nbDrafts}</span>}
              {e === 'Cours' && nbImports > 0 && <span className="dot" aria-label={`${nbImports} import${nbImports > 1 ? 's' : ''} en attente`}>{nbImports}</span>}
            </button>
          ))}
        </div>
      </nav>
      <JobBar entree={entree} onGo={openTab} />
      <main className="screen" data-dir={tabDir}>
        <PageHead title={entree} lead={LEAD[entree]} dir={tabDir} />
        {showOnboarding && (
          <OnboardingCard
            hasGemini={hasGemini}
            hasContent={localItemsCount > 0}
            corpus={corpus}
            account={account}
            onGoCours={() => openTab('Cours')}
            onGoLibrary={() => { refreshCounts(); openTab('Bibliothèque'); }}
            onDismiss={() => setTick((n) => n + 1)}
          />
        )}
        {needsGeminiNotice && (
          <Notice action={<button className="btn" onClick={() => openTab('Réglages')}>Ouvrir les réglages</button>}>
            Ajoute ta clé Gemini dans Réglages pour générer des fiches ou transcrire tes cours.
          </Notice>
        )}
        {showBackupReminder && (
          <Notice
            action={(
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <button className="btn" onClick={() => void quickBackup()}>Exporter ma sauvegarde</button>
                <button className="btn ghost" onClick={() => setBackupDismissed(true)}>Plus tard</button>
              </div>
            )}
          >
            {backupAge.label} — pense à exporter ton espace pour protéger tes fiches sur cet appareil.
          </Notice>
        )}
        {visited.includes('Générer') && (
          <section className={entree === 'Générer' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Générer' ? tabDir : 'none'} hidden={entree !== 'Générer'}>
            <Generate
              db={db}
              initialBrief={redo}
              refs={refs}
              onRefsChange={changeRefs}
              onGoLibrary={() => openTab('Bibliothèque')}
              onOpenDraft={(d) => { setDraft(d); setEditPath(null); setFlashcardsMode('fiche'); openTab('Flashcards'); }}
              onDraftsChange={refreshCounts}
              refreshSignal={visitSeq['Générer']}
            />
          </section>
        )}
        {visited.includes('Flashcards') && (
          <section className={entree === 'Flashcards' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Flashcards' ? tabDir : 'none'} hidden={entree !== 'Flashcards'}>
            {(draft || editPath || flashcardsMode === 'fiche') && (
              <div className="fc-mode-bar">
                <SlidingGroup
                  ariaLabel="Mode Flashcards ou relecture de fiche"
                  value={flashcardsMode}
                  onChange={(v) => setFlashcardsMode(v as 'cards' | 'fiche')}
                  options={[
                    { value: 'cards', label: 'Flashcards & Anki' },
                    { value: 'fiche', label: 'Relecture de fiche' },
                  ]}
                />
              </div>
            )}
            {flashcardsMode === 'fiche' ? (
              <Review
                db={db}
                draft={draft}
                path={editPath}
                onGoto={(e) => openTab(e)}
                onDraftChange={setDraft}
                onPathChange={setEditPath}
                onGenerateFrom={generateFrom}
                onDeleted={() => { setDraft(null); setEditPath(null); setFlashcardsMode('cards'); refreshCounts(); }}
              />
            ) : (
              <Flashcards
                db={db}
                corpus={corpus}
                seed={flashcardSeed}
                onSeedConsumed={() => setFlashcardSeed(null)}
              />
            )}
          </section>
        )}
        {visited.includes('Bibliothèque') && (
          <section className={entree === 'Bibliothèque' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Bibliothèque' ? tabDir : 'none'} hidden={entree !== 'Bibliothèque'}>
            <Library
              db={db}
              onEdit={(p) => { setEditPath(p); setDraft(null); setFlashcardsMode('fiche'); openTab('Flashcards'); }}
              onEditCours={(seed) => { setCoursEdit(seed); openTab('Cours'); }}
              onStudy={(p) => { setKholleTargetPath(p); setKholleSeedMd(null); openTab('Khôlles & TD'); }}
              onRedo={(b) => { setRedo(b); openTab('Générer'); }}
              onSendRefs={sendRef}
              onItemDeleted={(deletedPath) => {
                if (editPath === deletedPath) setEditPath(null);
                refreshCounts();
              }}
              openDocPath={libraryOpenPath}
              onOpenDocConsumed={() => setLibraryOpenPath(null)}
              refreshSignal={visitSeq['Bibliothèque']}
              resetSignal={libraryResetSeq}
            />
          </section>
        )}
        {visited.includes('Khôlles & TD') && (
          <section className={entree === 'Khôlles & TD' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Khôlles & TD' ? tabDir : 'none'} hidden={entree !== 'Khôlles & TD'}>
            <KhollesTd
              db={db}
              initialPath={kholleTargetPath}
              initialSeed={kholleSeedMd}
              onGoLibrary={() => openTab('Bibliothèque')}
            />
          </section>
        )}
        {visited.includes('Cours') && (
          <section className={entree === 'Cours' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Cours' ? tabDir : 'none'} hidden={entree !== 'Cours'}>
            <Cours
              db={db}
              initialEdit={coursEdit}
              onEditConsumed={() => setCoursEdit(null)}
              onCreateAnki={(c) => { setFlashcardSeed({ ...c, seq: Date.now() }); setFlashcardsMode('cards'); openTab('Flashcards'); }}
              onQueueChange={refreshCounts}
            />
          </section>
        )}
        {visited.includes('Réglages') && (
          <section className={entree === 'Réglages' ? 'tab-pane is-active' : 'tab-pane'} data-dir={entree === 'Réglages' ? tabDir : 'none'} hidden={entree !== 'Réglages'}>
            <Settings db={db} account={account} />
          </section>
        )}
      </main>
      <nav className="mobile-tabbar" aria-label="Navigation mobile">
        {MOBILE_TABS.map(({ id, label, Icon }) => {
          const isActive = entree === id;
          return (
            <button
              key={id}
              type="button"
              className="mobile-tabbar-btn"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => openTab(id)}
            >
              <Icon weight={isActive ? 'fill' : 'regular'} size={19} aria-hidden="true" />
              <span>{label}</span>
              {id === 'Générer' && nbDrafts > 0 && <i className="mobile-tabbar-dot" aria-hidden="true" />}
              {id === 'Cours' && nbImports > 0 && <i className="mobile-tabbar-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={openTab}
        onOpenDoc={(item) => {
          if (item.kind === 'cours') {
            setLibraryOpenPath(item.path);
            openTab('Bibliothèque');
          } else {
            setEditPath(item.path);
            setDraft(null);
            setFlashcardsMode('fiche');
            openTab('Flashcards');
          }
        }}
        onOpenRss={(item: RssItem) => {
          setKholleTargetPath(null);
          setKholleSeedMd({ title: item.title, matiere: 'maths', markdown: `# ${item.title}\n\n${item.link}` });
          openTab('Khôlles & TD');
        }}
        onRefreshRss={() => { void handleRefreshRss(); }}
        corpus={corpus}
        db={db}
        navOrder={orderedEntrees}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <FigureZoomModal />
      <ShareBundleModal
        open={incomingShare !== null}
        mode="import"
        onClose={() => setIncomingShare(null)}
        corpus={corpus}
        initialImportInput={incomingShare ?? ''}
        defaults={loadLastClassification()}
        onImported={() => {
          refreshCounts();
          setLibraryResetSeq((n) => n + 1);
          openTab('Bibliothèque');
        }}
      />
    </div>
  );
}
