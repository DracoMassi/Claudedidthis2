export type DriveUploadPending = {
  folderId: string;
  folderName: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  existingFileId?: string;
  existingModifiedTime?: string;
};

type Props = {
  pending: DriveUploadPending;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Boîte de confirmation explicite avant toute écriture ou remplacement de fichier sur Google Drive. */
export default function DriveConfirmModal({ pending, busy, onConfirm, onCancel }: Props) {
  const ko = Math.max(1, Math.round(pending.bytes.byteLength / 1024));
  const overwrite = Boolean(pending.existingFileId);

  return (
    <div className="drive-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="drive-confirm-title">
      <div className="card drive-modal">
        <h3 id="drive-confirm-title" className="page-title" style={{ marginTop: 0 }}>
          {overwrite ? 'Remplacer le fichier sur Google Drive ?' : 'Enregistrer sur Google Drive ?'}
        </h3>
        <p>
          {overwrite
            ? <>Un fichier nommé <b>{pending.fileName}</b> existe déjà dans le dossier <b>{pending.folderName}</b>. Confirme si tu souhaites le remplacer par cette nouvelle version ({ko} Ko).</>
            : <>Un nouveau fichier <b>{pending.fileName}</b> ({ko} Ko) va être créé dans le dossier <b>{pending.folderName}</b> de ton Google Drive.</>}
        </p>
        <div className="toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <button type="button" className="btn" disabled={busy} onClick={onConfirm}>
            {busy ? 'Envoi…' : overwrite ? 'Confirmer le remplacement' : 'Confirmer l’enregistrement'}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
