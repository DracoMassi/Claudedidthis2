import { useCallback, useEffect, useRef, useState } from 'react';
import {
  loadLastClassification,
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { RequestBudget } from '../lib/gemini/budget';
import { blockLabel, countBlocks, mergeRef, refFromJson, removeBlock, removeRef, type RefMode, type RefSet } from '../lib/generate/refs';
import type { GithubRepo } from '../lib/github/repo';
import { AuthError } from '../lib/errors';
import { dismissJob, isActive, isRunning } from '../lib/jobs/store';
import { loadIndex, itemDisplayTitle, type LibraryItem } from '../lib/library/index';
import { formatProblemLabel } from '../lib/relire/labels';
import { slugify } from '../lib/slug';
import { draftFromJson } from '../lib/relire/importer';
import { readLocalCorpus } from '../lib/storage/corpus';
import { exportDraft, type Db, type Draft } from '../lib/storage/db';
import { getSettings, saveSettings } from '../lib/storage/settings';
import type { Brief, FicheDensite } from '../lib/types';
import { AttemptLog } from './status';
import { TextArea, SelectField, TextField } from './Field';
import { FxButton } from './fx';
import { useCorpus } from './hooks';
import LiveProgress from './LiveProgress';
import { messageFor } from './messages';
import ModelSwitch from './ModelSwitch';
import ProgramAndRefsPanel, { useProgramAndRefs } from './ProgramAndRefsPanel';
import { cancelRemote, generateSpec, sendRemote } from './remoteJob';
import { runGenerate } from './runGenerate';
import { useJob } from './useJobs';
import { Empty, Notice, Quota, Section } from './kit';

type Props = {
  repo: GithubRepo | null; db: Db | null; initialBrief?: Brief | null; onOpenDraft: (d: Draft) => void;
  /** Blocs de la bibliothèque mis de côté pour cette génération (gérés par l'App : la Bibliothèque peut en ajouter). */
  refs: RefSet; onRefsChange: (r: RefSet) => void; onGoLibrary: () => void;
  refreshSignal?: number;
};

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const EMPTY = { matiere: 'maths', niveau: 'mpsi', chapitre: '', sujet: '', format: 'fiche', densite: 'standard' as FicheDensite, sourceCours: [] as string[], contenu: '', pieges: '', exemples: '', nbQcm: 2, exclure: '', consignes: '', schemas: 'auto' };
type Form = typeof EMPTY;

const makeInitialForm = (): Form => ({ ...EMPTY, ...loadLastClassification() });

const toBrief = (f: Form): Brief => ({
  id: slugify(f.sujet) || 'brouillon', matiere: f.matiere, niveau: f.niveau, chapitre: f.chapitre, sujet: f.sujet,
  format: f.format === 'post' ? 'post' : 'fiche',
  densite: f.densite === 'exhaustif' || f.densite === 'synthese' ? f.densite : 'standard',
  ...(f.sourceCours.length ? { source_cours: f.sourceCours } : {}),
  contenu_obligatoire: lines(f.contenu), pieges: lines(f.pieges),
  exemples: lines(f.exemples), nb_qcm: f.nbQcm, exclure: lines(f.exclure), ...(f.consignes ? { consignes: f.consignes } : {}),
  schemas: f.schemas === 'oui' || f.schemas === 'non' ? f.schemas : 'auto',
});
const fromBrief = (b: Brief): Form => ({
  matiere: b.matiere, niveau: b.niveau, chapitre: b.chapitre, sujet: b.sujet, format: b.format ?? 'fiche',
  densite: b.densite ?? 'standard', sourceCours: b.source_cours ?? [],
  contenu: (b.contenu_obligatoire ?? []).join('\n'), pieges: (b.pieges ?? []).join('\n'), exemples: (b.exemples ?? []).join('\n'),
  nbQcm: b.nb_qcm ?? 2, exclure: (b.exclure ?? []).join('\n'), consignes: b.consignes ?? '', schemas: b.schemas ?? 'auto',
});

export function downloadText(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export default function Generate({ repo, db, initialBrief, onOpenDraft, refs, onRefsChange, onGoLibrary, refreshSignal }: Props) {
  const corpus = useCorpus(db, repo);
  const [f, setF] = useState<Form>(makeInitialForm);
  const [msg, setMsg] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [used, setUsed] = useState('');
  const [pasteJson, setPasteJson] = useState('');
  const [subjectCourses, setSubjectCourses] = useState<LibraryItem[]>([]);
  const [courseSizes, setCourseSizes] = useState<Record<string, number>>({});
  const refsEl = useRef<HTMLDivElement>(null);
  const draftsEl = useRef<HTMLHeadingElement>(null);
  const prevCount = useRef(countBlocks(refs));

  const programCtrl = useProgramAndRefs({
    db,
    matiere: f.matiere,
    niveau: f.niveau,
    query: `${f.chapitre} ${f.sujet} ${f.contenu}`,
    onNotice: setMsg,
  });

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
    }
    const s = getSettings();
    const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
    setUsed(`${u.day}/${u.limit}`);
  }, [db]);
  useEffect(() => { void refresh(); }, [refresh, job?.state, rMine?.state, refreshSignal]);
  useEffect(() => { if (initialBrief) setF(fromBrief(initialBrief)); }, [initialBrief]);
  useEffect(() => {
    let alive = true;
    if (!corpus || !db) { setSubjectCourses([]); setCourseSizes({}); return; }
    void Promise.all([loadIndex(corpus, db), readLocalCorpus(db).catch(() => ({} as Record<string, { content: string }>))])
      .then(([items, local]) => {
        if (!alive) return;
        const matched = items.filter((x) => x.kind === 'cours' && x.matiere === f.matiere);
        const sizes: Record<string, number> = {};
        for (const c of matched) {
          const entry = local[c.path];
          if (entry?.content) sizes[c.path] = entry.content.length;
        }
        setSubjectCourses(matched);
        setCourseSizes(sizes);
      })
      .catch(() => {
        if (alive) { setSubjectCourses([]); setCourseSizes({}); }
      });
    return () => { alive = false; };
  }, [corpus, db, f.matiere, refreshSignal]);
  useEffect(() => {
    const n = countBlocks(refs);
    if (n > prevCount.current) refsEl.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    prevCount.current = n;
  }, [refs]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggleSourceCourse = (path: string) => {
    setF((x) => ({
      ...x,
      sourceCours: x.sourceCours.includes(path)
        ? x.sourceCours.filter((p) => p !== path)
        : [...x.sourceCours, path],
    }));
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
      programEntries: programCtrl.selectedProgramEntries,
      referenceSelections: programCtrl.activeReferenceSelections,
      compareMode: programCtrl.compareMode && (programCtrl.selectedProgramEntries.length > 0 || programCtrl.activeReferenceSelections.length > 0),
    });
  };

  const pret = f.sujet.trim() && f.chapitre.trim();
  const nRefs = countBlocks(refs);
  const notice = msg || finished?.message || '';
  const noticeKind = msg ? (/aux références|Brouillon ajouté|ajouté|ciblées/i.test(msg) ? 'ok' as const : 'info' as const) : finished?.outcome === 'ok' ? 'ok' as const : 'error' as const;

  const selectedCoursesChars = (f.sourceCours.length ? f.sourceCours : subjectCourses.map((c) => c.path))
    .reduce((acc, p) => acc + (courseSizes[p] ?? 0), 0);

  return (
    <div>
      {drafts.length > 0 && (
        <Notice
          kind="info"
          action={(
            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button type="button" className="btn" onClick={() => onOpenDraft(drafts[0])}>
                Relire le dernier
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => draftsEl.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
              >
                Voir ({drafts.length})
              </button>
            </div>
          )}
        >
          <strong>{drafts.length} brouillon{drafts.length > 1 ? 's' : ''} prêt{drafts.length > 1 ? 's' : ''} à relire</strong>
          {' '}({drafts[0].fiche?.meta.titre ?? drafts[0].id})
        </Notice>
      )}
      <div className="card">
        <label className="drop">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
          <div><b>Reprendre un brief ou une fiche</b><span>Un brief .json remplit le formulaire ; une fiche ou des blocs deviennent des références</span></div>
          <input type="file" accept="application/json,.json" onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
        </label>

        <Section title="Le sujet" hint="Ces deux champs sont obligatoires.">
          <div className="grid3">
            <SelectField label="Matière" value={f.matiere} onChange={(e) => { setF((x) => ({ ...x, matiere: e.target.value, sourceCours: [] })); saveLastClassification({ matiere: e.target.value }); programCtrl.setManualProgIds(null); }}>{withCurrentOption(MATIERE_OPTIONS, f.matiere).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>
            <SelectField label="Niveau" value={f.niveau} onChange={(e) => { set('niveau', e.target.value); saveLastClassification({ niveau: e.target.value }); programCtrl.setManualProgIds(null); }}>{withCurrentOption(NIVEAU_OPTIONS, f.niveau).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>
            <SelectField label="Format" value={f.format} onChange={(e) => set('format', e.target.value)}><option value="fiche">Fiche A4</option><option value="post">Post 4:5</option></SelectField>
          </div>
          {f.format !== 'post' && (
            <SelectField label="Densité de la fiche" value={f.densite} onChange={(e) => set('densite', e.target.value as FicheDensite)}>
              <option value="standard">Standard (équilibrée)</option>
              <option value="exhaustif">Fiche exhaustive (tout le cours, sans limite de pages A4)</option>
              <option value="synthese">Synthèse rapide (1–2 pages)</option>
            </SelectField>
          )}
          <div className="grid2">
            <TextField label="Chapitre" required value={f.chapitre} onChange={(e) => set('chapitre', e.target.value)} />
            <TextField label="Sujet de la fiche" required value={f.sujet} onChange={(e) => set('sujet', e.target.value)} />
          </div>
          {subjectCourses.length > 0 && (
            <details className="adv" open={f.sourceCours.length > 0 || f.densite === 'exhaustif'}>
              <summary>
                Cours scannés à inclure ({f.sourceCours.length ? `${f.sourceCours.length} ciblé${f.sourceCours.length > 1 ? 's' : ''}` : `${subjectCourses.length} disponibles`})
              </summary>
              <p className="muted" style={{ margin: '0 0 8px' }}>
                {f.densite === 'exhaustif' && selectedCoursesChars > 0
                  ? `Mode exhaustif sans plafond : ~${Math.max(1, Math.round(selectedCoursesChars / 1000))}k caractères seront couverts intégralement (${f.sourceCours.length ? `${f.sourceCours.length} cours ciblé(s)` : 'cours de la matière'}), en plusieurs passes automatiques si le cours est long.`
                  : 'Par défaut les sections proches du sujet sont extraites automatiquement. Coche un cours complet pour couvrir son intégralité sans limitation.'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {subjectCourses.map((c) => {
                  const checked = f.sourceCours.includes(c.path);
                  const chars = courseSizes[c.path];
                  return (
                    <label key={c.path} className="btn ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '4px 12px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleSourceCourse(c.path)} />
                      <span>{itemDisplayTitle(c)}{chars ? ` (${Math.max(1, Math.round(chars / 1000))}k)` : ''}</span>
                    </label>
                  );
                })}
              </div>
            </details>
          )}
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
          <ProgramAndRefsPanel ctrl={programCtrl} niveau={f.niveau} />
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
          <ul>{problems.map((p, i) => <li key={i}>{formatProblemLabel(p)}</li>)}</ul>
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

      <h2 ref={draftsEl} className="h2">Brouillons <small>{drafts.length > 0 ? `${drafts.length} à relire` : ''}</small></h2>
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
