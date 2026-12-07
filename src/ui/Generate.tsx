import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RequestBudget } from '../lib/gemini/budget';
import {
  MPSI_PROGRAMME,
  matchProgramEntries,
  type ProgramEntry,
} from '../lib/generate/programmes';
import {
  CATEGORY_LABELS,
  deleteReferenceDoc,
  importReferenceFile,
  loadReferenceDocs,
  suggestReferenceRange,
  type ReferenceCategory,
  type ReferenceDocRecord,
} from '../lib/generate/referenceDocs';
import { blockLabel, countBlocks, mergeRef, refFromJson, removeBlock, removeRef, type RefMode, type RefSet } from '../lib/generate/refs';
import type { GithubRepo } from '../lib/github/repo';
import { AuthError } from '../lib/errors';
import { dismissJob, isActive, isRunning } from '../lib/jobs/store';
import { slugify } from '../lib/slug';
import { draftFromJson } from '../lib/relire/importer';
import { exportDraft, type Db, type Draft } from '../lib/storage/db';
import { getSettings, saveSettings } from '../lib/storage/settings';
import type { Brief } from '../lib/types';
import { AttemptLog } from './status';
import DrivePickerPanel from './DrivePickerPanel';
import { TextArea, SelectField, TextField } from './Field';
import { FxButton } from './fx';
import { useCorpus } from './hooks';
import LiveProgress from './LiveProgress';
import { messageFor } from './messages';
import ModelSwitch from './ModelSwitch';
import { cancelRemote, generateSpec, sendRemote } from './remoteJob';
import { runGenerate, type ReferenceSelection } from './runGenerate';
import { useDriveAuth } from './useDriveAuth';
import { useJob } from './useJobs';
import { Empty, Notice, Quota, Section } from './kit';

type Props = {
  repo: GithubRepo | null; db: Db | null; initialBrief?: Brief | null; onOpenDraft: (d: Draft) => void;
  /** Blocs de la bibliothèque mis de côté pour cette génération (gérés par l'App : la Bibliothèque peut en ajouter). */
  refs: RefSet; onRefsChange: (r: RefSet) => void; onGoLibrary: () => void;
};

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const EMPTY = { matiere: 'maths', niveau: 'mpsi', chapitre: '', sujet: '', format: 'fiche', contenu: '', pieges: '', exemples: '', nbQcm: 2, exclure: '', consignes: '', schemas: 'auto' };
type Form = typeof EMPTY;

const toBrief = (f: Form): Brief => ({
  id: slugify(f.sujet) || 'brouillon', matiere: f.matiere, niveau: f.niveau, chapitre: f.chapitre, sujet: f.sujet,
  format: f.format === 'post' ? 'post' : 'fiche', contenu_obligatoire: lines(f.contenu), pieges: lines(f.pieges),
  exemples: lines(f.exemples), nb_qcm: f.nbQcm, exclure: lines(f.exclure), ...(f.consignes ? { consignes: f.consignes } : {}),
  schemas: f.schemas === 'oui' || f.schemas === 'non' ? f.schemas : 'auto',
});
const fromBrief = (b: Brief): Form => ({
  matiere: b.matiere, niveau: b.niveau, chapitre: b.chapitre, sujet: b.sujet, format: b.format ?? 'fiche',
  contenu: (b.contenu_obligatoire ?? []).join('\n'), pieges: (b.pieges ?? []).join('\n'), exemples: (b.exemples ?? []).join('\n'),
  nbQcm: b.nb_qcm ?? 2, exclure: (b.exclure ?? []).join('\n'), consignes: b.consignes ?? '', schemas: b.schemas ?? 'auto',
});

function formatDocSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

