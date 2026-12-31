import { useEffect, useRef, useState } from 'react';
import { ConflictError } from '../lib/errors';
import { extractJson } from '../lib/gemini/json';
import { buildPrompt } from '../lib/generate/context';
import { loadSources } from '../lib/generate/sources';
import { canValidate, parseChecklist } from '../lib/relire/checklist';
import {
  BLOCK_CATALOG,
  appendPage,
  createBlockTemplate,
  duplicateBlock,
  insertBlockAt,
  moveBlock,
  removeBlockAt,
  removePageAt,
  type EditableBlockType,
} from '../lib/relire/blockTemplates';
import { formatProblemLabel, labelForBlockType, labelForField, parseFicheProblemPath } from '../lib/relire/labels';
import { correctFiche, ficheSavePath, validerFiche } from '../lib/relire/valider';
import { renderFiche } from '../lib/render/renderFiche';
import { MAX_FICHE_TITRE_CHARS } from '../lib/render/titleFit';
import schema from '../lib/schema/schema.json';
import { lintLatex } from '../lib/schema/lint';
import { validateFiche } from '../lib/schema/validate';
import {
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import type { Db, Draft } from '../lib/storage/db';
import { getSettings } from '../lib/storage/settings';
import type { Block, Brief, Fiche, Problem } from '../lib/types';
import AsyncButton from './AsyncButton';
import { SelectField, TextArea, TextField } from './Field';
import { makeGenerateDeps, renderOffscreen } from './geminiDeps';
import { useCorpus } from './hooks';
import {
  BookOpenText,
  CheckCircle,
  FileText,
  Graph,
  MathOperations,
  Scroll,
  Sparkle,
  SquaresFour,
  Stack,
  TerminalWindow,
  Warning,
} from './icons';
import { messageFor } from './messages';
import PaletteQuick from './PaletteQuick';
import PdfExportModal from './PdfExportModal';
import FitPreview from './FitPreview';
import SlidingGroup from './SlidingGroup';
import { useFicheStyle } from './useFicheStyle';
import { Empty, Notice, capitalizeFirst } from './kit';
import { StatusBadge } from './status';

const DESKTOP_LAYOUT_OPTIONS = [
  { value: 'split', label: 'Édition + Aperçu' },
  { value: 'edit', label: 'Édition seule' },
  { value: 'preview', label: 'Lecture seule' },
] as const;

const MOBILE_TAB_OPTIONS = [
  { value: 'edit', label: 'Édition' },
  { value: 'preview', label: 'Aperçu' },
] as const;

const BLOCK_ICONS: Record<EditableBlockType, typeof BookOpenText> = {
  definition: BookOpenText,
  theoreme: Scroll,
  methode: Stack,
  formule: MathOperations,
  exemple: FileText,
  proprietes: SquaresFour,
  demonstration: Graph,
  question_cours: Sparkle,
  contre_exemple: Warning,
  formulaire: CheckCircle,
  algorithme: TerminalWindow,
  comparaison: SquaresFour,
  tableau: Stack,
};

function NotionBlockMenu({ onPick }: { onPick: (type: EditableBlockType) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`notion-block-menu-wrap${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="notion-block-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="notion-block-plus" aria-hidden="true">+</span>
        <span>Ajouter un bloc</span>
      </button>
      {open && (
        <div className="notion-block-popover" role="menu" aria-label="Choisir un type de bloc">
          <div className="notion-block-popover-head">Blocs disponibles</div>
          <div className="notion-block-grid">
            {BLOCK_CATALOG.map((item) => {
              const Icon = BLOCK_ICONS[item.type];
              return (
                <button
                  key={item.type}
                  type="button"
                  role="menuitem"
                  className="notion-block-item"
                  onClick={() => {
                    onPick(item.type);
                    setOpen(false);
                  }}
                >
                  <span className="notion-block-ico" aria-hidden="true">
                    <Icon size={15} weight="duotone" />
                  </span>
                  <span className="notion-block-label">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

type Props = {
  db: Db | null; draft: Draft | null; path: string | null; onGoto?: (e: 'Générer' | 'Bibliothèque') => void;
  /** Appelé quand le brouillon est enregistré sur l'appareil : l'App garde ainsi la dernière version en mémoire. */
  onDraftChange?: (d: Draft) => void;
  /** Appelé si la validation/reclassification déplace la fiche vers un nouveau chemin. */
  onPathChange?: (nextPath: string) => void;
  /** Envoie la fiche affichée vers Générer (références + brief) pour en produire une nouvelle version. */
  onGenerateFrom?: (f: Fiche) => void;
  /** Appelé après suppression du brouillon ou de la fiche ouverte. */
  onDeleted?: (deleted: { kind: 'draft' | 'fiche'; title: string; path?: string }) => void;
};
type Checks = { schema: Problem[]; lint: Problem[]; katex: string[]; overflow: number[] };

function RawFicheEditor({ fiche, onApply }: { fiche: Fiche; onApply: (text: string) => void }) {
  const serialized = JSON.stringify(fiche, null, 2);
  const [raw, setRaw] = useState(serialized);
  useEffect(() => {
    setRaw(serialized);
  }, [serialized]);
  return (
    <TextArea
      label="JSON brut"
      rows={12}
      value={raw}
      onChange={(e) => setRaw(e.target.value)}
      onBlur={() => onApply(raw)}
    />
  );
}

function JsonFieldEditor({ label, value, onChange }: { label: string; value: unknown; onChange: (v: unknown) => void }) {
  const [raw, setRaw] = useState(() => JSON.stringify(value, null, 2));
  const serialized = JSON.stringify(value, null, 2);
  useEffect(() => {
    setRaw(serialized);
  }, [serialized]);
  return (
    <TextArea
      label={`${label} (JSON)`}
      rows={5}
      value={raw}
      onChange={(e) => setRaw(e.target.value)}
      onBlur={() => {
        try {
          onChange(JSON.parse(raw));
        } catch {
          setRaw(serialized);
        }
      }}
    />
  );
}

function FieldEditor({ fieldKey, label, value, onChange }: { fieldKey?: string; label: string; value: unknown; onChange: (v: unknown) => void }) {
  if (fieldKey === 'svg' && typeof value === 'string') {
    return (
      <details className="adv" style={{ marginTop: 8, paddingTop: 8 }}>
        <summary>{label}</summary>
        <TextArea label={label} rows={6} value={value} onChange={(e) => onChange(e.target.value)} />
      </details>
    );
  }
  if (typeof value === 'string') return <TextArea label={label} rows={Math.min(8, 1 + Math.floor(value.length / 60))} value={value} onChange={(e) => onChange(e.target.value)} />;
  if (typeof value === 'number') return <TextField label={label} type="number" inputMode="numeric" value={value} onChange={(e) => onChange(Number(e.target.value))} />;
  if (Array.isArray(value) && value.every((x) => typeof x === 'string'))
    return <TextArea label={`${label} (une ligne par élément)`} rows={Math.min(8, value.length + 1)} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />;
  return <JsonFieldEditor label={label} value={value} onChange={onChange} />;
}

export default function Review({ db, draft, path, onGoto, onDraftChange, onPathChange, onGenerateFrom, onDeleted }: Props) {
  const corpus = useCorpus(db);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [baseSha, setBaseSha] = useState<string | undefined>();
  const [activePath, setActivePath] = useState<string | null>(path);
  const [items, setItems] = useState<string[]>(parseChecklist(''));
  const [checked, setChecked] = useState<boolean[]>([]);
  const [checks, setChecks] = useState<Checks>({ schema: [], lint: [], katex: [], overflow: [] });
  const [raw, setRaw] = useState('');
  const [rawMsg, setRawMsg] = useState('');
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [desktopLayout, setDesktopLayout] = useState<'split' | 'edit' | 'preview'>('split');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [conflict, setConflict] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  // Enregistrement du brouillon sur l'appareil, sans valider : les modifications survivent au changement d'onglet.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [saved, setSaved] = useState<'' | 'saving' | 'saved'>('');
  const lastSaved = useRef('');
  const lastValidatedPath = useRef<string | null>(null);

  useEffect(() => { setChecked(items.map(() => false)); }, [items, draft?.id, path]);
  useEffect(() => {
    if (!corpus) return;
    corpus.readFile('charte.md').then((r) => setItems(parseChecklist(r.content)), () => setItems(parseChecklist('')));
  }, [corpus]);

  useEffect(() => {
    if (!draft && path && path === lastValidatedPath.current) {
      setActivePath(path);
      return;
    }
    setMsg(''); setConflict(null); setBaseSha(undefined); setConfirmDelete(false);
    setActivePath(path);
    if (draft) {
      setFiche(draft.fiche); setRaw(draft.fiche ? '' : draft.raw ?? '');
      lastSaved.current = draft.fiche ? JSON.stringify(draft.fiche) : draft.raw ?? '';
      setLoaded(draft.id); setSaved('');
      return;
    }
    setLoaded(null);
    if (path && corpus) {
      corpus.readFile(path).then((r) => { setFiche(JSON.parse(r.content) as Fiche); setBaseSha(r.sha); }, (e) => setMsg(messageFor(e, { source: 'gemini' })));
    } else setFiche(null);
  }, [draft?.id, path, corpus]); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = async (): Promise<void> => {
    if (!draft || !db || loaded !== draft.id) return;
    const content = fiche ? JSON.stringify(fiche) : raw;
    const next: Draft = fiche ? { ...draft, fiche, raw: content, updatedAt: Date.now() } : { ...draft, raw, updatedAt: Date.now() };
    await db.putDraft(next);
    lastSaved.current = content;
    onDraftChange?.(next);
    setSaved('saved');
  };
  useEffect(() => {
    if (!draft || !db || loaded !== draft.id) return;
    if ((fiche ? JSON.stringify(fiche) : raw) === lastSaved.current) return;
    setSaved('saving');
    const t = window.setTimeout(() => { void persist(); }, 700);
    return () => window.clearTimeout(t);
  }, [fiche, raw]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!fiche) return;
    // Contrôles mesurés hors écran : l'aperçu peut être masqué (onglets en portrait) et un élément masqué n'a pas de hauteur.
    const mesure = renderOffscreen(fiche);
    setChecks({ schema: validateFiche(fiche), lint: lintLatex(fiche), katex: mesure.katexErrors, overflow: mesure.overflow });
  }, [fiche]);
  const style = useFicheStyle();
  useEffect(() => { if (fiche && preview.current) renderFiche(preview.current, fiche, style); }, [fiche, style]);

  const [dragFrom, setDragFrom] = useState<{ page: number; index: number } | null>(null);
  const [dragOver, setDragOver] = useState<{ page: number; index: number } | null>(null);

  const updateMeta = (patch: Partial<Pick<Fiche['meta'], 'titre' | 'matiere' | 'niveau' | 'chapitre' | 'format'>>) => {
    if (patch.matiere || patch.niveau) saveLastClassification({ matiere: patch.matiere, niveau: patch.niveau });
    setFiche((f) => {
      if (!f) return f;
      const nextMeta: Fiche['meta'] = {
        ...f.meta,
        ...patch,
        ...(f.meta.brief
          ? {
              brief: {
                ...f.meta.brief,
                ...(patch.matiere ? { matiere: patch.matiere } : {}),
                ...(patch.niveau ? { niveau: patch.niveau } : {}),
                ...(patch.chapitre !== undefined ? { chapitre: patch.chapitre } : {}),
                ...(patch.titre !== undefined ? { sujet: patch.titre } : {}),
                ...(patch.format ? { format: patch.format } : {}),
              },
            }
          : {}),
      };
      return { ...f, meta: nextMeta };
    });
  };

  const updateBlock = (i: number, j: number, key: string, value: unknown) =>
    setFiche((f) => f && { ...f, pages: f.pages.map((p, pi) => (pi !== i ? p : { ...p, blocks: p.blocks.map((b, bj) => (bj !== j ? b : { ...b, [key]: value })) })) });

  const mutatePages = (fn: (pages: Fiche['pages']) => Fiche['pages']) =>
    setFiche((f) => (f ? { ...f, pages: fn(f.pages) } : f));

  const bloquants = checks.schema.length + checks.lint.length + checks.katex.length;
  const peutValider = !!corpus && !!fiche && canValidate(checked) && bloquants === 0;

  const valider = async (force = false): Promise<boolean> => {
    if (!corpus || !fiche) return false;
    setBusy(true); setMsg('');
    try {
      const prevPath = activePath;
      const savedPath = await validerFiche(corpus, fiche, { baseSha, force, oldPath: prevPath ?? undefined });
      if (draft && db) await db.deleteDraft(draft.id);
      lastValidatedPath.current = savedPath;
      setActivePath(savedPath);
      setBaseSha((await corpus.readFile(savedPath)).sha);
      saveLastClassification({ matiere: fiche.meta.matiere, niveau: fiche.meta.niveau });
      if (prevPath !== savedPath) onPathChange?.(savedPath);
      setConflict(null);
      setMsg(prevPath && prevPath !== savedPath
        ? `Fiche reclassée et enregistrée (${fiche.meta.matiere} · ${fiche.meta.niveau})`
        : 'Fiche validée et enregistrée dans ta bibliothèque');
      return true;
    } catch (e) {
      if (e instanceof ConflictError) {
        try { setConflict((await corpus.readFile(ficheSavePath(fiche))).content); } catch { setConflict('(version existante introuvable)'); }
        setMsg(messageFor(e));
      } else setMsg(messageFor(e, { source: 'gemini', offline: !navigator.onLine }));
      return false;
    } finally { setBusy(false); }
  };

  const corriger = async () => {
    const s = getSettings();
    if (!fiche || !corpus || !db || !instruction.trim()) return;
    if (!s.geminiKey) { setMsg('Ajoute ta clé Gemini dans Réglages'); return; }
    setBusy(true); setMsg('');
    try {
      const brief: Brief = fiche.meta.brief ?? { id: 'correction', matiere: fiche.meta.matiere, niveau: fiche.meta.niveau, chapitre: fiche.meta.chapitre, sujet: fiche.meta.titre };
      const src = await loadSources(corpus, db, brief);
      const prompt = buildPrompt({ charte: src.charte, schema: schema as object, examples: src.examples, sections: src.sections, brief });
      const r = await correctFiche(fiche, instruction, prompt, makeGenerateDeps(s, prompt.system, () => undefined));
      if (r.ok && r.fiche) {
        setFiche({ ...r.fiche, meta: { ...r.fiche.meta, brief: fiche.meta.brief ?? r.fiche.meta.brief, statut: fiche.meta.statut } });
        setMsg('Correction appliquée. Relis avant de valider');
      } else setMsg(r.error ? messageFor(r.error) : `La correction n'a pas passé les contrôles : ${r.problems.map((p) => p.message).join(' ; ')}`);
    } catch (e) { setMsg(messageFor(e)); } finally { setBusy(false); }
  };

  const appliquerRaw = (text: string) => {
    try {
      const d = extractJson(text) as Fiche;
      if (!d || !Array.isArray(d.pages)) throw new Error('pas une fiche');
      setFiche(d); setRawMsg('');
    } catch { setRawMsg('JSON invalide : impossible de l’appliquer'); }
  };

  const deleteCurrent = async () => {
    setBusy(true);
    setMsg('');
    try {
      const title = fiche?.meta.titre ?? draft?.id ?? activePath ?? 'fiche';
      if (draft && db) {
        await db.deleteDraft(draft.id);
        setConfirmDelete(false);
        setFiche(null);
        setRaw('');
        setLoaded(null);
        onDeleted?.({ kind: 'draft', title });
        return;
      }
      if (activePath && corpus) {
        await corpus.deleteFile(activePath, {
          message: `Suppression ${title}`,
          ...(baseSha ? { sha: baseSha } : {}),
        });
        const deletedPath = activePath;
        setConfirmDelete(false);
        setFiche(null);
        setActivePath(null);
        onDeleted?.({ kind: 'fiche', title, path: deletedPath });
      }
    } catch (e) {
      setMsg(messageFor(e, { source: 'gemini' }));
    } finally {
      setBusy(false);
    }
  };

  if (!draft && !path) return (
    <Empty title="Rien à relire pour l’instant" action={onGoto && <div className="toolbar"><button className="btn" onClick={() => onGoto('Générer')}>Ouvrir un brouillon</button><button className="btn ghost" onClick={() => onGoto('Bibliothèque')}>Choisir une fiche</button></div>}>
      Choisis un brouillon dans Générer, ou une fiche de la Bibliothèque avec « Modifier ».
    </Empty>
  );
  if (!fiche) {
    return (
      <div className="card">
        {msg && <Notice kind="error">{msg}</Notice>}
        {draft && (
          <>
            <p>Le dernier essai n'a pas produit de fiche valide. Corrige le JSON ci-dessous ou supprime ce brouillon.</p>
            {draft.problems.length > 0 && <ul>{draft.problems.map((p, i) => <li key={i}>{p.code} : {p.message}</li>)}</ul>}
            <TextArea label="JSON de la fiche" rows={14} value={raw} onChange={(e) => setRaw(e.target.value)} />
            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button className="btn" onClick={() => appliquerRaw(raw)}>Appliquer le JSON</button>
              <button onClick={() => void persist()}>Enregistrer le texte</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>Supprimer ce brouillon</button>
            </div>
            {confirmDelete && (
              <div className="reclass-panel" role="alertdialog" aria-label="Confirmer la suppression" style={{ marginTop: 12 }}>
                <p style={{ margin: '0 0 10px' }}>Supprimer définitivement ce brouillon ?</p>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn" disabled={busy} onClick={() => void deleteCurrent()}>Confirmer la suppression</button>
                  <button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Annuler</button>
                </div>
              </div>
            )}
            {saved && <p className="muted" style={{ margin: '8px 0 0' }}>{saved === 'saving' ? 'Enregistrement…' : 'Texte enregistré sur cet appareil (pas encore dans la bibliothèque)'}</p>}
            {rawMsg && <Notice kind="error">{rawMsg}</Notice>}
          </>
        )}
      </div>
    );
  }

  const nbCoches = checked.filter(Boolean).length;
  const chk = (label: string, n: number) => <StatusBadge state={n === 0 ? 'ok' : 'failed'}>{label}</StatusBadge>;
  const reste = !peutValider && !busy
    ? bloquants > 0 ? `${bloquants} contrôle${bloquants > 1 ? 's' : ''} à corriger avant de valider.` : `Coche la checklist (${nbCoches} sur ${items.length}) pour valider.`
    : '';

  const jumpToTarget = (pageIndex?: number, blockIndex?: number) => {
    if (pageIndex === undefined) return;
    setTab('edit');
    if (desktopLayout === 'preview') setDesktopLayout('split');
    const targetId = blockIndex !== undefined ? `rev-block-${pageIndex}-${blockIndex}` : `rev-page-${pageIndex}`;
    requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
  };

  return (
    <div>
      <div className="tabs-review-wrap">
        <SlidingGroup
          ariaLabel="Vue mobile de relecture"
          value={tab}
          options={MOBILE_TAB_OPTIONS}
          onChange={(v) => setTab(v as 'edit' | 'preview')}
          className="tabs-review"
        />
      </div>
      <div className="review-workspace-bar">
        <div className="card checks" role="status" aria-label="Résultat des contrôles">
          <div className="checks-badges">
            {chk('Schéma', checks.schema.length)}
            {chk('LaTeX', checks.lint.length)}
            {chk('Formules', checks.katex.length)}
            {chk(checks.overflow.length ? `Débordement, page ${checks.overflow.join(', ')}` : 'Mise en page', checks.overflow.length)}
          </div>
          <div className="review-desktop-bar" role="group" aria-label="Disposition de relecture">
            <SlidingGroup
              ariaLabel="Disposition de relecture"
              value={desktopLayout}
              options={DESKTOP_LAYOUT_OPTIONS}
              onChange={(v) => setDesktopLayout(v as 'split' | 'edit' | 'preview')}
            />
          </div>
          {([...checks.schema, ...checks.lint].length > 0 || checks.katex.length > 0) && (
            <div className="checks-details">
              {[...checks.schema, ...checks.lint].map((p, i) => {
                const parsedTarget = parseFicheProblemPath(p.path);
                return parsedTarget?.pageIndex !== undefined ? (
                  <button
                    key={i}
                    type="button"
                    className="detail check-jump-btn"
                    onClick={() => jumpToTarget(parsedTarget.pageIndex, parsedTarget.blockIndex)}
                  >
                    {formatProblemLabel(p)} →
                  </button>
                ) : (
                  <div key={i} className="detail">{formatProblemLabel(p)}</div>
                );
              })}
              {checks.katex.map((m, i) => <div key={i} className="detail">Formule : {m}</div>)}
            </div>
          )}
        </div>
      </div>
      <div className="review" data-layout={desktopLayout}>
        <div className={`pane card review-editor-pane${tab === 'edit' ? '' : ' hidden'}`}>
          <fieldset className="block-fieldset classification-fieldset">
            <legend>Classification &amp; métadonnées</legend>
            <div className="grid2">
              <TextField
                label="Titre de la fiche"
                maxLength={80}
                hint={
                  fiche.meta.titre.length > MAX_FICHE_TITRE_CHARS
                    ? `${fiche.meta.titre.length}/${MAX_FICHE_TITRE_CHARS} car. — la taille sera réduite pour tenir sur une ligne`
                    : `${fiche.meta.titre.length}/${MAX_FICHE_TITRE_CHARS} car. (une ligne)`
                }
                value={fiche.meta.titre}
                onChange={(e) => updateMeta({ titre: e.target.value })}
                onBlur={() => {
                  const next = capitalizeFirst(fiche.meta.titre);
                  if (next !== fiche.meta.titre) updateMeta({ titre: next });
                }}
              />
              <TextField
                label="Chapitre"
                value={fiche.meta.chapitre}
                onChange={(e) => updateMeta({ chapitre: e.target.value })}
                onBlur={() => {
                  const next = capitalizeFirst(fiche.meta.chapitre);
                  if (next !== fiche.meta.chapitre) updateMeta({ chapitre: next });
                }}
              />
            </div>
            <div className="grid3">
              <SelectField
                label="Matière"
                value={fiche.meta.matiere}
                onChange={(e) => updateMeta({ matiere: e.target.value })}
              >
                {withCurrentOption(MATIERE_OPTIONS, fiche.meta.matiere).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </SelectField>
              <SelectField
                label="Niveau"
                value={fiche.meta.niveau}
                onChange={(e) => updateMeta({ niveau: e.target.value })}
              >
                {withCurrentOption(NIVEAU_OPTIONS, fiche.meta.niveau).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </SelectField>
              <SelectField
                label="Format"
                value={fiche.meta.format ?? 'fiche'}
                onChange={(e) => updateMeta({ format: e.target.value === 'post' ? 'post' : 'fiche' })}
              >
                <option value="fiche">Fiche A4</option>
                <option value="post">Post 4:5</option>
              </SelectField>
            </div>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 13 }}>
              Classement : <code>{ficheSavePath(fiche)}</code>
              {activePath && activePath !== ficheSavePath(fiche) ? ` (remplacera ${activePath})` : ''}
            </p>
          </fieldset>
          {fiche.pages.map((p, i) => {
            return (
              <div key={i} id={`rev-page-${i}`} className="review-page-section">
                <div className="review-page-head">
                  <h3 className="page-title">Page {i + 1}</h3>
                  {fiche.pages.length > 1 && (
                    <button
                      type="button"
                      className="btn ghost expert-mini-btn"
                      onClick={() => mutatePages((pages) => removePageAt(pages, i))}
                    >
                      Supprimer la page
                    </button>
                  )}
                </div>
                <FieldEditor label="Titre de la page" value={p.titre_page ?? ''} onChange={(v) => setFiche((f) => f && { ...f, pages: f.pages.map((q, qi) => (qi === i ? { ...q, titre_page: String(v) } : q)) })} />
                {p.blocks.map((b: Block, j) => {
                  const isDragging = dragFrom?.page === i && dragFrom?.index === j;
                  const isDragOver = dragOver?.page === i && dragOver?.index === j && !isDragging;
                  return (
                    <fieldset
                      key={`${i}-${j}-${b.type}`}
                      id={`rev-block-${i}-${j}`}
                      className={`block-fieldset${isDragging ? ' is-dragging' : ''}${isDragOver ? ' is-drag-over' : ''}`}
                      draggable
                      onDragStart={() => setDragFrom({ page: i, index: j })}
                      onDragOver={(e) => {
                        if (dragFrom && dragFrom.page === i) {
                          e.preventDefault();
                          if (dragOver?.page !== i || dragOver?.index !== j) {
                            setDragOver({ page: i, index: j });
                          }
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOver?.page === i && dragOver?.index === j) setDragOver(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragFrom && dragFrom.page === i && dragFrom.index !== j) {
                          mutatePages((pages) => moveBlock(pages, i, dragFrom.index, j));
                        }
                        setDragFrom(null);
                        setDragOver(null);
                      }}
                      onDragEnd={() => {
                        setDragFrom(null);
                        setDragOver(null);
                      }}
                    >
                      <legend>{labelForBlockType(b.type)}</legend>
                      <div className="block-edit-bar">
                        <span className="block-drag-handle" title="Glisser-déposer pour réordonner" aria-hidden="true">⋮⋮</span>
                        <div className="block-edit-acts">
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            aria-label={`Monter le bloc ${labelForBlockType(b.type)}`}
                            disabled={j === 0}
                            onClick={() => mutatePages((pages) => moveBlock(pages, i, j, j - 1))}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            aria-label={`Descendre le bloc ${labelForBlockType(b.type)}`}
                            disabled={j === p.blocks.length - 1}
                            onClick={() => mutatePages((pages) => moveBlock(pages, i, j, j + 1))}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            onClick={() => mutatePages((pages) => duplicateBlock(pages, i, j))}
                          >
                            Dupliquer
                          </button>
                          <button
                            type="button"
                            className="btn ghost expert-mini-btn"
                            onClick={() => mutatePages((pages) => removeBlockAt(pages, i, j))}
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                      {Object.entries(b).filter(([k]) => k !== 'type').map(([k, v]) => (
                        <FieldEditor key={k} fieldKey={k} label={labelForField(k)} value={v} onChange={(nv) => updateBlock(i, j, k, nv)} />
                      ))}
                    </fieldset>
                  );
                })}
                <div className="add-block-bar">
                  <NotionBlockMenu
                    onPick={(type) => {
                      const nextIndex = p.blocks.length;
                      mutatePages((pages) => insertBlockAt(pages, i, createBlockTemplate(type)));
                      requestAnimationFrame(() => {
                        document.getElementById(`rev-block-${i}-${nextIndex}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                      });
                    }}
                  />
                </div>
              </div>
            );
          })}
          <div className="toolbar" style={{ marginTop: 14, marginBottom: 14 }}>
            <button type="button" className="btn ghost" onClick={() => mutatePages((pages) => appendPage(pages))}>
              + Ajouter une page
            </button>
          </div>
          <details className="adv json">
            <summary>Modifier le JSON brut</summary>
            <RawFicheEditor fiche={fiche} onApply={appliquerRaw} />
            {rawMsg && <Notice kind="error">{rawMsg}</Notice>}
          </details>
        </div>
        <div className={`pane review-preview-pane${tab === 'preview' ? '' : ' hidden'}`}>
          <PaletteQuick />
          <FitPreview innerRef={preview} title={fiche.meta.titre} />
        </div>
      </div>

      {msg && <Notice kind={msg.startsWith('Fiche validée') || msg.startsWith('Correction') ? 'ok' : 'error'}>{msg}</Notice>}

      <div className="card review-checklist-card">
        <div className="review-checklist-head">
          <div>
            <h2 className="h2" style={{ margin: '0 0 4px' }}>Avant de valider</h2>
            <p className="progress-text review-progress-count">{nbCoches} sur {items.length} contrôle{items.length > 1 ? 's' : ''} fait{nbCoches > 1 ? 's' : ''}</p>
          </div>
          {nbCoches < items.length && (
            <button
              type="button"
              className="btn ghost expert-mini-btn"
              onClick={() => setChecked(items.map(() => true))}
            >
              Tout cocher après relecture
            </button>
          )}
        </div>
        <div className="checklist">
          {items.map((it, i) => (
            <label key={it}>
              <input type="checkbox" checked={checked[i] ?? false} onChange={(e) => setChecked((c) => c.map((x, k) => (k === i ? e.target.checked : x)))} />
              <span>{it}</span>
            </label>
          ))}
        </div>
        <TextArea label="Demander une correction à Gemini" hint="Par exemple : découpe la page 3 en deux." rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        <button className="btn ghost" disabled={busy || !instruction.trim()} onClick={() => void corriger()}>Corriger avec Gemini</button>
      </div>

      <div className="actionbar">
        <div className="grow">
          {reste || (busy ? 'Un instant…' : <b>Prête à valider</b>)}
          {draft && saved && <small className="muted" style={{ display: 'block' }}>{saved === 'saving' ? 'Enregistrement du brouillon…' : 'Brouillon enregistré sur cet appareil. « Valider » l’ajoute à ta bibliothèque'}</small>}
        </div>
        <div className="btns">
          {(draft || activePath) && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>
              {draft ? 'Supprimer ce brouillon' : 'Supprimer la fiche'}
            </button>
          )}
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setPdfExportOpen(true)}>Exporter en PDF</button>
          {onGenerateFrom && <button className="btn ghost" disabled={busy} onClick={() => onGenerateFrom(fiche)}>Utiliser dans Générer</button>}
          {draft && <button className="btn ghost" disabled={busy} onClick={() => void persist()}>Enregistrer le brouillon</button>}
          <AsyncButton className="btn btn-lg" fx="shine" successLabel="Validée" disabled={!peutValider || busy} run={() => valider()}>Valider la fiche</AsyncButton>
        </div>
      </div>

      {confirmDelete && (
        <div className="card reclass-panel" role="alertdialog" aria-label="Confirmer la suppression" style={{ marginTop: 12 }}>
          <p style={{ margin: '0 0 10px' }}>
            Supprimer définitivement {draft ? 'ce brouillon' : 'cette fiche'} (<b>{fiche.meta.titre}</b>) ?
          </p>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => void deleteCurrent()}>Confirmer la suppression</button>
            <button type="button" className="btn ghost" onClick={() => setConfirmDelete(false)}>Annuler</button>
          </div>
        </div>
      )}

      {conflict !== null && (
        <div className="card">
          <h2 className="h2" style={{ margin: '0 0 8px' }}>Une fiche du même nom existe déjà</h2>
          <p className="muted">Compare les deux versions, puis choisis laquelle garder.</p>
          <div className="diff">
            <div><b>Version enregistrée</b><pre>{conflict}</pre></div>
            <div><b>Ma version</b><pre>{JSON.stringify(fiche, null, 2)}</pre></div>
          </div>
          <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
            <button className="btn" onClick={() => void valider(true)}>Écraser avec ma version</button>
            <button className="btn ghost" onClick={() => setConflict(null)}>Annuler</button>
          </div>
        </div>
      )}
      <PdfExportModal
        target={pdfExportOpen ? { kind: 'fiche', fiche, style } : null}
        onClose={() => setPdfExportOpen(false)}
      />
    </div>
  );
}
