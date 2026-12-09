import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MATIERE_OPTIONS,
  NIVEAU_OPTIONS,
  saveLastClassification,
  withCurrentOption,
} from '../lib/classification';
import { optimizeCoursLayoutForPdf } from '../lib/cours/repair';
import { saveCours } from '../lib/cours/save';
import { RequestBudget } from '../lib/gemini/budget';
import { modelsOf, type RobustCfg } from '../lib/gemini/robust';
import { reclassifyFiche } from '../lib/relire/valider';
import { slugify } from '../lib/slug';
import { getSettings } from '../lib/storage/settings';
import AsyncButton from './AsyncButton';
import { SelectField, TextField } from './Field';
import { exportCoursPdf, printCours } from '../lib/export/coursPdf';
import { printPages } from '../lib/export/pdf';
import { exportPng, isLikelyBlank } from '../lib/export/png';
import { exportVerifiedPdf, type PdfReport } from '../lib/export/pdfBuild';
import { buildCoursMd, parseCoursMd } from '../lib/cours/checks';
import { extractCoursToc, renderMarkdownPreview } from '../lib/cours/preview';
import type { CoursEditSeed } from './Cours';
import { ensureSequentiaFolder, findDriveFileInFolder, uploadDriveFile } from '../lib/drive/client';
import { AuthError, ConflictError } from '../lib/errors';
import { StatusBadge } from './status';
import BlockPicker from './BlockPicker';
import DriveConfirmModal, { type DriveUploadPending } from './DriveConfirmModal';
import PaletteQuick from './PaletteQuick';
import FitPreview from './FitPreview';
import { coursBrief } from '../lib/cours/brief';
import { useCorpus } from './hooks';
import { useDriveAuth } from './useDriveAuth';
import { useFicheStyle } from './useFicheStyle';
import { withOffscreenPages } from '../lib/export/offscreen';
import { refFromFiche, type Ref } from '../lib/generate/refs';
import { Empty, Notice } from './kit';
import { libraryMessage } from '../lib/github/diagnose';
import type { GithubRepo } from '../lib/github/repo';
import { filterItems, loadIndex, setExemple, type LibraryItem } from '../lib/library/index';
import { renderFiche } from '../lib/render/renderFiche';
import { validateFiche } from '../lib/schema/validate';
import { readLocalCorpus, seedStarterExample } from '../lib/storage/corpus';
import type { Db } from '../lib/storage/db';
import type { Brief, Fiche, Format } from '../lib/types';

type Props = {
  repo: GithubRepo | null; db: Db | null; onEdit?: (path: string) => void; onEditCours?: (seed: CoursEditSeed) => void; onStudy?: (path: string) => void; onRedo?: (brief: Brief) => void;
  /** Envoie des blocs de la fiche ouverte vers Générer (références de génération). */
  onSendRefs?: (ref: Ref) => void;
};

