import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ImportQueue } from './lib/cours/queue';
import AppLogo from './ui/AppLogo';
import Cours, { type CoursEditSeed } from './ui/Cours';
import KhollesTd from './ui/KhollesTd';
import Generate from './ui/Generate';
import JobBar, { tabOfJob } from './ui/JobBar';
import OfflineIndicator from './ui/OfflineIndicator';
import OnboardingCard from './ui/OnboardingCard';
import PWAInstallButton from './ui/PWAInstallButton';
import { reconcile } from './ui/remoteJob';
import { useJobs } from './ui/useJobs';
import { EMPTY_REFS, loadRefs, mergeRef, refFromFiche, saveRefs, type Ref, type RefSet } from './lib/generate/refs';
import Library from './ui/Library';
import Review from './ui/Review';
import { slugify } from './lib/slug';
import { createBackup, formatBackupAge } from './lib/storage/backup';
import type { Brief, Fiche } from './lib/types';
import type { Draft } from './lib/storage/db';
import Settings from './ui/Settings';
import { useCorpus, useDb, useRepo } from './ui/hooks';
import { Notice, PageHead } from './ui/kit';
import { getSettings } from './lib/storage/settings';

export const ENTREES = ['Générer', 'Relire', 'Bibliothèque', 'Khôlles & TD', 'Cours', 'Réglages'] as const;
export type Entree = (typeof ENTREES)[number];

const LEAD: Record<Entree, string> = {
  Générer: 'Décris le sujet, Gemini écrit la fiche et la vérifie jusqu’à 4 fois avant de te la rendre.',
  Relire: 'Réorganise les blocs visuellement, corrige les textes et coche la liste de contrôle avant d’enregistrer.',
  Bibliothèque: 'Retrouve tes fiches et tes cours sur cet appareil, puis exporte-les en PDF, PNG ou vers Drive.',
  'Khôlles & TD': 'Prépare tes programmes de khôlle, feuilles de TD et fusions poly + notes avec révélation par tapotement, flux RSS et S2I Achard.',
  Cours: 'Transforme un PDF, un scan ou des photos en cours structuré, vérifié page par page et exportable en PDF.',
  Réglages: 'Ajoute ta clé Gemini, règle le routeur de modèles, le lexique d’abréviations et le style des PDF.',
};

