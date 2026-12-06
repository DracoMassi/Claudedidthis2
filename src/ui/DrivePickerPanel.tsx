import { useCallback, useEffect, useState } from 'react';
import { downloadDriveFile, listDriveFiles, type DriveFile } from '../lib/drive/client';
import { AuthError } from '../lib/errors';
import { TextField } from './Field';
import GoogleSignInButton from './GoogleSignInButton';
import { Notice } from './kit';
import type { DriveAuthState } from './useDriveAuth';

type Props = {
  drive: DriveAuthState;
  onImport: (files: File[]) => Promise<void>;
  onClose: () => void;
};

function kindLabel(f: DriveFile): string {
  if (f.mimeType === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) return 'PDF';
  if (f.mimeType.startsWith('image/')) return 'Image';
  return 'Texte';
}

function sizeLabel(size?: string): string {
  const n = Number(size);
  if (!n) return '';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

/** Panneau de sélection de fichiers Google Drive (PDF, images, .md/.tex/.txt) pour l'onglet Cours. */
export default function DrivePickerPanel({ drive, onImport, onClose }: Props) {
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async (query?: string) => {
    if (!drive.token) return;
    setLoading(true);
    setMsg('');
    try {
      const list = await listDriveFiles({ token: drive.token, search: query });
      setFiles(list);
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setMsg('Session Google Drive expirée. Reconnecte-toi ci-dessous.');
      } else {
        setMsg("Impossible de lire ton Google Drive. Réessayer.");
      }
    } finally {
      setLoading(false);
    }
  }, [drive]);

  useEffect(() => {
    if (drive.token) void load(search);
  }, [drive.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = files.filter((f) => selected[f.id]);

  const handleImport = async () => {
    if (!drive.token || !chosen.length) return;
    setImporting(true);
    setMsg('');
    try {
      const out: File[] = [];
      for (const item of chosen) {
        const bytes = await downloadDriveFile(drive.token, item.id);
        const type = item.mimeType || (item.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain');
        out.push(new File([new Uint8Array(bytes)], item.name, { type }));
      }
      await onImport(out);
      onClose();
    } catch (e) {
      if (e instanceof AuthError) {
        drive.invalidateToken();
        setMsg('Session Google Drive expirée. Reconnecte-toi puis réessaie.');
      } else {
        setMsg("Le téléchargement depuis Google Drive a échoué.");
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="drive-panel" role="region" aria-label="Importer depuis Google Drive">
      <div className="drive-panel-head">
        <div>
          <b>Google Drive</b>
          <small className="muted">Choisis un ou plusieurs PDF, images ou fichiers Markdown/LaTeX.</small>
        </div>
        <button type="button" className="btn ghost" onClick={onClose}>Fermer</button>
      </div>

      {!drive.token ? (
        <div className="drive-panel-auth">
          <GoogleSignInButton drive={drive} />
        </div>
      ) : (
        <>
          <form
            className="drive-search-row"
            onSubmit={(e) => {
              e.preventDefault();
              void load(search);
            }}
          >
            <TextField
              label="Rechercher dans Drive"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              fieldStyle={{ margin: 0, flex: '1 1 220px' }}
            />
            <button type="submit" className="btn ghost" disabled={loading}>
              {loading ? 'Recherche…' : 'Actualiser'}
            </button>
          </form>

          {msg && <Notice kind="error">{msg}</Notice>}

          {loading && !files.length ? (
            <p className="muted">Chargement des fichiers Google Drive…</p>
          ) : files.length === 0 ? (
            <p className="muted">Aucun PDF, image ou texte trouvé dans ton Google Drive.</p>
          ) : (
            <ul className="drive-file-list">
              {files.map((f) => {
                const checked = Boolean(selected[f.id]);
                const sz = sizeLabel(f.size);
                return (
                  <li key={f.id}>
                    <label className="drive-file-row">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setSelected((prev) => ({ ...prev, [f.id]: e.target.checked }))}
                      />
                      <span className="drive-file-name">{f.name}</span>
                      <span className="chip">{kindLabel(f)}</span>
                      {sz && <small className="muted">{sz}</small>}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <button
              type="button"
              className="btn"
              disabled={!chosen.length || importing}
              onClick={() => void handleImport()}
            >
              {importing ? 'Téléchargement…' : `Importer (${chosen.length})`}
            </button>
            <span className="sp" />
            <GoogleSignInButton drive={drive} compact />
          </div>
        </>
      )}
    </div>
  );
}