export default function Library({ repo, db, onEdit, onEditCours, onStudy, onRedo, onSendRefs }: Props) {
  const corpus = useCorpus(db, repo);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [msg, setMsg] = useState('');
  const [driveOk, setDriveOk] = useState('');
  const [matiere, setMatiere] = useState('');
  const [text, setText] = useState('');
  const [sel, setSel] = useState<LibraryItem | null>(null);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [cours, setCours] = useState('');
  const [coursSha, setCoursSha] = useState<string | undefined>(undefined);
  const [coursMode, setCoursMode] = useState<'rendu' | 'brut'>('rendu');
  const [coursFontStep, setCoursFontStep] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('sequentia.cours.fontStep');
      if (raw === null || raw === '') return 2;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n <= 4 ? n : 2;
    } catch {
      return 2;
    }
  });
  const [coursReaderOpen, setCoursReaderOpen] = useState(false);
  const [coursUndo, setCoursUndo] = useState<string | null>(null);
  const [coursLayoutBusy, setCoursLayoutBusy] = useState(false);
  const [coursLayoutNote, setCoursLayoutNote] = useState('');
  const [coursLayoutDirty, setCoursLayoutDirty] = useState(false);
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
  const [canDeleteLocal, setCanDeleteLocal] = useState(false);
  const [drivePending, setDrivePending] = useState<DriveUploadPending | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const readerRef = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const coursPreview = useRef<HTMLDivElement>(null);
  const coursModalPreview = useRef<HTMLDivElement>(null);
  const drive = useDriveAuth();

  const reloadIndex = useCallback(() => {
    if (!corpus || !db) return;
    loadIndex(corpus, db).then(setItems, (e) => setMsg(libraryMessage(e)));
  }, [corpus, db]);

  useEffect(() => {
    reloadIndex();
  }, [reloadIndex]);

  const shown = useMemo(() => filterItems(items, { matiere: matiere || undefined, text }), [items, matiere, text]);
  const matieres = useMemo(() => [...new Set(items.map((i) => i.matiere))], [items]);

  const coursToc = useMemo(() => (cours ? extractCoursToc(cours) : []), [cours]);

  const setFontStep = (next: number) => {
    const clamped = Math.max(0, Math.min(4, next));
    setCoursFontStep(clamped);
    try { localStorage.setItem('sequentia.cours.fontStep', String(clamped)); } catch { /* ignore */ }
  };

  const scrollToHeading = (container: HTMLDivElement | null, id: string) => {
    if (!container) return;
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
    const target = container.querySelector<HTMLElement>(`#${escaped}`);
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const open = async (item: LibraryItem) => {
    if (!corpus || !db) return;
    setSel(item); setFiche(null); setCours(''); setCoursSha(undefined); setCoursReaderOpen(false);
    setCoursUndo(null); setCoursLayoutNote(''); setCoursLayoutDirty(false); setReclassOpen(false);
    setMsg(''); setDriveOk(''); setReport(null); setConfirmDelete(false);
    try {
      const localMap = await readLocalCorpus(db);
      setCanDeleteLocal(item.path in localMap && !repo);
      const { content, sha } = await corpus.readFile(item.path);
      if (item.kind === 'cours') {
        const parsed = parseCoursMd(content, { matiere: item.matiere, chapitre: item.slug });
        setCours(content);
        setCoursSha(sha);
        setReclassDraft({
          matiere: parsed.meta.matiere,
          niveau: parsed.meta.niveau,
          chapitre: parsed.meta.chapitre || item.slug,
          titre: parsed.meta.chapitre || item.slug,
          format: 'fiche',
        });
        requestAnimationFrame(() => readerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
        return;
      }
      const data = JSON.parse(content) as unknown;
      if (validateFiche(data).length) { setMsg('Cette fiche ne respecte plus le schéma. Ouvre-la dans Relire'); return; }
      const f = data as Fiche;
      setFiche(f);
      setReclassDraft({
        matiere: f.meta.matiere,
        niveau: f.meta.niveau,
        chapitre: f.meta.chapitre,
        titre: f.meta.titre,
        format: f.meta.format ?? 'fiche',
      });
      requestAnimationFrame(() => readerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
    } catch { setMsg("Impossible d'ouvrir ce fichier. Réessayer"); }
  };

  const applyReclassify = async (force = false) => {
    if (!corpus || !db || !sel) return;
    setReclassBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      saveLastClassification({ matiere: reclassDraft.matiere, niveau: reclassDraft.niveau });
      if (sel.kind === 'fiche' && fiche) {
        const res = await reclassifyFiche(corpus, sel.path, {
          matiere: reclassDraft.matiere,
          niveau: reclassDraft.niveau,
          chapitre: reclassDraft.chapitre,
          titre: reclassDraft.titre,
          format: reclassDraft.format,
        }, { force });
        setFiche(res.fiche);
        const nextSlug = slugify(res.fiche.meta.titre);
        setSel({ ...sel, matiere: res.fiche.meta.matiere, slug: nextSlug, path: res.path, statut: res.fiche.meta.statut });
        setReclassDraft({
          matiere: res.fiche.meta.matiere,
          niveau: res.fiche.meta.niveau,
          chapitre: res.fiche.meta.chapitre,
          titre: res.fiche.meta.titre,
          format: res.fiche.meta.format ?? 'fiche',
        });
        setDriveOk(`Fiche reclassée : ${res.fiche.meta.matiere} · ${res.fiche.meta.niveau}`);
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
          path: savedPath,
          ...(sel.json ? { json: `corpus/cours-json/${nextMeta.matiere}/${nextSlug}.json` } : {}),
        });
        setDriveOk(`Cours reclassé : ${nextMeta.matiere} · ${nextMeta.niveau}`);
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

  const optimizeSelectedCoursPdf = async () => {
    if (!sel || sel.kind !== 'cours' || !cours) return;
    const s = getSettings();
    if (!s.geminiKey) {
      setMsg('Ajoute ta clé Gemini dans Réglages pour optimiser la mise en page PDF.');
      return;
    }
    setCoursLayoutBusy(true);
    setMsg('');
    setDriveOk('');
    try {
      const parsed = parseCoursMd(cours, { matiere: sel.matiere, chapitre: sel.slug });
      const budget = new RequestBudget({ perMinute: s.maxPerMinute, perDay: s.maxPerDay }, undefined, 'sequentia.budget');
      const cfg: RobustCfg = {
        key: s.geminiKey,
        models: modelsOf(s),
        budget,
        onEvent: (e) => setCoursLayoutNote(e.message),
      };
      const res = await optimizeCoursLayoutForPdf({
        cfg,
        md: parsed.body,
        title: parsed.meta.chapitre || sel.slug,
        matiere: parsed.meta.matiere,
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
      setDriveOk('Mise en page enregistrée dans la bibliothèque.');
      reloadIndex();
    } catch (e) {
      setMsg(libraryMessage(e));
    } finally {
      setReclassBusy(false);
    }
  };

  const supprimerLocal = async () => {
    if (!corpus || !sel) return;
    await corpus.deleteLocalFile(sel.path);
    if (sel.json) await corpus.deleteLocalFile(sel.json);
    setSel(null);
    setFiche(null);
    setCours('');
    setConfirmDelete(false);
    reloadIndex();
  };

  const chargerExemple = async (): Promise<boolean> => {
    if (!corpus) return false;
    await seedStarterExample(corpus);
    reloadIndex();
    return true;
  };

  const style = useFicheStyle();
  useEffect(() => { if (fiche && preview.current) renderFiche(preview.current, fiche, style); }, [fiche, style]);
  useEffect(() => {
    if (cours && coursMode === 'rendu' && coursPreview.current) {
      renderMarkdownPreview(coursPreview.current, cours);
    }
  }, [cours, coursMode]);

  useEffect(() => {
    if (cours && coursReaderOpen && coursModalPreview.current) {
      renderMarkdownPreview(coursModalPreview.current, cours);
    }
  }, [cours, coursReaderOpen]);

  useEffect(() => {
    if (!coursReaderOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCoursReaderOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [coursReaderOpen]);

  const [report, setReport] = useState<PdfReport | null>(null);

  const exporterPdf = async (): Promise<boolean> => {
    if (!sel) return false;
    setReport(null); setMsg('');
    try {
      const result = fiche
        ? await withOffscreenPages(fiche, style, (pages) => exportVerifiedPdf(pages, fiche.meta.format ?? 'fiche'))
        : cours
          ? await exportCoursPdf({ title: sel.slug, matiere: sel.matiere, md: cours })
          : null;
      if (!result) return false;
      setReport(result.report);
      if (!result.bytes) return false;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' }));
      a.download = `${sel.slug}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      return true;
    } catch { setMsg("La fabrication du PDF a échoué. Utilise l'impression"); return false; }
  };

  const exporterPng = async (): Promise<boolean> => {
    if (!sel || !fiche) return false;
    try {
      const blobs = await withOffscreenPages(fiche, style, (pages) => exportPng(pages));
      if (blobs.some(isLikelyBlank)) { setMsg("L'image semble vide. Utilise l'export PDF"); return false; }
      blobs.forEach((b, n) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = `${sel.slug}-${n + 1}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      });
      return true;
    } catch { setMsg("L'export PNG a échoué. Utilise l'export PDF"); return false; }
  };

  const preparerEnvoiDrive = async (): Promise<boolean> => {
    if (!sel || (!fiche && !cours)) return false;
    setReport(null); setMsg(''); setDriveOk('');
    try {
      const token = drive.token ?? await drive.signIn();
      if (!token) return false;
      const result = fiche
        ? await withOffscreenPages(fiche, style, (pages) => exportVerifiedPdf(pages, fiche.meta.format ?? 'fiche'))
        : await exportCoursPdf({ title: sel.slug, matiere: sel.matiere, md: cours });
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

  return (
    <div>
      <div className="card search">
        <TextField label="Rechercher une fiche ou un cours" value={text} onChange={(e) => setText(e.target.value)} fieldStyle={{ margin: 0 }} />
        <SelectField label="Matière" value={matiere} onChange={(e) => setMatiere(e.target.value)} fieldStyle={{ margin: 0, maxWidth: 280 }}>
          <option value="">Toutes les matières</option>
          {matieres.map((m) => <option key={m}>{m}</option>)}
        </SelectField>
      </div>
      {msg && <Notice kind="error">{msg}</Notice>}
      {driveOk && <Notice kind="ok">{driveOk}</Notice>}
      {shown.length === 0
        ? (
          <Empty
            title={items.length === 0 ? 'Aucune fiche ni aucun cours pour l’instant' : 'Aucun résultat'}
            action={items.length === 0 && !repo ? (
              <AsyncButton className="btn" successLabel="Exemple ajouté" run={chargerExemple}>
                Charger un exemple de démonstration
              </AsyncButton>
            ) : undefined}
          >
            {items.length === 0
              ? 'Valide une fiche ou enregistre un cours : il apparaîtra ici sur ton appareil.'
              : 'Essaie un autre mot, ou choisis « Toutes les matières ».'}
          </Empty>
        )
        : (
          <ul className="libgrid">
            {shown.map((i) => (
              <li key={i.path}>
                <button className="libcard" aria-pressed={sel?.path === i.path} onClick={() => open(i)}>
                  <span className="lib-kicker">{i.matiere}</span>
                  <b>{i.slug}</b>
                  <span className="lib-meta-line">
                    <span>{i.kind === 'cours' ? 'Cours' : 'Fiche'}</span>
                    {i.statut === 'verifie' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="lib-meta-ok">Validée</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {sel && (
        <div id="lib-reader" ref={readerRef} className="card screen" key={sel.path}>
          <div className="h2" style={{ margin: '0 0 12px' }}>{sel.slug}</div>
          <div className="toolbar">
            {(fiche || cours) && <AsyncButton fx="spotlight" className="btn" successLabel="PDF vérifié" run={exporterPdf}>Exporter en PDF</AsyncButton>}
            {cours && (
              <button
                type="button"
                className="btn ghost"
                disabled={coursLayoutBusy}
                onClick={() => void optimizeSelectedCoursPdf()}
              >
                {coursLayoutBusy ? 'Mise en page PDF…' : 'Optimiser mise en page PDF (IA)'}
              </button>
            )}
            {cours && coursUndo && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setCours(coursUndo);
                  setCoursUndo(null);
                  setCoursLayoutDirty(false);
                  setCoursLayoutNote('Mise en page précédente restaurée.');
                }}
              >
                Annuler mise en page
              </button>
            )}
            {cours && coursLayoutDirty && (
              <button
                type="button"
                className="btn"
                disabled={reclassBusy}
                onClick={() => void saveOptimizedCours()}
              >
                Enregistrer la mise en page
              </button>
            )}
            {(fiche || cours) && onStudy && <button className="btn ghost" onClick={() => onStudy(sel.path)}>Réviser (Anki)</button>}
            {(fiche || cours) && <AsyncButton className="btn ghost" successLabel="Prêt" run={preparerEnvoiDrive}>Enregistrer sur Drive (PDF)</AsyncButton>}
            {fiche && <AsyncButton className="btn ghost" successLabel="Exporté" run={exporterPng}>Exporter en PNG</AsyncButton>}
            {(fiche || cours) && (
              <button
                className="btn ghost"
                onClick={() => {
                  const warn = () => setMsg("La boîte d'impression s'est fermée. Vérifie que le fichier est bien dans Fichiers");
                  if (fiche) printPages(fiche.meta.format ?? 'fiche', warn);
                  else if (cours) printCours({ title: sel.slug, matiere: sel.matiere, md: cours }, warn);
                }}
              >
                Imprimer
              </button>
            )}
            {cours && (
              <div className="segmented" role="group" aria-label="Mode d'affichage du cours">
                <button type="button" aria-pressed={coursMode === 'rendu'} onClick={() => setCoursMode('rendu')}>Rendu</button>
                <button type="button" aria-pressed={coursMode === 'brut'} onClick={() => setCoursMode('brut')}>Source brute</button>
              </div>
            )}
            <span className="sp" />
            {(fiche || cours) && (
              <button type="button" className="btn ghost" aria-expanded={reclassOpen} onClick={() => setReclassOpen((v) => !v)}>
                {reclassOpen ? 'Fermer reclassement' : 'Reclasser'}
              </button>
            )}
            {onEdit && sel.kind === 'fiche' && <button className="btn ghost" onClick={() => onEdit(sel.path)}>Modifier</button>}
            {onEditCours && sel.kind === 'cours' && cours && (
              <button
                className="btn ghost"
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
            {fiche && onSendRefs && <button className="btn ghost" onClick={() => onSendRefs(refFromFiche(fiche, sel.path))}>Envoyer vers Générer</button>}
            {sel?.kind === 'cours' && cours && onRedo && <button className="btn ghost" onClick={() => onRedo(coursBrief(cours, sel))}>Fiche à partir de ce cours</button>}
            {fiche && <button className="btn ghost" disabled={!fiche.meta.brief || !onRedo} onClick={() => fiche.meta.brief && onRedo?.(fiche.meta.brief)}>Refaire à partir du brief</button>}
            {fiche && (
              <button className="btn ghost" onClick={async () => {
                try { await setExemple(corpus, sel.path, !fiche.meta.exemple); setFiche({ ...fiche, meta: { ...fiche.meta, exemple: !fiche.meta.exemple } }); }
                catch { setMsg("Impossible d'enregistrer. Réessayer"); }
              }}>{fiche.meta.exemple ? 'Retirer des exemples de style' : 'Utiliser comme exemple de style'}</button>
            )}
            {canDeleteLocal && !confirmDelete && (
              <button className="btn ghost" onClick={() => setConfirmDelete(true)}>Supprimer</button>
            )}
            {canDeleteLocal && confirmDelete && (
              <>
                <button className="btn" onClick={() => void supprimerLocal()}>Confirmer la suppression</button>
                <button className="btn ghost" onClick={() => setConfirmDelete(false)}>Annuler</button>
              </>
            )}
          </div>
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
          {coursLayoutNote && <Notice kind="ok">{coursLayoutNote}</Notice>}
          {report && (
            <div className="report" role="status">
              <StatusBadge state={report.ok ? 'ok' : 'failed'}>{report.ok ? `PDF créé · ${report.pages} page${report.pages > 1 ? 's' : ''} · ${Math.round(report.bytes / 1024)} Ko · aucune page vide` : 'PDF non créé'}</StatusBadge>
              {report.problems.map((p, i) => <span key={i}>{p}</span>)}
            </div>
          )}
          {fiche && <PaletteQuick />}
          {fiche && onSendRefs && <BlockPicker fiche={fiche} path={sel.path} onSend={onSendRefs} />}
          {!fiche && !cours && !msg && <p className="muted">Ouverture…</p>}
          {fiche && <FitPreview innerRef={preview} title={fiche.meta.titre} />}
          {cours && (coursMode === 'rendu'
            ? (
              <div className="cours-rendered-wrap">
                <div className="cours-reader-bar" role="toolbar" aria-label="Confort de lecture du cours">
                  <div className="reader-zoom-group">
                    <button type="button" className="btn ghost" aria-label="Réduire la taille du texte" disabled={coursFontStep <= 0} onClick={() => setFontStep(coursFontStep - 1)}>A−</button>
                    <span className="reader-meta-text">{[14, 15, 16, 18, 20][coursFontStep]} px</span>
                    <button type="button" className="btn ghost" aria-label="Agrandir la taille du texte" disabled={coursFontStep >= 4} onClick={() => setFontStep(coursFontStep + 1)}>A+</button>
                  </div>
                  <button type="button" className="btn ghost" onClick={() => setCoursReaderOpen(true)}>
                    Mode lecture
                  </button>
                </div>
                {coursToc.length >= 2 && (
                  <details className="cours-toc">
                    <summary>Sommaire ({coursToc.length} sections)</summary>
                    <div className="cours-toc-list">
                      {coursToc.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          className="cours-toc-link"
                          data-level={entry.level}
                          onClick={() => scrollToHeading(coursPreview.current, entry.id)}
                        >
                          {entry.title}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                <div ref={coursPreview} className="md-preview cours-reader-surface" data-font-step={coursFontStep} />
                {coursReaderOpen && (
                  <div
                    className="reader-modal-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Mode lecture : ${sel.slug}`}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) setCoursReaderOpen(false);
                    }}
                  >
                    <div className="reader-modal">
                      <div className="reader-modal-head">
                        <div className="reader-modal-title">
                          <b>{sel.slug}</b>
                          <span className="reader-meta-text">{sel.matiere}</span>
                        </div>
                        <div className="reader-zoom-group">
                          <button type="button" className="btn ghost" aria-label="Réduire la taille du texte" disabled={coursFontStep <= 0} onClick={() => setFontStep(coursFontStep - 1)}>A−</button>
                          <span className="reader-meta-text">{[14, 15, 16, 18, 20][coursFontStep]} px</span>
                          <button type="button" className="btn ghost" aria-label="Agrandir la taille du texte" disabled={coursFontStep >= 4} onClick={() => setFontStep(coursFontStep + 1)}>A+</button>
                        </div>
                        <button type="button" className="btn" onClick={() => setCoursReaderOpen(false)}>Fermer</button>
                      </div>
                      <div className="reader-modal-body reader-cours-body">
                        {coursToc.length >= 2 && (
                          <details className="cours-toc">
                            <summary>Sommaire ({coursToc.length} sections)</summary>
                            <div className="cours-toc-list">
                              {coursToc.map((entry) => (
                                <button
                                  key={entry.id}
                                  type="button"
                                  className="cours-toc-link"
                                  data-level={entry.level}
                                  onClick={() => scrollToHeading(coursModalPreview.current, entry.id)}
                                >
                                  {entry.title}
                                </button>
                              ))}
                            </div>
                          </details>
                        )}
                        <div ref={coursModalPreview} className="md-preview cours-reader-surface" data-font-step={coursFontStep} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
            : <pre className="cours-text">{cours}</pre>)}
        </div>
      )}
      {drivePending && (
        <DriveConfirmModal
          pending={drivePending}
          busy={driveBusy}
          onConfirm={() => void confirmerEnvoiDrive()}
          onCancel={() => setDrivePending(null)}
        />
      )}
    </div>
  );
}
