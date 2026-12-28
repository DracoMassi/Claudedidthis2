import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_CLASSIFICATION,
  loadLastClassification,
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { RequestBudget } from '../lib/gemini/budget';
import { isProgramNiveau } from '../lib/generate/programmes';
import { blockLabel, countBlocks, mergeRef, refFromJson, removeBlock, removeRef, type RefMode, type RefSet } from '../lib/generate/refs';
import { AuthError } from '../lib/errors';
import { dismissJob, isRunning } from '../lib/jobs/store';
import { loadIndex, itemDisplayTitle, type LibraryItem } from '../lib/library/index';
import { formatProblemLabel } from '../lib/relire/labels';
import { slugify } from '../lib/slug';
import { draftFromJson } from '../lib/relire/importer';
import { readLocalCorpus } from '../lib/storage/corpus';
import { exportDraft, type Db, type Draft } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import { shareOrDownloadTextFile } from '../lib/storage/share';
import type { Brief, FicheDensite } from '../lib/types';
import { AttemptLog } from './status';
import CdpRssInlinePicker from './CdpRssInlinePicker';
import { TextArea, TextField } from './Field';
import { FxButton } from './fx';
import { useCorpus } from './hooks';
import {
  Books,
  CaretRight,
  FileText,
  Graph,
  SlidersHorizontal,
  Stack,
  UploadSimple,
} from './icons';
import LiveProgress from './LiveProgress';
import { fetchRssPdfAsFile, loadCachedRssXml, matchRssItems, parseRssXml, type RssItem } from '../lib/cours/kholle';
import { getMatiereMeta } from './icons';
import { messageFor } from './messages';
import ModelSwitch from './ModelSwitch';
import ProgramAndRefsPanel, { useProgramAndRefs } from './ProgramAndRefsPanel';
import { runGenerate } from './runGenerate';
import SegmentedField from './SegmentedField';
import { useJob } from './useJobs';
import { capitalizeFirst, Notice, Quota, Section } from './kit';

type Props = {
  db: Db | null; initialBrief?: Brief | null; onOpenDraft: (d: Draft) => void;
  /** Blocs de la bibliothèque mis de côté pour cette génération (gérés par l'App : la Bibliothèque peut en ajouter). */
  refs: RefSet; onRefsChange: (r: RefSet) => void; onGoLibrary: () => void;
  onDraftsChange?: () => void;
  refreshSignal?: number;
};

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const EMPTY = { matiere: DEFAULT_CLASSIFICATION.matiere as string, niveau: DEFAULT_CLASSIFICATION.niveau as string, chapitre: '', sujet: '', format: 'fiche', densite: 'standard' as FicheDensite, sourceCours: [] as string[], contenu: '', exemples: '', exclure: '', consignes: '', schemas: 'auto' };
type Form = typeof EMPTY;

const makeInitialForm = (): Form => ({ ...EMPTY, ...loadLastClassification() });

const toBrief = (f: Form): Brief => ({
  id: slugify(f.sujet) || 'brouillon', matiere: f.matiere, niveau: f.niveau, chapitre: f.chapitre.trim() || f.sujet.trim(), sujet: f.sujet,
  format: f.format === 'post' ? 'post' : 'fiche',
  densite: f.densite === 'exhaustif' || f.densite === 'synthese' ? f.densite : 'standard',
  ...(f.sourceCours.length ? { source_cours: f.sourceCours } : {}),
  contenu_obligatoire: lines(f.contenu),
  exemples: lines(f.exemples), exclure: lines(f.exclure), ...(f.consignes ? { consignes: f.consignes } : {}),
  schemas: f.schemas === 'oui' || f.schemas === 'non' ? f.schemas : 'auto',
});
const fromBrief = (b: Brief): Form => ({
  matiere: b.matiere, niveau: b.niveau, chapitre: b.chapitre, sujet: b.sujet, format: b.format ?? 'fiche',
  densite: b.densite ?? 'standard', sourceCours: b.source_cours ?? [],
  contenu: (b.contenu_obligatoire ?? []).join('\n'), exemples: (b.exemples ?? []).join('\n'),
  exclure: (b.exclure ?? []).join('\n'), consignes: b.consignes ?? '', schemas: b.schemas ?? 'auto',
});