export function downloadText(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export default function Generate({ repo, db, initialBrief, onOpenDraft, refs, onRefsChange, onGoLibrary }: Props) {
  const corpus = useCorpus(db, repo);
  const [f, setF] = useState<Form>(EMPTY);
  const [msg, setMsg] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [used, setUsed] = useState('');
  const [pasteJson, setPasteJson] = useState('');
  const refsEl = useRef<HTMLDivElement>(null);
  const prevCount = useRef(countBlocks(refs));

  // Mode prépa / BASED : programme officiel MPSI + manuels / Tout-en-un de référence
  const [useProgram, setUseProgram] = useState(true);
  const [manualProgIds, setManualProgIds] = useState<string[] | null>(null);
  const [compareMode, setCompareMode] = useState(true);
  const [refDocs, setRefDocs] = useState<ReferenceDocRecord[]>([]);
  const [docCategory, setDocCategory] = useState<ReferenceCategory>('manuel');
  const [selectedDocs, setSelectedDocs] = useState<Record<string, { checked: boolean; fromPage: number; toPage: number }>>({});
  const [docBusy, setDocBusy] = useState(false);
  const [showDrive, setShowDrive] = useState(false);
  const drive = useDriveAuth();

  // La génération vit hors de ce composant : changer d'onglet ne l'interrompt pas, et son état est relu ici au retour.
  const job = useJob('generate');
  const localBusy = job?.state === 'running';
  // Génération envoyée à GitHub : elle continue sans l'appli ; son état est relu ici dès qu'on revient.
  const rjob = useJob('remote');
  const rMine = rjob && (rjob.tab ?? 'Générer') === 'Générer' ? rjob : undefined;
  const rActive = !!rMine && (rMine.state === 'running' || rMine.state === 'waiting');
  const busy = localBusy || rActive;
  const settings = getSettings();
  const canRemote = settings.modeAvance && !!repo;
  const [remote, setRemote] = useState(() => settings.modeAvance && settings.generationDistante);
  const termine = (j?: typeof job) => (j && (j.state === 'done' || j.state === 'error') && !j.dismissed ? j : null);
  const finished = termine(job) ?? termine(rMine);
  const problems = finished?.problems ?? [];

  const refresh = useCallback(async () => {
    if (db) {
      setDrafts(await db.listDrafts());
      setRefDocs(await loadReferenceDocs(db));
    }
    const s = getSettings();
    const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
    setUsed(`${u.day}/${u.limit}`);
  }, [db]);
  useEffect(() => { void refresh(); }, [refresh, job?.state, rMine?.state]);
  useEffect(() => { if (initialBrief) setF(fromBrief(initialBrief)); }, [initialBrief]);
  useEffect(() => {
    const n = countBlocks(refs);
    if (n > prevCount.current) refsEl.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    prevCount.current = n;
  }, [refs]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  // Chapitres du BO MPSI disponibles et sélectionnés automatiquement selon matière/sujet
  const availableProgramEntries = useMemo(
    () => (f.niveau === 'mpsi' ? MPSI_PROGRAMME.filter((p) => p.matiere === f.matiere) : []),
    [f.matiere, f.niveau],
  );
  const autoProgramEntries = useMemo(
    () => matchProgramEntries(f.matiere, f.niveau, `${f.chapitre} ${f.sujet} ${f.contenu}`, 2),
    [f.matiere, f.niveau, f.chapitre, f.sujet, f.contenu],
  );
  const selectedProgramEntries: ProgramEntry[] = useMemo(() => {
    if (!useProgram || f.niveau !== 'mpsi') return [];
    if (manualProgIds === null) return autoProgramEntries;
    return availableProgramEntries.filter((e) => manualProgIds.includes(e.id));
  }, [useProgram, f.niveau, manualProgIds, autoProgramEntries, availableProgramEntries]);

  const toggleProgramEntry = (id: string) => {
    const current = manualProgIds ?? autoProgramEntries.map((e) => e.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setManualProgIds(next);
  };

  /** Importe un livre PDF (Tout-en-un, vrai cours, BO) ou fichier texte de référence dans IndexedDB. */
  const importRefDocuments = async (files: FileList | File[] | null) => {
    if (!files?.length || !db) return;
    setDocBusy(true);
    setMsg('');
    try {
      const added: ReferenceDocRecord[] = [];
      for (const file of [...files]) {
        const rec = await importReferenceFile(db, file, {
          category: docCategory,
          matiere: f.matiere,
          niveau: f.niveau,
        });
        added.push(rec);
      }
      const nextList = await loadReferenceDocs(db);
      setRefDocs(nextList);
      setSelectedDocs((prev) => {
        const next = { ...prev };
        for (const doc of added) {
          const range = suggestReferenceRange(doc, `${f.chapitre} ${f.sujet}`);
          next[doc.id] = { checked: true, fromPage: range.fromPage, toPage: range.toPage };
        }
        return next;
      });
      setMsg(`${added.length} document${added.length > 1 ? 's' : ''} de référence ajouté${added.length > 1 ? 's' : ''}`);
    } catch (e) {
      setMsg((e as Error).message || 'Impossible d’importer ce document de référence.');
    } finally {
      setDocBusy(false);
    }
  };

  const toggleRefDoc = (doc: ReferenceDocRecord, checked: boolean) => {
    setSelectedDocs((prev) => {
      const existing = prev[doc.id];
      if (existing) return { ...prev, [doc.id]: { ...existing, checked } };
      const range = suggestReferenceRange(doc, `${f.chapitre} ${f.sujet}`);
      return { ...prev, [doc.id]: { checked, fromPage: range.fromPage, toPage: range.toPage } };
    });
  };

  const updateDocRange = (doc: ReferenceDocRecord, patch: Partial<{ fromPage: number; toPage: number }>) => {
    setSelectedDocs((prev) => {
      const cur = prev[doc.id] ?? { checked: true, fromPage: 1, toPage: Math.min(doc.pageCount, 10) };
      const fromPage = Math.max(1, Math.min(doc.pageCount, patch.fromPage ?? cur.fromPage));
      const rawTo = Math.max(fromPage, Math.min(doc.pageCount, patch.toPage ?? cur.toPage));
      const toPage = Math.min(rawTo, fromPage + 15);
      return { ...prev, [doc.id]: { ...cur, fromPage, toPage } };
    });
  };

  const autoLocateDoc = (doc: ReferenceDocRecord) => {
    const range = suggestReferenceRange(doc, `${f.chapitre} ${f.sujet} ${f.contenu}`);
    setSelectedDocs((prev) => ({
      ...prev,
      [doc.id]: { checked: true, fromPage: range.fromPage, toPage: range.toPage },
    }));
    setMsg(
      range.matchedKeywords > 0
        ? `Pages ciblées automatiquement pour « ${doc.title} » : p. ${range.fromPage}–${range.toPage}.`
        : `Aucun mot-clé exact indexé dans « ${doc.title} » : ajuste les pages p. ${range.fromPage}–${range.toPage} manuellement.`,
    );
  };

  /** Un fichier .json : un brief remplit le formulaire ; une fiche ou une liste de blocs devient une référence. */
  const importJson = async (file: File | undefined) => {
    if (!file) return;
    let text = '';
    try { text = await file.text(); JSON.parse(text); } catch { setMsg("Ce fichier n'est pas lisible comme fiche ou modèle"); return; }
    const data = JSON.parse(text) as unknown;
    if (Array.isArray(data) || (typeof data === 'object' && data !== null && 'pages' in data)) {
      try {
        const ref = refFromJson(text, file.name.replace(/\.json$/i, ''));
        onRefsChange(mergeRef(refs, ref));
        setMsg(`${ref.blocks.length} bloc${ref.blocks.length > 1 ? 's' : ''} ajouté${ref.blocks.length > 1 ? 's' : ''} aux références`);
      } catch (e) { setMsg((e as Error).message); }
      return;
    }
    setF(fromBrief(data as Brief)); setMsg('');
  };

  const addPasted = () => {
    try {
      const ref = refFromJson(pasteJson);
      onRefsChange(mergeRef(refs, ref));
      setPasteJson('');
      setMsg(`${ref.blocks.length} bloc${ref.blocks.length > 1 ? 's' : ''} ajouté${ref.blocks.length > 1 ? 's' : ''} aux références`);
    } catch (e) { setMsg((e as Error).message); }
  };

  /** Enregistre un brouillon sur l'appareil, valide ou non : rien n'est publié tant qu'on ne valide pas. */
  const addDraft = async (text: string) => {
    if (!db) { setMsg('La base locale n’est pas prête'); return; }
    const d = draftFromJson(text);
    await db.putDraft(d);
    await refresh();
    setMsg(d.fiche ? `Brouillon ajouté : ${d.fiche.meta.titre}. Relis-le, corrige-le, puis valide-le` : 'Contenu enregistré comme brouillon incomplet : corrige-le dans Relire');
  };

  const activeReferenceSelections: ReferenceSelection[] = useMemo(
    () =>
      refDocs
        .filter((d) => selectedDocs[d.id]?.checked)
        .map((d) => {
          const st = selectedDocs[d.id];
          return { docId: d.id, fromPage: st.fromPage, toPage: st.toPage };
        }),
    [refDocs, selectedDocs],
  );

  const run = async () => {
    const s = getSettings();
    const useRemote = canRemote && remote;
    if (!useRemote && !s.geminiKey) { setMsg(messageFor(new AuthError())); return; }
    if (!db || !corpus) { setMsg('La base locale est en cours de chargement, réessaie dans un instant.'); return; }
    if (!f.sujet.trim() || !f.chapitre.trim()) { setMsg('Renseigne au moins le chapitre et le sujet'); return; }
    if (useRemote && repo) {
      if (isActive('remote')) { setMsg('Une tâche GitHub est déjà en cours'); return; }
      setMsg('');
      void sendRemote({ repo, db, spec: generateSpec(toBrief(f), refs) });
      return;
    }
    if (isRunning('generate')) { setMsg('Une génération est déjà en cours'); return; }
    setMsg('');
    void runGenerate({
      repo: corpus,
      db,
      brief: toBrief(f),
      refs,
      programEntries: selectedProgramEntries,
      referenceSelections: activeReferenceSelections,
      compareMode: compareMode && (selectedProgramEntries.length > 0 || activeReferenceSelections.length > 0),
    });
  };

  const MATIERES = ['maths', 'physique', 'chimie', 'si', 'philosophie', 'histoire'];
  const pret = f.sujet.trim() && f.chapitre.trim();
  const nRefs = countBlocks(refs);
  const notice = msg || finished?.message || '';
  const noticeKind = msg ? (/aux références|Brouillon ajouté|ajouté|ciblées/i.test(msg) ? 'ok' as const : 'info' as const) : finished?.outcome === 'ok' ? 'ok' as const : 'error' as const;

  return (
    <div>
      <div className="card">
        <label className="drop">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
          <div><b>Reprendre un brief ou une fiche</b><span>Un brief .json remplit le formulaire ; une fiche ou des blocs deviennent des références</span></div>
          <input type="file" accept="application/json,.json" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
        </label>

        <Section title="Le sujet" hint="Ces deux champs sont obligatoires.">
          <div className="grid3">
            <SelectField label="Matière" value={f.matiere} onChange={(e) => { set('matiere', e.target.value); setManualProgIds(null); }}>{MATIERES.map((m) => <option key={m}>{m}</option>)}</SelectField>
            <SelectField label="Niveau" value={f.niveau} onChange={(e) => { set('niveau', e.target.value); setManualProgIds(null); }}><option>mpsi</option><option>terminale</option></SelectField>
            <SelectField label="Format" value={f.format} onChange={(e) => set('format', e.target.value)}><option value="fiche">Fiche A4</option><option value="post">Post 4:5</option></SelectField>
          </div>
          <div className="grid2">
            <TextField label="Chapitre" required value={f.chapitre} onChange={(e) => set('chapitre', e.target.value)} />
            <TextField label="Sujet de la fiche" required value={f.sujet} onChange={(e) => set('sujet', e.target.value)} />
          </div>
        </Section>

        <Section title="Ce que la fiche doit contenir" hint="Une idée par ligne. Plus c’est précis, moins il y a de tours de correction.">
          <TextArea label="Points obligatoires" rows={4} value={f.contenu} onChange={(e) => set('contenu', e.target.value)} />
          <div className="grid2">
            <TextArea label="Pièges à signaler" rows={3} value={f.pieges} onChange={(e) => set('pieges', e.target.value)} />
            <TextArea label="Exemples à inclure" rows={3} value={f.exemples} onChange={(e) => set('exemples', e.target.value)} />
          </div>
          <TextField label="Nombre de QCM" type="number" min={0} inputMode="numeric" fieldStyle={{ maxWidth: 260 }} value={f.nbQcm} onChange={(e) => set('nbQcm', Math.max(0, Number(e.target.value) || 0))} />
        </Section>

        <Section
          title="Programme officiel MPSI & manuels de référence"
          hint="Fais comparer tes notes avec le BO officiel et des manuels PDF (Tout-en-un, vrai cours, annales) pour obtenir des fiches ultra-rigoureuses sans hors-programme."
        >
          <div className="gen-based-box">
            {f.niveau === 'mpsi' ? (
              <div className="prog-box">
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={useProgram}
                    onChange={(e) => setUseProgram(e.target.checked)}
                  />
                  <span>
                    <b>Inclure le programme officiel MPSI (BO CPGE)</b>
                    <small className="muted" style={{ display: 'block' }}>
                      {availableProgramEntries.length > 0
                        ? `${selectedProgramEntries.length} chapitre${selectedProgramEntries.length > 1 ? 's' : ''} officiel${selectedProgramEntries.length > 1 ? 's' : ''} injecté${selectedProgramEntries.length > 1 ? 's' : ''} (exigibles + bornes hors-programme).`
                        : 'Aucun module pré-encodé pour cette matière : importe ton programme officiel PDF ci-dessous.'}
                    </small>
                  </span>
                </label>

                {useProgram && availableProgramEntries.length > 0 && (
                  <details className="adv" style={{ marginTop: 8, paddingTop: 8 }}>
                    <summary>
                      Voir / ajuster les chapitres BO ciblés ({selectedProgramEntries.map((e) => e.titre).join(' · ') || 'aucun'})
                    </summary>
                    <div className="toolbar" style={{ marginTop: 8, marginBottom: 8 }}>
                      <button
                        type="button"
                        className="btn ghost expert-mini-btn"
                        onClick={() => setManualProgIds(null)}
                      >
                        Détection automatique
                      </button>
                    </div>
                    <ul className="ref-doc-list">
                      {availableProgramEntries.map((entry) => {
                        const checked = selectedProgramEntries.some((s) => s.id === entry.id);
                        return (
                          <li key={entry.id} className="ref-doc-row">
                            <label className="check-row" style={{ flex: '1 1 240px' }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleProgramEntry(entry.id)}
                              />
                              <span>
                                <b>{entry.titre}</b>
                                <small className="muted" style={{ display: 'block' }}>
                                  Hors-programme : {entry.horsProgramme[0]}
                                </small>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </div>
            ) : (
              <p className="muted" style={{ margin: '0 0 8px' }}>
                Le programme officiel intégré est actif en niveau <b>MPSI</b>. Tu peux tout de même joindre un programme ou manuel PDF ci-dessous.
              </p>
            )}

            <div className="ref-upload-bar">
              <SelectField
                label="Type de document"
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as ReferenceCategory)}
                fieldStyle={{ margin: 0, flex: '1 1 220px' }}
              >
                <option value="manuel">{CATEGORY_LABELS.manuel}</option>
                <option value="programme">{CATEGORY_LABELS.programme}</option>
                <option value="annales">{CATEGORY_LABELS.annales}</option>
              </SelectField>
              <label className="btn ghost" style={{ cursor: 'pointer' }}>
                {docBusy ? 'Indexation…' : 'Ajouter un PDF / manuel'}
                <input
                  type="file"
                  multiple
                  accept="application/pdf,.md,.tex,.txt"
                  hidden
                  disabled={docBusy}
                  onChange={(e) => { void importRefDocuments(e.target.files); e.target.value = ''; }}
                />
              </label>
              <button type="button" className="btn ghost" disabled={docBusy} onClick={() => setShowDrive((v) => !v)}>
                {showDrive ? 'Masquer Drive' : 'Depuis Google Drive'}
              </button>
            </div>

            {showDrive && (
              <DrivePickerPanel
                drive={drive}
                onImport={async (imported) => { await importRefDocuments(imported); }}
                onClose={() => setShowDrive(false)}
              />
            )}

            {refDocs.length > 0 && (
              <ul className="ref-doc-list">
                {refDocs.map((doc) => {
                  const st = selectedDocs[doc.id] ?? { checked: false, fromPage: 1, toPage: Math.min(doc.pageCount, 10) };
                  return (
                    <li key={doc.id} className="ref-doc-row">
                      <div className="ref-doc-head">
                        <label className="check-row" style={{ flex: '1 1 220px' }}>
                          <input
                            type="checkbox"
                            checked={st.checked}
                            onChange={(e) => toggleRefDoc(doc, e.target.checked)}
                          />
                          <span>
                            <b>{doc.title}</b>
                            <small className="muted" style={{ display: 'block' }}>
                              {CATEGORY_LABELS[doc.category]} · {doc.pageCount} p. · {formatDocSize(doc.sizeBytes)}
                            </small>
                          </span>
                        </label>
                        <button
                          type="button"
                          className="btn ghost expert-mini-btn"
                          onClick={async () => {
                            if (!db) return;
                            const next = await deleteReferenceDoc(db, doc.id);
                            setRefDocs(next);
                          }}
                        >
                          Retirer
                        </button>
                      </div>
                      {st.checked && doc.mime === 'application/pdf' && (
                        <div className="ref-range-row">
                          <label>
                            <span>De p.</span>
                            <input
                              type="number"
                              min={1}
                              max={doc.pageCount}
                              value={st.fromPage}
                              onChange={(e) => updateDocRange(doc, { fromPage: Number(e.target.value) })}
                            />
                          </label>
                          <label>
                            <span>À p.</span>
                            <input
                              type="number"
                              min={st.fromPage}
                              max={Math.min(doc.pageCount, st.fromPage + 15)}
                              value={st.toPage}
                              onChange={(e) => updateDocRange(doc, { toPage: Number(e.target.value) })}
                            />
                          </label>
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            onClick={() => autoLocateDoc(doc)}
                          >
                            Trouver pages auto
                          </button>
                          <small className="muted">(max 16 p. envoyées)</small>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {(selectedProgramEntries.length > 0 || activeReferenceSelections.length > 0) && (
              <label className="check-row" style={{ marginTop: 10 }}>
                <input
                  type="checkbox"
                  checked={compareMode}
                  onChange={(e) => setCompareMode(e.target.checked)}
                />
                <span>
                  <b>Mode comparaison critique</b>
                  <small className="muted" style={{ display: 'block' }}>
                    Croise tes extraits de cours avec les manuels et le BO : corrige les hypothèses manquantes et ajoute les pièges classiques.
                  </small>
                </span>
              </label>
            )}
          </div>
        </Section>

        <div ref={refsEl}>
          <Section title="Références de la bibliothèque" hint="Des blocs de fiches existantes que Gemini doit reprendre ou imiter. Choisis-les dans la Bibliothèque, dépose un .json ou colle du JSON.">
            {refs.items.length === 0 && <p className="muted" style={{ margin: '0 0 12px' }}>Aucune référence pour l’instant.</p>}
            {refs.items.length > 0 && (
              <ul className="rows" style={{ marginBottom: 12 }}>
                {refs.items.map((r) => (
                  <li key={r.id} className="rowcard">
                    <div className="what"><b>{r.titre}</b><small>{r.blocks.length} bloc{r.blocks.length > 1 ? 's' : ''}{r.matiere ? ` · ${r.matiere}` : ''}</small></div>
                    <div className="acts"><button onClick={() => onRefsChange(removeRef(refs, r.id))}>Retirer</button></div>
                    <details className="adv" style={{ flexBasis: '100%', marginTop: 0, paddingTop: 8 }}>
                      <summary>Voir les blocs</summary>
                      <ul className="lots">
                        {r.blocks.map((b) => (
                          <li key={`${b.page}.${b.index}`}>
                            <span>{blockLabel(b.block)}</span>
                            <span className="note">page {b.page + 1}</span>
                            <button className="btn ghost" style={{ minHeight: 32, padding: '0 14px', fontSize: 14 }} aria-label={`Retirer ${blockLabel(b.block)}`} onClick={() => onRefsChange(removeBlock(refs, r.id, b.page, b.index))}>Retirer</button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            )}
            {nRefs > 0 && (
              <SelectField label="Comment les utiliser ?" value={refs.mode} onChange={(e) => onRefsChange({ ...refs, mode: e.target.value as RefMode })}>
                <option value="inspire">S’en inspirer (structure et style)</option>
                <option value="reprendre">Les reprendre dans la fiche</option>
              </SelectField>
            )}
            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button className="btn ghost" onClick={onGoLibrary}>Choisir dans la bibliothèque</button>
              {nRefs > 0 && <button onClick={() => onRefsChange({ ...refs, items: [] })}>Tout retirer</button>}
            </div>
            <details className="adv">
              <summary>Coller du JSON (fiche, bloc ou liste de blocs)</summary>
              <TextArea label="JSON" rows={4} value={pasteJson} onChange={(e) => setPasteJson(e.target.value)} />
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <button className="btn" disabled={!pasteJson.trim()} onClick={addPasted}>Ajouter aux références</button>
                <button disabled={!pasteJson.trim()} onClick={() => { void addDraft(pasteJson); setPasteJson(''); }}>Ouvrir comme brouillon</button>
              </div>
            </details>
          </Section>
        </div>

        <details className="adv" open={!!(f.exclure || f.consignes)}>
          <summary>Options avancées</summary>
          <TextArea label="À exclure" rows={2} hint="Notions à ne pas aborder, une par ligne." value={f.exclure} onChange={(e) => set('exclure', e.target.value)} />
          <SelectField label="Schémas et graphes" value={f.schemas} onChange={(e) => set('schemas', e.target.value)}>
            <option value="auto">Automatique (quand c’est utile)</option>
            <option value="oui">Au moins un graphe si le sujet s’y prête</option>
            <option value="non">Aucun</option>
          </SelectField>
          <TextArea label="Consignes de style" rows={2} value={f.consignes} onChange={(e) => set('consignes', e.target.value)} />
        </details>
      </div>

      {notice && !busy && (
        <Notice kind={noticeKind} action={!msg && finished ? <button onClick={() => dismissJob(finished.kind)}>Fermer</button> : undefined}>{notice}</Notice>
      )}
      {problems.length > 0 && !busy && (
        <details className="adv" style={{ marginTop: -8, marginBottom: 20 }}>
          <summary>{problems.length} point{problems.length > 1 ? 's' : ''} à corriger dans la fiche</summary>
          <ul>{problems.map((p, i) => <li key={i}>{p.code}{p.path ? ` ${p.path}` : ''} : {p.message}</li>)}</ul>
        </details>
      )}

      <div className={canRemote ? 'modelrow grid2' : 'modelrow'}>
        <ModelSwitch compact />
        {canRemote && (
          <SelectField label="Où générer" value={remote ? 'github' : 'local'} onChange={(e) => { const v = e.target.value === 'github'; setRemote(v); saveSettings({ generationDistante: v }); }}>
            <option value="local">Sur cet appareil</option>
            <option value="github">Sur GitHub (arrière-plan : tu peux quitter l’appli)</option>
          </SelectField>
        )}
      </div>
      <div className="actionbar">
        <div className="grow">
          {localBusy && job ? <LiveProgress job={job} /> : rActive && rMine ? (
            <>
              <LiveProgress job={rMine} />
              {rMine.step >= 2 && repo && <button style={{ marginTop: 8 }} onClick={() => void cancelRemote(repo)}>Annuler sur GitHub</button>}
            </>
          ) : pret ? <Quota used={used} /> : <span>Renseigne le chapitre et le sujet pour lancer la génération.</span>}
        </div>
        <div className="btns">
          <FxButton fx="magnetic" className="btn btn-lg" disabled={busy || !pret} onClick={() => void run()}>{busy ? 'Génération en cours…' : canRemote && remote ? 'Envoyer à GitHub' : 'Générer la fiche'}</FxButton>
        </div>
      </div>
      <AttemptLog refreshKey={`${notice}|${job?.state}|${job?.step}`} />

      <h2 className="h2">Brouillons <small>{drafts.length > 0 ? `${drafts.length} à relire` : ''}</small></h2>
      <div className="toolbar">
        <label className="btn ghost" style={{ cursor: 'pointer' }}>
          Importer une fiche sauvegardée
          <input type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await addDraft(await f.text()); }} />
        </label>
      </div>
      {drafts.length === 0 && <Empty title="Aucun brouillon">Les fiches générées arrivent ici, prêtes à être relues avant d’être ajoutées à ton espace.</Empty>}
      <ul className="rows">
        {drafts.map((d) => (
          <li key={d.id} className="rowcard">
            <div className="what">
              <b>{d.fiche?.meta.titre ?? d.id}</b>
              <small>{d.fiche ? <span className="chip" data-k="accent">À relire</span> : <span className="chip">Dernier essai incomplet</span>}</small>
            </div>
            <div className="acts">
              <button className="btn" onClick={() => onOpenDraft(d)}>Relire</button>
              <button onClick={() => downloadText(`${d.id}.json`, exportDraft(d))}>Exporter</button>
              <button onClick={async () => { await db?.deleteDraft(d.id); await refresh(); }}>Supprimer</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
