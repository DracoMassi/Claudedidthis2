import { AuthError, NetworkError, NotFoundError } from '../errors';
import { isAbortError, withTimeoutSignal } from '../net';

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
};

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DEFAULT_DRIVE_TIMEOUT_MS = 30_000;

function escQuery(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveRequest(
  url: string,
  token: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_DRIVE_TIMEOUT_MS,
): Promise<Response> {
  const comp = withTimeoutSignal(init.signal ?? undefined, timeoutMs);
  try {
    let r: Response;
    try {
      r = await fetch(url, {
        ...init,
        signal: comp.signal,
        headers: { Authorization: `Bearer ${token}`, ...init.headers },
      });
    } catch (err) {
      if (comp.didTimeout()) throw new NetworkError("Google Drive n'a pas répondu à temps");
      if (isAbortError(err) || init.signal?.aborted) throw err;
      throw new NetworkError("Google Drive n'a pas répondu");
    }
    if (r.status === 401 || r.status === 403) throw new AuthError('Session Google Drive expirée ou refusée', r.status);
    if (r.status === 404) throw new NotFoundError('Fichier introuvable sur Google Drive');
    if (!r.ok) throw new NetworkError(`Google Drive a répondu ${r.status}`);
    return r;
  } finally {
    comp.cleanup();
  }
}

/** Liste les fichiers PDF, images et textes/Markdown du Drive de l'utilisateur. */
export async function listDriveFiles(o: {
  token: string;
  search?: string;
  pageSize?: number;
}): Promise<DriveFile[]> {
  const clauses = [
    'trashed = false',
    `(mimeType = 'application/pdf' or mimeType contains 'image/' or mimeType = 'text/markdown' or mimeType = 'text/plain' or name contains '.md' or name contains '.tex')`,
  ];
  if (o.search?.trim()) clauses.push(`name contains '${escQuery(o.search.trim())}'`);
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    orderBy: 'modifiedTime desc',
    pageSize: String(o.pageSize ?? 30),
    fields: 'files(id,name,mimeType,size,modifiedTime)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const res = await driveRequest(`${DRIVE_API}/files?${params}`, o.token);
  const data = (await res.json()) as { files?: DriveFile[] };
  return data.files ?? [];
}

/** Télécharge le contenu binaire d'un fichier Drive. */
export async function downloadDriveFile(token: string, fileId: string): Promise<Uint8Array> {
  const res = await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, token);
  return new Uint8Array(await res.arrayBuffer());
}

/** Trouve ou crée le dossier cible (par défaut « Séquentia ») dans Mon Drive. */
export async function ensureSequentiaFolder(token: string, name = 'Séquentia'): Promise<DriveFile> {
  const q = `trashed = false and mimeType = '${FOLDER_MIME}' and name = '${escQuery(name)}'`;
  const params = new URLSearchParams({ q, pageSize: '5', fields: 'files(id,name,mimeType)' });
  const list = await driveRequest(`${DRIVE_API}/files?${params}`, token);
  const found = ((await list.json()) as { files?: DriveFile[] }).files?.[0];
  if (found) return found;

  const created = await driveRequest(`${DRIVE_API}/files?fields=id,name,mimeType`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME }),
  });
  return (await created.json()) as DriveFile;
}

/** Cherche un fichier portant exactement ce nom dans un dossier Drive donné. */
export async function findDriveFileInFolder(token: string, folderId: string, name: string): Promise<DriveFile | null> {
  const q = `trashed = false and '${escQuery(folderId)}' in parents and name = '${escQuery(name)}'`;
  const params = new URLSearchParams({ q, pageSize: '1', fields: 'files(id,name,mimeType,modifiedTime)' });
  const res = await driveRequest(`${DRIVE_API}/files?${params}`, token);
  const files = ((await res.json()) as { files?: DriveFile[] }).files ?? [];
  return files[0] ?? null;
}

/** Envoie un fichier (création POST ou remplacement PATCH si `overwriteFileId` est fourni après confirmation explicite). */
export async function uploadDriveFile(o: {
  token: string;
  folderId: string;
  name: string;
  mimeType: string;
  data: Uint8Array | Blob;
  overwriteFileId?: string;
}): Promise<DriveFile> {
  const metadata = o.overwriteFileId
    ? { name: o.name }
    : { name: o.name, parents: [o.folderId] };
  const bodyBlob = new Blob([
    JSON.stringify(metadata),
  ], { type: 'application/json' });
  const fileBlob = o.data instanceof Blob ? o.data : new Blob([new Uint8Array(o.data)], { type: o.mimeType });
  const form = new FormData();
  form.append('metadata', bodyBlob);
  form.append('file', fileBlob);

  const url = o.overwriteFileId
    ? `${DRIVE_UPLOAD}/files/${encodeURIComponent(o.overwriteFileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime`
    : `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime`;

  const res = await driveRequest(url, o.token, {
    method: o.overwriteFileId ? 'PATCH' : 'POST',
    body: form,
  });
  return (await res.json()) as DriveFile;
}

/** Cherche un fichier privé dans l'espace applicatif caché (`appDataFolder`) de Google Drive. */
export async function findAppDataFile(token: string, name: string): Promise<DriveFile | null> {
  const q = `trashed = false and name = '${escQuery(name)}'`;
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q,
    pageSize: '1',
    fields: 'files(id,name,mimeType,size,modifiedTime)',
  });
  const res = await driveRequest(`${DRIVE_API}/files?${params}`, token);
  const files = ((await res.json()) as { files?: DriveFile[] }).files ?? [];
  return files[0] ?? null;
}

/** Crée ou met à jour un fichier privé dans l'espace applicatif caché (`appDataFolder`) de Google Drive. */
export async function uploadAppDataFile(o: {
  token: string;
  name: string;
  mimeType: string;
  data: Uint8Array | string;
  overwriteFileId?: string;
}): Promise<DriveFile> {
  const metadata = o.overwriteFileId
    ? { name: o.name }
    : { name: o.name, parents: ['appDataFolder'] };
  const bodyBlob = new Blob([JSON.stringify(metadata)], { type: 'application/json' });
  const payload = typeof o.data === 'string' ? new TextEncoder().encode(o.data) : new Uint8Array(o.data);
  const fileBlob = new Blob([payload], { type: o.mimeType });
  const form = new FormData();
  form.append('metadata', bodyBlob);
  form.append('file', fileBlob);

  const url = o.overwriteFileId
    ? `${DRIVE_UPLOAD}/files/${encodeURIComponent(o.overwriteFileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime`
    : `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime`;

  const res = await driveRequest(url, o.token, {
    method: o.overwriteFileId ? 'PATCH' : 'POST',
    body: form,
  });
  return (await res.json()) as DriveFile;
}

/** Supprime définitivement un fichier Google Drive par identifiant (après confirmation utilisateur explicite). */
export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'DELETE',
  });
}
