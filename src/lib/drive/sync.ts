import { createBackup, restoreBackup, type RestoreSummary } from '../storage/backup';
import type { Db } from '../storage/db';
import {
  downloadDriveFile,
  ensureSequentiaFolder,
  findDriveFileInFolder,
  uploadDriveFile,
} from './client';

export const DRIVE_BACKUP_NAME = 'sequentia-sauvegarde.json';
export const DRIVE_FOLDER_NAME = 'Séquentia';

export type DriveSyncUploadResult = {
  folderName: string;
  fileName: string;
  updated: boolean;
  modifiedTime?: string;
  fiches: number;
  cours: number;
};

export async function inspectDriveBackup(token: string): Promise<{
  folderId: string;
  folderName: string;
  existingFileId?: string;
  existingModifiedTime?: string;
}> {
  const folder = await ensureSequentiaFolder(token, DRIVE_FOLDER_NAME);
  const existing = await findDriveFileInFolder(token, folder.id, DRIVE_BACKUP_NAME);
  return {
    folderId: folder.id,
    folderName: folder.name || DRIVE_FOLDER_NAME,
    existingFileId: existing?.id,
    existingModifiedTime: existing?.modifiedTime,
  };
}

/**
 * Exporte tout l'espace local (sans aucune clé API ni jeton) vers
 * `Séquentia/sequentia-sauvegarde.json` dans le Google Drive personnel de l'utilisateur.
 */
export async function syncBackupToDrive(
  token: string,
  db: Db,
  target?: { folderId?: string; folderName?: string; existingFileId?: string },
): Promise<DriveSyncUploadResult> {
  const bundle = await createBackup(db);
  const json = JSON.stringify(bundle, null, 2);
  const bytes = new TextEncoder().encode(json);
  const folderId = target?.folderId ?? (await ensureSequentiaFolder(token, DRIVE_FOLDER_NAME)).id;
  const folderName = target?.folderName ?? DRIVE_FOLDER_NAME;
  const existingId =
    target && 'existingFileId' in target
      ? target.existingFileId
      : (await findDriveFileInFolder(token, folderId, DRIVE_BACKUP_NAME))?.id;
  const saved = await uploadDriveFile({
    token,
    folderId,
    name: DRIVE_BACKUP_NAME,
    mimeType: 'application/json',
    data: bytes,
    overwriteFileId: existingId,
  });
  const paths = Object.keys(bundle.corpus);
  return {
    folderName,
    fileName: saved.name || DRIVE_BACKUP_NAME,
    updated: Boolean(existingId),
    modifiedTime: saved.modifiedTime,
    fiches: paths.filter((p) => /^corpus\/json\/.+\.json$/.test(p)).length,
    cours: paths.filter((p) => /^corpus\/cours\/.+\.md$/.test(p)).length,
  };
}

/**
 * Télécharge `Séquentia/sequentia-sauvegarde.json` depuis Google Drive et
 * restaure fiches, cours, brouillons, progression Anki, polices et style sans écraser les clés API.
 */
export async function restoreBackupFromDrive(token: string, db: Db): Promise<RestoreSummary> {
  const folder = await ensureSequentiaFolder(token, DRIVE_FOLDER_NAME);
  const existing = await findDriveFileInFolder(token, folder.id, DRIVE_BACKUP_NAME);
  if (!existing) {
    throw new Error(`Aucune sauvegarde trouvée dans ${DRIVE_FOLDER_NAME}/${DRIVE_BACKUP_NAME} sur Google Drive.`);
  }
  const bytes = await downloadDriveFile(token, existing.id);
  const text = new TextDecoder().decode(bytes);
  return restoreBackup(db, text);
}
