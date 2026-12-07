import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncButton from './AsyncButton';
import { SelectField, TextField } from './Field';
import { exportCoursPdf, printCours } from '../lib/export/coursPdf';
import { printPages } from '../lib/export/pdf';
import { exportPng, isLikelyBlank } from '../lib/export/png';
import { exportVerifiedPdf, type PdfReport } from '../lib/export/pdfBuild';
import { parseCoursMd } from '../lib/cours/checks';
import { renderMarkdownPreview } from '../lib/cours/preview';
import type { CoursEditSeed } from './Cours';
import { ensureSequentiaFolder, findDriveFileInFolder, uploadDriveFile } from '../lib/drive/client';
import { AuthError } from '../lib/errors';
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
import type { Brief, Fiche } from '../lib/types';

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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [canDeleteLocal, setCanDeleteLocal] = useState(false);
  const [drivePending, setDrivePending] = useState<DriveUploadPending | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const coursPreview = useRef<HTMLDivElement>(null);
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

  const open = async (item: LibraryItem) => {
    if (!corpus || !db) return;
    setSel(item); setFiche(null); setCours(''); setCoursSha(undefined); setMsg(''); setDriveOk(''); setReport(null); setConfirmDelete(false);
    try {
      const localMap = await readLocalCorpus(db);
      setCanDeleteLocal(item.path in localMap && !repo);
      const { content, sha } = await corpus.readFile(item.path);
      if (item.kind === 'cours') { setCours(content); setCoursSha(sha); return; }
      const data = JSON.parse(content) as unknown;
      if (validateFiche(data).length) { setMsg('Cette fiche ne respecte plus le schéma. Ouvre-la dans Relire'); return; }
      setFiche(data as Fiche);
    } catch { setMsg("Impossible d'ouvrir ce fichier. Réessayer"); }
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
        <div className="card screen" key={sel.path}>
          <div className="h2" style={{ margin: '0 0 12px' }}>{sel.slug}</div>
          <div className="toolbar">
            {(fiche || cours) && <AsyncButton fx="spotlight" className="btn" successLabel="PDF vérifié" run={exporterPdf}>Exporter en PDF</AsyncButton>}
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
          {report && (
            <div className="report" role="status">
              <StatusBadge state={report.ok ? 'ok' : 'failed'}>{report.ok ? `PDF créé · ${report.pages} page${report.pages > 1 ? 's' : ''} · ${Math.round(report.bytes / 1024)} Ko · aucune page vide` : 'PDF non créé'}</StatusBadge>
              {report.problems.map((p, i) => <span key={i}>{p}</span>)}
            </div>
          )}
          {fiche && <PaletteQuick />}
          {fiche && onSendRefs && <BlockPicker fiche={fiche} path={sel.path} onSend={onSendRefs} />}
          {!fiche && !cours && !msg && <p className="muted">Ouverture…</p>}
          {fiche && <FitPreview innerRef={preview} />}
          {cours && (coursMode === 'rendu'
            ? <div ref={coursPreview} className="md-preview" />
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
