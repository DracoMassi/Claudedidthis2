import { useCallback, useEffect, useState } from 'react';
import AnkiDeck, { type AnkiPrefillTarget } from './ui/AnkiDeck';
import AppLogo from './ui/AppLogo';
import Cours, { type CoursEditSeed } from './ui/Cours';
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

export const ENTREES = ['Générer', 'Relire', 'Bibliothèque', 'Réviser', 'Cours', 'Réglages'] as const;
export type Entree = (typeof ENTREES)[number];

const LEAD: Record<Entree, string> = {
  Générer: 'Décris le sujet, Gemini écrit la fiche et la vérifie jusqu’à 4 fois avant de te la rendre.',
  Relire: 'Réorganise les blocs visuellement, corrige les textes et coche la liste de contrôle avant d’enregistrer.',
  Bibliothèque: 'Retrouve tes fiches et tes cours sur cet appareil, puis exporte-les en PDF, PNG ou vers Drive.',
  Réviser: 'Glisse un document, scanne un cours ou choisis une fiche, puis paramètre le nombre et le type de cartes à réviser.',
  Cours: 'Transforme un PDF, un scan ou des photos en cours structuré, vérifié page par page et exportable en PDF.',
  Réglages: 'Ajoute ta clé Gemini, synchronise ton espace et personnalise le style comme le logo de l’appli.',
};

export default function App() {
  const [entree, setEntree] = useState<Entree>('Générer');
  const repo = useRepo();
  const db = useDb();
  const corpus = useCorpus(db, repo);
  const [redo, setRedo] = useState<Brief | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editPath, setEditPath] = useState<string | null>(null);
  const [coursEdit, setCoursEdit] = useState<CoursEditSeed | null>(null);
  const [ankiTarget, setAnkiTarget] = useState<AnkiPrefillTarget | null>(null);
  const [nbDrafts, setNbDrafts] = useState(0);
  const [localItemsCount, setLocalItemsCount] = useState(0);
  const [refs, setRefs] = useState<RefSet>(EMPTY_REFS);
  const jobs = useJobs();
  const active = Object.values(jobs).find((j) => j && (j.state === 'running' || j.state === 'waiting'));
  const [, setTick] = useState(0);
  const [backupDismissed, setBackupDismissed] = useState(false);
  const quadrille = entree !== 'Relire';

  const refreshCounts = useCallback(() => {
    if (db) void db.listDrafts().then((l) => setNbDrafts(l.length));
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
  const sendRef = (ref: Ref) => { changeRefs(mergeRef(refs, ref)); setEntree('Générer'); };
  /** Depuis Relire : la fiche affichée (validée ou non) devient la référence d'une nouvelle génération, avec son brief. */
  const generateFrom = (f: Fiche) => {
    changeRefs({ ...mergeRef(refs, refFromFiche(f)), mode: 'reprendre' });
    setRedo(f.meta.brief ?? { id: slugify(f.meta.titre), matiere: f.meta.matiere, niveau: f.meta.niveau, chapitre: f.meta.chapitre, sujet: f.meta.titre });
    setEntree('Générer');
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
      <nav className="nav" aria-label="Navigation">
        {ENTREES.map((e) => (
          <button key={e} aria-current={e === entree ? 'page' : undefined} onClick={() => setEntree(e)}>
            {e}
            {liveTabs.has(e) && <span className="live" role="img" aria-label="tâche en cours" />}
            {e === 'Générer' && nbDrafts > 0 && <span className="dot" aria-label={`${nbDrafts} brouillon${nbDrafts > 1 ? 's' : ''}`}>{nbDrafts}</span>}
          </button>
        ))}
      </nav>
      <JobBar entree={entree} onGo={setEntree} />
      <main className="screen" key={entree}>
        <PageHead title={entree} lead={LEAD[entree]} />
        {showOnboarding && (
          <OnboardingCard
            hasGemini={hasGemini}
            hasContent={localItemsCount > 0}
            corpus={corpus}
            onGoSettings={() => setEntree('Réglages')}
            onGoCours={() => setEntree('Cours')}
            onGoLibrary={() => { refreshCounts(); setEntree('Bibliothèque'); }}
            onDismiss={() => setTick((n) => n + 1)}
          />
        )}
        {needsGeminiNotice && (
          <Notice action={<button className="btn" onClick={() => setEntree('Réglages')}>Ouvrir les réglages</button>}>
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
        {entree === 'Réglages' ? <Settings db={db} />
          : entree === 'Cours' ? <Cours repo={repo} db={db} initialEdit={coursEdit} onEditConsumed={() => setCoursEdit(null)} onCreateAnki={(c) => { setAnkiTarget(c); setEntree('Réviser'); }} />
          : entree === 'Réviser' ? <AnkiDeck repo={repo} db={db} initialTarget={ankiTarget} onGoLibrary={() => setEntree('Bibliothèque')} />
          : entree === 'Relire' ? <Review repo={repo} db={db} draft={draft} path={editPath} onGoto={(e) => setEntree(e)} onDraftChange={setDraft} onPathChange={setEditPath} onGenerateFrom={generateFrom} />
          : entree === 'Générer' ? <Generate repo={repo} db={db} initialBrief={redo} refs={refs} onRefsChange={changeRefs} onGoLibrary={() => setEntree('Bibliothèque')} onOpenDraft={(d) => { setDraft(d); setEditPath(null); setEntree('Relire'); }} />
          : <Library repo={repo} db={db} onEdit={(p) => { setEditPath(p); setDraft(null); setEntree('Relire'); }} onEditCours={(seed) => { setCoursEdit(seed); setEntree('Cours'); }} onStudy={(p) => { setAnkiTarget({ path: p }); setEntree('Réviser'); }} onRedo={(b) => { setRedo(b); setEntree('Générer'); }} onSendRefs={sendRef} />}
      </main>
    </div>
  );
}