function HudDrawer({
  title,
  meta,
  hasData,
  open,
  onToggle,
  children,
}: {
  title: string;
  meta?: string;
  hasData?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(open);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const t = window.setTimeout(() => {
        const el = rootRef.current;
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 190);
      wasOpenRef.current = open;
      return () => window.clearTimeout(t);
    }
    wasOpenRef.current = open;
    return undefined;
  }, [open]);

  return (
    <div ref={rootRef} className="hud-drawer">
      <button
        type="button"
        className="hud-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        data-has-data={hasData ? '1' : '0'}
        onClick={onToggle}
      >
        <span className="hud-toggle-left">
          <span className="hud-toggle-title">{title}</span>
          {meta && <span className="hud-toggle-meta">{meta}</span>}
        </span>
        <CaretRight weight="fill" size={14} aria-hidden="true" className="hud-chevron icon-neon-hover" />
      </button>
      <div id={panelId} className="hud-collapse" data-open={open ? '1' : '0'} aria-hidden={!open}>
        <div className="hud-collapse-inner">
          {children}
        </div>
      </div>
    </div>
  );
}

export default function Generate({ db, initialBrief, onOpenDraft, refs, onRefsChange, onGoLibrary, onDraftsChange, refreshSignal }: Props) {
  const corpus = useCorpus(db);
  const [f, setF] = useState<Form>(makeInitialForm);
  const [msg, setMsg] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [confirmClearDrafts, setConfirmClearDrafts] = useState(false);
  const [used, setUsed] = useState('');
  const [pasteJson, setPasteJson] = useState('');
  const [subjectCourses, setSubjectCourses] = useState<LibraryItem[]>([]);
  const [courseSizes, setCourseSizes] = useState<Record<string, number>>({});
  const [rssQuery, setRssQuery] = useState('');
  const [openPanels, setOpenPanels] = useState({
    cours: false,
    contenu: false,
    programme: false,
    refs: countBlocks(refs) > 0,
    options: false,
  });
  const refsEl = useRef<HTMLDivElement>(null);
  const draftsEl = useRef<HTMLHeadingElement>(null);
  const prevCount = useRef(countBlocks(refs));

  const togglePanel = (key: keyof typeof openPanels) => {
    setOpenPanels((prev) => {
      const willOpen = !prev[key];
      return {
        cours: false,
        contenu: false,
        programme: false,
        refs: false,
        options: false,
        [key]: willOpen,
      };
    });
  };

  const programCtrl = useProgramAndRefs({
    db,
    matiere: f.matiere,
    niveau: f.niveau,
    query: `${f.chapitre} ${f.sujet} ${f.contenu}`,
    onNotice: setMsg,
  });

  // La génération vit hors de ce composant : changer d'onglet ne l'interrompt pas, et son état est relu ici au retour.
  const job = useJob('generate');
  const busy = job?.state === 'running';
  const termine = (j?: typeof job) => (j && (j.state === 'done' || j.state === 'error') && !j.dismissed ? j : null);
  const finished = termine(job);
  const problems = finished?.problems ?? [];

  const refresh = useCallback(async () => {
    if (db) {
      setDrafts(await db.listDrafts());
    }
    const s = getSettings();
    const u = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget').used();
    setUsed(`${u.day}/${u.limit}`);
  }, [db]);
  useEffect(() => { void refresh(); }, [refresh, job?.state, refreshSignal]);
  useEffect(() => {
    if (!initialBrief) return;
    const next = fromBrief(initialBrief);
    setF(next);
    setOpenPanels((prev) => ({
      ...prev,
      cours: prev.cours || next.sourceCours.length > 0 || next.densite === 'exhaustif',
      contenu: prev.contenu || !!(next.contenu.trim() || next.exemples.trim()),
      options: prev.options || !!(next.exclure.trim() || next.consignes.trim() || next.schemas !== 'auto'),
    }));
  }, [initialBrief]);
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
    if (n > prevCount.current) {
      setOpenPanels({ cours: false, contenu: false, programme: false, refs: true, options: false });
      refsEl.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
    prevCount.current = n;
  }, [refs]);
  useEffect(() => {
    if (f.densite === 'exhaustif' && subjectCourses.length > 0) {
      setOpenPanels({ cours: true, contenu: false, programme: false, refs: false, options: false });
    }
  }, [f.densite, subjectCourses.length]);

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
        setOpenPanels((prev) => ({ ...prev, refs: true }));
        setMsg(`${ref.blocks.length} bloc${ref.blocks.length > 1 ? 's' : ''} ajouté${ref.blocks.length > 1 ? 's' : ''} aux références`);
      } catch (e) { setMsg((e as Error).message); }
      return;
    }
    const next = fromBrief(data as Brief);
    setF(next);
    setOpenPanels((prev) => ({
      ...prev,
      contenu: !!(next.contenu.trim() || next.exemples.trim()),
      options: !!(next.exclure.trim() || next.consignes.trim() || next.schemas !== 'auto'),
    }));
    setMsg('');
  };

  const addPasted = () => {
    try {
      const ref = refFromJson(pasteJson);
      onRefsChange(mergeRef(refs, ref));
      setPasteJson('');
      setOpenPanels((prev) => ({ ...prev, refs: true }));
      setMsg(`${ref.blocks.length} bloc${ref.blocks.length > 1 ? 's' : ''} ajouté${ref.blocks.length > 1 ? 's' : ''} aux références`);
    } catch (e) { setMsg((e as Error).message); }
  };

  /** Enregistre un brouillon sur l'appareil, valide ou non : rien n'est publié tant qu'on ne valide pas. */
  const addDraft = async (text: string) => {
    if (!db) { setMsg('La base locale n’est pas prête'); return; }
    const d = draftFromJson(text);
    await db.putDraft(d);
    await refresh();
    onDraftsChange?.();
    setMsg(d.fiche ? `Brouillon ajouté : ${d.fiche.meta.titre}. Relis-le, corrige-le, puis valide-le` : 'Contenu enregistré comme brouillon incomplet : corrige-le dans Relire');
  };

  const useRssDocInGenerate = async (item: RssItem, cleanPrefix?: string) => {
    const nextTitle = cleanPrefix || capitalizeFirst(item.title);
    const descLine = item.description?.trim() ? `\n${item.description.trim()}` : '';
    const refNote = `Document Cahier de Prépa : ${item.title}${item.link ? ` (${item.link})` : ''}${descLine}`;
    setF((x) => ({
      ...x,
      sujet: nextTitle,
      chapitre: x.chapitre.trim() ? x.chapitre : nextTitle,
      consignes: x.consignes.trim() ? `${x.consignes}\n${refNote}` : refNote,
    }));
    if (item.link) {
      const pdf = await fetchRssPdfAsFile(item.link, item.title);
      if (pdf) {
        const file = new File([pdf.data.slice()], pdf.name, { type: pdf.mime || 'application/pdf' });
        await programCtrl.importRefDocuments([file]);
        setMsg(`Document RSS « ${item.title} » joint directement comme source pour Gemini.`);
        return;
      }
    }
    setMsg(`Document RSS « ${item.title} » ajouté aux consignes (PDF direct bloqué par CORS : pense à le déposer dans Manuels si besoin).`);
  };

  const useManyRssDocsInGenerate = async (items: RssItem[], cleanPrefix?: string) => {
    if (!items.length) return;
    const nextTitle = cleanPrefix || capitalizeFirst(items[0].title);
    const notes = items
      .map((it) => `Document Cahier de Prépa : ${it.title}${it.link ? ` (${it.link})` : ''}${it.description?.trim() ? `\n${it.description.trim()}` : ''}`)
      .join('\n');
    setF((x) => ({
      ...x,
      sujet: nextTitle,
      chapitre: x.chapitre.trim() ? x.chapitre : nextTitle,
      consignes: x.consignes.trim() ? `${x.consignes}\n${notes}` : notes,
    }));
    const fetched = await Promise.all(
      items.map(async (it) => (it.link ? fetchRssPdfAsFile(it.link, it.title) : null)),
    );
    const files = fetched
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => new File([p.data.slice()], p.name, { type: p.mime || 'application/pdf' }));
    if (files.length > 0) {
      await programCtrl.importRefDocuments(files);
    }
    const blocked = items.length - files.length;
    setMsg(
      blocked === 0
        ? `${files.length} document${files.length > 1 ? 's' : ''} #cdp joint${files.length > 1 ? 's' : ''} directement comme source pour Gemini.`
        : `${files.length} PDF joint${files.length > 1 ? 's' : ''} (${blocked} bloqué${blocked > 1 ? 's' : ''} par CORS : consignes et liens ajoutés).`,
    );
  };

  const run = async () => {
    const s = getSettings();
    if (!s.geminiKey) { setMsg(messageFor(new AuthError())); return; }
    if (!db || !corpus) { setMsg('La base locale est en cours de chargement, réessaie dans un instant.'); return; }
    const cleanSujet = capitalizeFirst(f.sujet);
    if (!cleanSujet) { setMsg('Renseigne le sujet de la fiche'); return; }
    const cleanChap = f.chapitre.trim() ? capitalizeFirst(f.chapitre) : cleanSujet;
    const normalizedForm = { ...f, chapitre: cleanChap, sujet: cleanSujet };
    if (cleanSujet !== f.sujet) setF((x) => ({ ...x, sujet: cleanSujet }));
    if (isRunning('generate')) { setMsg('Une génération est déjà en cours'); return; }
    setMsg('');
    void runGenerate({
      repo: corpus,
      db,
      brief: toBrief(normalizedForm),
      refs,
      programEntries: programCtrl.selectedProgramEntries,
      referenceSelections: programCtrl.activeReferenceSelections,
      compareMode: programCtrl.compareMode && (programCtrl.selectedProgramEntries.length > 0 || programCtrl.activeReferenceSelections.length > 0),
    });
  };

  const pret = Boolean(f.sujet.trim());
  const nRefs = countBlocks(refs);
  const nContenu = lines(f.contenu).length;
  const nExemples = lines(f.exemples).length;
  const nProg = programCtrl.selectedProgramEntries.length;
  const nDocs = programCtrl.activeReferenceSelections.length;
  const nOptionsChanged = (lines(f.exclure).length > 0 ? 1 : 0) + (f.consignes.trim() ? 1 : 0) + (f.schemas !== 'auto' ? 1 : 0);

  const contenuMeta = [
    nContenu > 0 ? `${nContenu} point${nContenu > 1 ? 's' : ''}` : '',
    nExemples > 0 ? `${nExemples} exemple${nExemples > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ') || 'Optionnel';

  const progMeta = [
    nProg > 0 ? `${nProg} chap. BO` : '',
    nDocs > 0 ? `${nDocs} manuel${nDocs > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ') || (isProgramNiveau(f.niveau) ? 'BO disponible' : 'Manuels PDF');

  const refsMeta = nRefs > 0 ? `${nRefs} bloc${nRefs > 1 ? 's' : ''}` : 'Aucun bloc';
  const optionsMeta = nOptionsChanged > 0 ? `${nOptionsChanged} réglage${nOptionsChanged > 1 ? 's' : ''} actif${nOptionsChanged > 1 ? 's' : ''}` : 'Par défaut';

  const notice = msg || finished?.message || '';
  const noticeKind = msg ? (/aux références|Brouillon ajouté|ajouté|ciblées/i.test(msg) ? 'ok' as const : 'info' as const) : finished?.outcome === 'ok' ? 'ok' as const : 'error' as const;

  const rssMatches = (() => {
    const q = rssQuery.trim();
    if (q.length < 2) return [];
    const xml = loadCachedRssXml();
    if (!xml) return [];
    return matchRssItems(q, parseRssXml(xml), 4);
  })();

  return (
    <div
      className="gen-shell"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && pret && !busy) {
          e.preventDefault();
          void run();
        }
      }}
    >
      <div className="card gen-core">
        <Section>
          <div className="gen-prompt-single">
            <TextField
              label="Sujet de la fiche"
              required
              hint="Astuce : tape #cdp suivi d’un mot-clé pour chercher et utiliser un document de ton flux RSS."
              value={f.sujet}
              autoTypeSamples={[
                'Continuité et dérivabilité',
                'Théorème des valeurs intermédiaires',
                'Oscillateur harmonique amorti',
                'Algèbre linéaire',
                'Premier principe de la thermodynamique',
              ]}
              onChange={(e) => set('sujet', e.target.value)}
              onBlur={() => { if (f.sujet.trim() && !/#cdp/i.test(f.sujet)) set('sujet', capitalizeFirst(f.sujet)); }}
            />
            <CdpRssInlinePicker
              value={f.sujet}
              busy={busy}
              onSelect={(item, clean) => { void useRssDocInGenerate(item, clean); }}
              onSelectMany={(items, clean) => { void useManyRssDocsInGenerate(items, clean); }}
              onDismiss={(clean) => set('sujet', clean)}
            />
          </div>
          <SegmentedField
            label="Matière"
            value={f.matiere}
            primaryCount={6}
            options={withCurrentOption(MATIERE_OPTIONS, f.matiere).map((o) => {
              const meta = getMatiereMeta(o.value);
              const Icon = meta.icon;
              return {
                value: o.value,
                label: o.label,
                shortLabel: meta.shortLabel,
                icon: <Icon weight="regular" size={13} aria-hidden="true" />,
              };
            })}
            onChange={(val) => {
              setF((x) => ({ ...x, matiere: val, sourceCours: [] }));
              saveLastClassification({ matiere: val });
              programCtrl.setManualProgIds(null);
            }}
          />
          <SegmentedField
            label="Niveau"
            value={f.niveau}
            primaryCount={6}
            options={withCurrentOption(NIVEAU_OPTIONS, f.niveau)}
            onChange={(val) => {
              set('niveau', val);
              saveLastClassification({ niveau: val });
              programCtrl.setManualProgIds(null);
            }}
          />
          <div className="seg-row-grid">
            <SegmentedField
              label="Format"
              value={f.format}
              options={[
                { value: 'fiche', label: 'Fiche A4', icon: <FileText weight="regular" size={14} aria-hidden="true" /> },
                { value: 'post', label: 'Post 4:5', icon: <Stack weight="regular" size={14} aria-hidden="true" /> },
              ]}
              onChange={(val) => set('format', val)}
            />
            <div
              className="motion-slot"
              data-ui="motion-slot"
              data-open={f.format !== 'post' ? '1' : '0'}
              aria-hidden={f.format === 'post'}
            >
              <div className="motion-slot-inner">
                <SegmentedField
                  label="Densité de la fiche"
                  value={f.densite}
                  options={[
                    { value: 'synthese', label: 'Synthèse rapide (1–2 pages)', shortLabel: 'Synthèse' },
                    { value: 'standard', label: 'Standard (équilibrée)', shortLabel: 'Standard' },
                    { value: 'exhaustif', label: 'Fiche exhaustive (tout le cours)', shortLabel: 'Exhaustive' },
                  ]}
                  onChange={(val) => set('densite', val as FicheDensite)}
                />
              </div>
            </div>
          </div>
        </Section>

        <div className="hud-stack">
          <HudDrawer
            title="Cours & RSS"
            meta={f.sourceCours.length ? `${f.sourceCours.length} ciblé${f.sourceCours.length > 1 ? 's' : ''}` : subjectCourses.length ? `${subjectCourses.length} dispo` : 'Recherche RSS'}
            hasData={f.sourceCours.length > 0}
            open={openPanels.cours}
            onToggle={() => togglePanel('cours')}
          >
            {subjectCourses.length > 0 && (
              <div className="hud-course-chips">
                {subjectCourses.map((c) => {
                  const checked = f.sourceCours.includes(c.path);
                  const chars = courseSizes[c.path];
                  return (
                    <button
                      key={c.path}
                      type="button"
                      className="hud-course-chip"
                      aria-pressed={checked}
                      onClick={() => toggleSourceCourse(c.path)}
                    >
                      {itemDisplayTitle(c)}{chars ? ` · ${Math.max(1, Math.round(chars / 1000))}k` : ''}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="rss-finder">
              <div className="rss-finder-bar">
                <input
                  type="text"
                  className="rss-finder-input"
                  value={rssQuery}
                  onChange={(e) => setRssQuery(e.target.value)}
                  placeholder="Coller un nom de doc RSS (ex. TD 04)…"
                  aria-label="Rechercher un document dans le flux RSS"
                />
                <button
                  type="button"
                  className="btn ghost"
                  onClick={async () => {
                    try {
                      const clip = await navigator.clipboard.readText();
                      if (clip.trim()) setRssQuery(clip.trim());
                    } catch {
                      // presse-papiers indisponible
                    }
                  }}
                >
                  Coller
                </button>
              </div>
              {rssMatches.length > 0 && (
                <div className="rss-match-list">
                  {rssMatches.map((m) => (
                    <div key={m.item.link || m.item.title} className="rss-match-row">
                      <span className="rss-match-title">{m.item.title}</span>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => { void useRssDocInGenerate(m.item); }}
                      >
                        Utiliser
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </HudDrawer>

          <HudDrawer
            title="Contenu & exemples"
            meta={contenuMeta}
            hasData={nContenu > 0 || nExemples > 0}
            open={openPanels.contenu}
            onToggle={() => togglePanel('contenu')}
          >
            <TextArea
              label="Points obligatoires"
              rows={4}
              value={f.contenu}
              autoTypeSamples={[
                'Hypothèses exactes et démonstration complète',
                'Cas limites et interprétation géométrique',
              ]}
              onChange={(e) => set('contenu', e.target.value)}
            />
            <TextArea
              label="Exemples à inclure"
              rows={3}
              value={f.exemples}
              autoTypeSamples={[
                'Fonction x ↦ x² sin(1/x)',
                'Circuit RLC en régime transitoire',
              ]}
              onChange={(e) => set('exemples', e.target.value)}
            />
          </HudDrawer>

          <HudDrawer
            title="Programme & manuels"
            meta={progMeta}
            hasData={nProg > 0 || nDocs > 0}
            open={openPanels.programme}
            onToggle={() => togglePanel('programme')}
          >
            <ProgramAndRefsPanel ctrl={programCtrl} niveau={f.niveau} />
          </HudDrawer>

          <div ref={refsEl}>
            <HudDrawer
              title="Références"
              meta={refsMeta}
              hasData={nRefs > 0}
              open={openPanels.refs}
              onToggle={() => togglePanel('refs')}
            >
              {refs.items.length > 0 && (
                <ul className="rows" style={{ marginBottom: 12 }}>
                  {refs.items.map((r) => (
                    <li key={r.id} className="rowcard">
                      <div className="what"><b>{r.titre}</b><small>{r.blocks.length} bloc{r.blocks.length > 1 ? 's' : ''}{r.matiere ? ` · ${r.matiere}` : ''}</small></div>
                      <div className="acts"><button type="button" onClick={() => onRefsChange(removeRef(refs, r.id))}>Retirer</button></div>
                      <details className="adv" name="gen-ref-blocks" style={{ flexBasis: '100%', marginTop: 0, paddingTop: 8 }}>
                        <summary>Voir les blocs</summary>
                        <ul className="lots">
                          {r.blocks.map((b) => (
                            <li key={`${b.page}.${b.index}`}>
                              <span>{blockLabel(b.block)}</span>
                              <span className="note">page {b.page + 1}</span>
                              <button type="button" className="btn ghost" style={{ minHeight: 32, padding: '0 14px', fontSize: 14 }} aria-label={`Retirer ${blockLabel(b.block)}`} onClick={() => onRefsChange(removeBlock(refs, r.id, b.page, b.index))}>Retirer</button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              {nRefs > 0 && (
                <SegmentedField
                  label="Comment les utiliser ?"
                  value={refs.mode}
                  options={[
                    { value: 'inspire', label: 'S’en inspirer (structure et style)', shortLabel: 'S’en inspirer' },
                    { value: 'reprendre', label: 'Les reprendre dans la fiche', shortLabel: 'Les reprendre' },
                  ]}
                  onChange={(val) => onRefsChange({ ...refs, mode: val as RefMode })}
                />
              )}
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <FxButton fx="spotlight" type="button" className="btn ghost" onClick={onGoLibrary}>
                  <Books weight="fill" size={16} aria-hidden="true" className="icon-neon-hover" />
                  <span>Choisir dans la bibliothèque</span>
                </FxButton>
                <label className="hud-file-btn">
                  <UploadSimple weight="fill" size={15} aria-hidden="true" />
                  <span>Importer un .json</span>
                  <input type="file" accept="application/json,.json" hidden onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {nRefs > 0 && <button type="button" onClick={() => onRefsChange({ ...refs, items: [] })}>Tout retirer</button>}
              </div>
              <details className="adv">
                <summary>Coller du JSON (fiche, bloc ou liste de blocs)</summary>
                <TextArea label="JSON" rows={4} value={pasteJson} onChange={(e) => setPasteJson(e.target.value)} />
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn" disabled={!pasteJson.trim()} onClick={addPasted}>Ajouter aux références</button>
                  <button type="button" disabled={!pasteJson.trim()} onClick={() => { void addDraft(pasteJson); setPasteJson(''); }}>Ouvrir comme brouillon</button>
                </div>
              </details>
            </HudDrawer>
          </div>

          <HudDrawer
            title="Options"
            meta={optionsMeta}
            hasData={nOptionsChanged > 0}
            open={openPanels.options}
            onToggle={() => togglePanel('options')}
          >
            <TextArea
              label="À exclure"
              rows={2}
              value={f.exclure}
              autoTypeSamples={['Hors-programme MP', 'Démonstrations trop longues']}
              onChange={(e) => set('exclure', e.target.value)}
            />
            <SegmentedField
              label="Schémas et graphes"
              value={f.schemas}
              options={[
                { value: 'auto', label: 'Automatique (quand c’est utile)', shortLabel: 'Auto', icon: <SlidersHorizontal weight="regular" size={14} aria-hidden="true" /> },
                { value: 'oui', label: 'Au moins un graphe si le sujet s’y prête', shortLabel: 'Inclure', icon: <Graph weight="regular" size={14} aria-hidden="true" /> },
                { value: 'non', label: 'Aucun', shortLabel: 'Aucun' },
              ]}
              onChange={(val) => set('schemas', val)}
            />
            <TextArea
              label="Consignes de style"
              rows={2}
              value={f.consignes}
              autoTypeSamples={['Ton concis et rigoureux', 'Formules clés mises en avant']}
              onChange={(e) => set('consignes', e.target.value)}
            />
          </HudDrawer>
        </div>
      </div>

      {notice && !busy && (
        <Notice kind={noticeKind} action={!msg && finished ? <button type="button" onClick={() => dismissJob(finished.kind)}>Fermer</button> : undefined}>{notice}</Notice>
      )}
      {problems.length > 0 && !busy && (
        <details className="adv" style={{ marginTop: -8, marginBottom: 20 }}>
          <summary>{problems.length} point{problems.length > 1 ? 's' : ''} à corriger dans la fiche</summary>
          <ul>{problems.map((p, i) => <li key={i}>{formatProblemLabel(p)}</li>)}</ul>
        </details>
      )}

      <div className="modelrow">
        <ModelSwitch compact />
      </div>

      <div className="actionbar" data-ui="action-bar" data-armed={pret && !busy ? '1' : '0'} data-busy={busy ? '1' : '0'}>
        <div className="grow">
          {busy && job ? <LiveProgress job={job} /> : pret ? <Quota used={used} /> : null}
        </div>
        <div className="btns">
          <span className="cta-reticle" data-armed={pret && !busy ? '1' : '0'} data-busy={busy ? '1' : '0'}>
            <FxButton fx="magnetic" type="button" className="btn btn-lg" disabled={busy || !pret} onClick={() => void run()}>
              <span>{busy ? 'Génération…' : 'Générer'}</span>
            </FxButton>
          </span>
        </div>
      </div>

      <AttemptLog refreshKey={`${notice}|${job?.state}|${job?.step}`} />

      {drafts.length > 0 && (
        <section className="hud-drafts-wrap">
          <h2 ref={draftsEl} className="h2">Brouillons <small>{drafts.length} à relire</small></h2>
          <div className="toolbar">
            <label className="hud-file-btn">
              <span>Importer une fiche sauvegardée</span>
              <input type="file" accept=".json,application/json" hidden onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) await addDraft(await file.text()); }} />
            </label>
            {drafts.length > 1 && !confirmClearDrafts && (
              <button type="button" className="btn ghost" onClick={() => setConfirmClearDrafts(true)}>
                Tout effacer
              </button>
            )}
          </div>
          {confirmClearDrafts && (
            <div className="reclass-panel" role="alertdialog" aria-label="Confirmer la suppression des brouillons" style={{ marginBottom: 12 }}>
              <p style={{ margin: '0 0 10px' }}>Supprimer définitivement les <b>{drafts.length}</b> brouillons ?</p>
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    if (db) {
                      for (const d of drafts) await db.deleteDraft(d.id);
                    }
                    setConfirmClearDrafts(false);
                    await refresh();
                    onDraftsChange?.();
                  }}
                >
                  Confirmer
                </button>
                <button type="button" className="btn ghost" onClick={() => setConfirmClearDrafts(false)}>Annuler</button>
              </div>
            </div>
          )}
          <ul className="rows">
            {drafts.map((d) => (
              <li key={d.id} className="rowcard">
                <div className="what">
                  <b>{d.fiche?.meta.titre ?? d.id}</b>
                  <small>{d.fiche ? <span className="chip" data-k="accent">À relire</span> : <span className="chip">Dernier essai incomplet</span>}</small>
                </div>
                <div className="acts">
                  <FxButton fx="shine" type="button" className="btn" onClick={() => onOpenDraft(d)}>Relire</FxButton>
                  <button type="button" onClick={() => { void shareOrDownloadTextFile({ filename: `${d.id}.json`, content: exportDraft(d), mime: 'application/json', title: d.id }); }}>Exporter</button>
                  <button type="button" onClick={async () => { await db?.deleteDraft(d.id); await refresh(); onDraftsChange?.(); }}>Supprimer</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