export default function App() {
  const [entree, setEntree] = useState<Entree>('Générer');
  const [visited, setVisited] = useState<Entree[]>(['Générer']);
  const [visitSeq, setVisitSeq] = useState<Record<Entree, number>>({
    Générer: 1, Relire: 0, Bibliothèque: 0, 'Khôlles & TD': 0, Cours: 0, Réglages: 0,
  });
  const repo = useRepo();
  const db = useDb();
  const corpus = useCorpus(db, repo);
  const [redo, setRedo] = useState<Brief | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editPath, setEditPath] = useState<string | null>(null);
  const [coursEdit, setCoursEdit] = useState<CoursEditSeed | null>(null);
  const [kholleTargetPath, setKholleTargetPath] = useState<string | null>(null);
  const [kholleSeedMd, setKholleSeedMd] = useState<{ title: string; matiere: string; markdown: string } | null>(null);
  const [nbDrafts, setNbDrafts] = useState(0);
  const [nbImports, setNbImports] = useState(0);
  const [localItemsCount, setLocalItemsCount] = useState(0);
  const [refs, setRefs] = useState<RefSet>(EMPTY_REFS);
  const jobs = useJobs();
  const active = Object.values(jobs).find((j) => j && (j.state === 'running' || j.state === 'waiting'));
  const [, setTick] = useState(0);
  const [backupDismissed, setBackupDismissed] = useState(false);
  const quadrille = entree !== 'Relire';

  const openTab = useCallback((next: Entree) => {
    setEntree(next);
    setVisited((prev) => (prev.includes(next) ? prev : [...prev, next]));
    setVisitSeq((prev) => ({ ...prev, [next]: prev[next] + 1 }));
  }, []);

  const refreshCounts = useCallback(() => {
    if (db) {
      void db.listDrafts().then((l) => setNbDrafts(l.length));
      void new ImportQueue(db, async () => '').ids().then((ids) => setNbImports(ids.length)).catch(() => undefined);
    }
    if (corpus) void corpus.countLocalItems().then((c) => setLocalItemsCount(c.fiches + c.cours));
  }, [db, corpus]);

  useEffect(() => { refreshCounts(); }, [refreshCounts, entree]);
  useEffect(() => {
    const f = () => setTick((n) => n + 1);
    window.addEventListener('sequentia-settings-changed', f);
    return () => window.removeEventListener('sequentia-settings-changed', f);
  }, []);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [entree]);
  // Le titre de l'onglet du navigateur montre l'avancement même quand on regarde ailleurs.
  const activeLabel = active ? `${{ generate: 'Tour', cours: 'Lot', remote: 'GitHub' }[active.kind]} ${active.step}/${active.steps}` : '';
  const liveTabs = new Set(Object.values(jobs).filter((j) => j && (j.state === 'running' || j.state === 'waiting')).map((j) => tabOfJob(j!)));
  // « Envoyé à GitHub » : on peut quitter sans rien perdre, donc pas d'alerte avant de recharger.
  const blocking = Object.values(jobs).find((j) => j && (j.state === 'running' || j.state === 'waiting') && !(j.kind === 'remote' && j.step >= 2));
  useEffect(() => { document.title = `${active ? `⏳ ${activeLabel} · ` : ''}${entree} · Séquentia`; }, [entree, active, activeLabel]);
  // Recharger la page pendant une tâche la ferait perdre : on prévient.
  useEffect(() => {
    if (!blocking) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [!!blocking]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tâches envoyées à GitHub : envoi de ce qui attend, import des résultats prêts, à l'ouverture et au retour du réseau.
  useEffect(() => {
    if (!repo || !db) return;
    void reconcile(repo, db);
    const f = () => void reconcile(repo, db);
    window.addEventListener('online', f);
    return () => window.removeEventListener('online', f);
  }, [repo, db]);
  useEffect(() => { if (db) void loadRefs(db).then(setRefs); }, [db]);
  const changeRefs = (next: RefSet) => { setRefs(next); if (db) void saveRefs(db, next); };
  const sendRef = (ref: Ref) => { changeRefs(mergeRef(refs, ref)); openTab('Générer'); };
  /** Depuis Relire : la fiche affichée (validée ou non) devient la référence d'une nouvelle génération, avec son brief. */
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
  const hasGemini = !!s.geminiKey.trim();
  const showOnboarding = !s.onboardingDismissed && !repo && (!hasGemini || localItemsCount === 0) && entree !== 'Réglages';
  const backupAge = formatBackupAge(s.lastBackupAt);
  const showBackupReminder = !backupDismissed && !repo && (localItemsCount >= 2 || nbDrafts >= 1) && backupAge.stale && entree !== 'Réglages';
  const needsGeminiNotice = !hasGemini && (entree === 'Générer' || entree === 'Cours') && s.onboardingDismissed;

  const useClassicGrid = s.uiStyle === 'classique' ? quadrille : s.uiBg === 'quadrille' && quadrille;
  const effectiveBg = !quadrille ? 'papier' : s.uiBg;

  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Partial<Record<Entree, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ x: number; w: number; ready: boolean; animate: boolean }>({
    x: 0, w: 0, ready: false, animate: false,
  });

  const liveKey = [...liveTabs].sort().join(',');
  const measureIndicator = useCallback(() => {
    const navEl = navRef.current;
    const btn = tabRefs.current[entree];
    if (!navEl || !btn || btn.offsetWidth <= 0) return;
    const navRect = navEl.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const useRect = btnRect.width > 0 && navRect.width > 0;
    const x = useRect
      ? Math.round((btnRect.left - navRect.left + navEl.scrollLeft) * 10) / 10
      : btn.offsetParent === navEl
        ? btn.offsetLeft
        : Math.round(btnRect.left - navRect.left + navEl.scrollLeft);
    const w = useRect ? Math.round(btnRect.width * 10) / 10 : btn.offsetWidth;
    setIndicator((prev) => {
      if (prev.ready && prev.x === x && prev.w === w) return prev;
      return { x, w, ready: true, animate: prev.ready };
    });
  }, [entree]);

  useLayoutEffect(() => {
    measureIndicator();
  }, [measureIndicator, entree, nbDrafts, nbImports, liveKey]);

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

  return (
    <div
      className={`app${useClassicGrid ? ' grid-bg' : ''}`}
      data-ui-style={s.uiStyle}
      data-ui-bg={effectiveBg}
    >
      <div className="topbar">
        <AppLogo config={s.appLogo} />
        <div className="topbar-actions">
          <OfflineIndicator />
          <PWAInstallButton compact />
        </div>
      </div>
      <nav
        ref={navRef}
        className="nav"
        data-measured={indicator.ready ? '1' : '0'}
        aria-label="Navigation"
      >
        <span
          className="nav-indicator"
          data-animate={indicator.animate ? '1' : '0'}
          aria-hidden="true"
          style={indicator.ready ? { transform: `translate3d(${indicator.x}px, 0, 0)`, width: `${indicator.w}px` } : undefined}
        />
        {ENTREES.map((e) => (
          <button
            key={e}
            ref={(el) => { tabRefs.current[e] = el; }}
            aria-current={e === entree ? 'page' : undefined}
            onClick={() => openTab(e)}
          >
            {e}
            {liveTabs.has(e) && <span className="live" role="img" aria-label="tâche en cours" />}
            {e === 'Générer' && nbDrafts > 0 && <span className="dot" aria-label={`${nbDrafts} brouillon${nbDrafts > 1 ? 's' : ''}`}>{nbDrafts}</span>}
            {e === 'Cours' && nbImports > 0 && <span className="dot" aria-label={`${nbImports} import${nbImports > 1 ? 's' : ''} en attente`}>{nbImports}</span>}
          </button>
        ))}
      </nav>
      <JobBar entree={entree} onGo={openTab} />
      <main className="screen">
        <PageHead title={entree} lead={LEAD[entree]} />
        {showOnboarding && (
          <OnboardingCard
            hasGemini={hasGemini}
            hasContent={localItemsCount > 0}
            corpus={corpus}
            onGoSettings={() => openTab('Réglages')}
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
          <section className={entree === 'Générer' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Générer'}>
            <Generate
              repo={repo}
              db={db}
              initialBrief={redo}
              refs={refs}
              onRefsChange={changeRefs}
              onGoLibrary={() => openTab('Bibliothèque')}
              onOpenDraft={(d) => { setDraft(d); setEditPath(null); openTab('Relire'); }}
              refreshSignal={visitSeq['Générer']}
            />
          </section>
        )}
        {visited.includes('Relire') && (
          <section className={entree === 'Relire' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Relire'}>
            <Review
              repo={repo}
              db={db}
              draft={draft}
              path={editPath}
              onGoto={(e) => openTab(e)}
              onDraftChange={setDraft}
              onPathChange={setEditPath}
              onGenerateFrom={generateFrom}
            />
          </section>
        )}
        {visited.includes('Bibliothèque') && (
          <section className={entree === 'Bibliothèque' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Bibliothèque'}>
            <Library
              repo={repo}
              db={db}
              onEdit={(p) => { setEditPath(p); setDraft(null); openTab('Relire'); }}
              onEditCours={(seed) => { setCoursEdit(seed); openTab('Cours'); }}
              onStudy={(p) => { setKholleTargetPath(p); setKholleSeedMd(null); openTab('Khôlles & TD'); }}
              onRedo={(b) => { setRedo(b); openTab('Générer'); }}
              onSendRefs={sendRef}
              refreshSignal={visitSeq['Bibliothèque']}
            />
          </section>
        )}
        {visited.includes('Khôlles & TD') && (
          <section className={entree === 'Khôlles & TD' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Khôlles & TD'}>
            <KhollesTd
              repo={repo}
              db={db}
              initialPath={kholleTargetPath}
              initialSeed={kholleSeedMd}
              onGoLibrary={() => openTab('Bibliothèque')}
            />
          </section>
        )}
        {visited.includes('Cours') && (
          <section className={entree === 'Cours' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Cours'}>
            <Cours
              repo={repo}
              db={db}
              initialEdit={coursEdit}
              onEditConsumed={() => setCoursEdit(null)}
              onCreateAnki={(c) => { setKholleTargetPath(null); setKholleSeedMd(c); openTab('Khôlles & TD'); }}
              onQueueChange={refreshCounts}
            />
          </section>
        )}
        {visited.includes('Réglages') && (
          <section className={entree === 'Réglages' ? 'tab-pane is-active' : 'tab-pane'} hidden={entree !== 'Réglages'}>
            <Settings db={db} />
          </section>
        )}
      </main>
    </div>
  );
}
