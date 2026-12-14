import { SAFE_SETTING_KEYS } from '../storage/backup';
import { getSettings, saveSettings, type Settings } from '../storage/settings';
import {
  deleteDriveFile,
  downloadDriveFile,
  findAppDataFile,
  uploadAppDataFile,
  type DriveFile,
} from './client';

export const VAULT_FILE_NAME = 'sequentia-vault-v1.json';
const PBKDF2_ITERATIONS = 250_000;

export type VaultSecrets = {
  savedAt: number;
  geminiKey: string;
  githubToken: string;
  owner: string;
  repo: string;
  modeAvance: boolean;
  settings: Partial<Settings>;
};

export type VaultEnvelope = {
  schema: 'sequentia-drive-vault';
  version: 1;
  updatedAt: string;
  hasGeminiKey: boolean;
  hasGithubToken: boolean;
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    saltB64: string;
  };
  cipher: {
    name: 'AES-GCM';
    ivB64: string;
    dataB64: string;
  };
};

export type InspectedDriveVault = {
  file: DriveFile;
  envelope: VaultEnvelope;
};

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Le chiffrement Web Crypto n’est pas disponible sur ce navigateur.');
  }
  return subtle;
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(
  passphrase: string,
  userUid: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 4) {
    throw new Error('Entre un code secret d’au moins 4 caractères pour protéger tes clés.');
  }
  if (!userUid.trim()) {
    throw new Error('Compte Google non identifié pour le chiffrement.');
  }
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(`${userUid.trim()}:${cleanPass}`),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Rassemble les clés locales et les réglages utilisateur à sauvegarder dans le coffre chiffré. */
export function collectLocalVaultSecrets(): VaultSecrets {
  const s = getSettings();
  const prefs: Record<string, unknown> = {};
  for (const k of SAFE_SETTING_KEYS) {
    prefs[k] = s[k];
  }
  return {
    savedAt: Date.now(),
    geminiKey: s.geminiKey,
    githubToken: s.githubToken,
    owner: s.owner,
    repo: s.repo,
    modeAvance: s.modeAvance,
    settings: prefs as Partial<Settings>,
  };
}

/** Applique localement les clés et préférences déchiffrées depuis le coffre Google Drive. */
export function applyRestoredVaultSecrets(secrets: VaultSecrets): void {
  const patch: Record<string, unknown> = {};
  if (secrets.settings && typeof secrets.settings === 'object') {
    for (const k of SAFE_SETTING_KEYS) {
      const val = secrets.settings[k];
      if (val !== undefined) patch[k] = val;
    }
  }
  patch.geminiKey = typeof secrets.geminiKey === 'string' ? secrets.geminiKey : '';
  patch.githubToken = typeof secrets.githubToken === 'string' ? secrets.githubToken : '';
  patch.owner = typeof secrets.owner === 'string' ? secrets.owner : '';
  patch.repo = typeof secrets.repo === 'string' ? secrets.repo : '';
  patch.modeAvance = Boolean(secrets.modeAvance);

  saveSettings(patch as Partial<Settings>);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sequentia-settings-changed'));
  }
}

/** Chiffre les clés et préférences en AES-256-GCM lié au compte Google et au code secret personnel. */
export async function encryptVault(
  secrets: VaultSecrets,
  passphrase: string,
  userUid: string,
): Promise<VaultEnvelope> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, userUid, salt, PBKDF2_ITERATIONS, 'encrypt');
  const plaintext = new TextEncoder().encode(JSON.stringify(secrets));
  const encrypted = new Uint8Array(
    await getSubtle().encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  );

  return {
    schema: 'sequentia-drive-vault',
    version: 1,
    updatedAt: new Date(secrets.savedAt || Date.now()).toISOString(),
    hasGeminiKey: Boolean(secrets.geminiKey.trim()),
    hasGithubToken: Boolean(secrets.githubToken.trim()),
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: PBKDF2_ITERATIONS,
      saltB64: toB64(salt),
    },
    cipher: {
      name: 'AES-GCM',
      ivB64: toB64(iv),
      dataB64: toB64(encrypted),
    },
  };
}

/** Déchiffre un coffre Google Drive avec le code secret personnel et l'identifiant du compte Google. */
export async function decryptVault(
  envelope: VaultEnvelope,
  passphrase: string,
  userUid: string,
): Promise<VaultSecrets> {
  if (
    !envelope ||
    envelope.schema !== 'sequentia-drive-vault' ||
    envelope.version !== 1 ||
    !envelope.kdf?.saltB64 ||
    !envelope.cipher?.ivB64 ||
    !envelope.cipher?.dataB64
  ) {
    throw new Error('Format du coffre Google Drive non reconnu.');
  }

  const salt = fromB64(envelope.kdf.saltB64);
  const iv = fromB64(envelope.cipher.ivB64);
  const ciphertext = fromB64(envelope.cipher.dataB64);
  const iterations = Math.max(10_000, Number(envelope.kdf.iterations) || PBKDF2_ITERATIONS);

  const key = await deriveAesKey(passphrase, userUid, salt, iterations, 'decrypt');
  let plainBytes: ArrayBuffer;
  try {
    plainBytes = await getSubtle().decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Code secret incorrect ou coffre chiffré avec un autre compte Google.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plainBytes));
  } catch {
    throw new Error('Coffre Google Drive illisible après déchiffrement.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Contenu du coffre invalide.');
  }
  return parsed as VaultSecrets;
}

/** Vérifie en lecture seule si un coffre chiffré existe dans l'espace applicatif privé (`appDataFolder`). */
export async function inspectDriveVault(token: string): Promise<InspectedDriveVault | null> {
  const file = await findAppDataFile(token, VAULT_FILE_NAME);
  if (!file) return null;
  const bytes = await downloadDriveFile(token, file.id);
  const raw = new TextDecoder().decode(bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Le fichier de coffre présent sur Google Drive est corrompu.');
  }
  const envelope = parsed as VaultEnvelope;
  if (!envelope || envelope.schema !== 'sequentia-drive-vault') {
    throw new Error('Le fichier de coffre sur Google Drive n’est pas au format attendu.');
  }
  return { file, envelope };
}

/** Chiffre et enregistre (ou remplace) le coffre personnel dans `appDataFolder`. */
export async function saveDriveVault(o: {
  token: string;
  userUid: string;
  passphrase: string;
  overwriteFileId?: string;
}): Promise<InspectedDriveVault> {
  const secrets = collectLocalVaultSecrets();
  const envelope = await encryptVault(secrets, o.passphrase, o.userUid);
  const overwriteId = o.overwriteFileId ?? (await findAppDataFile(o.token, VAULT_FILE_NAME))?.id;
  const file = await uploadAppDataFile({
    token: o.token,
    name: VAULT_FILE_NAME,
    mimeType: 'application/json',
    data: JSON.stringify(envelope, null, 2),
    overwriteFileId: overwriteId,
  });
  return { file, envelope };
}

/** Télécharge, déchiffre et restaure localement les clés & réglages depuis `appDataFolder`. */
export async function restoreDriveVault(o: {
  token: string;
  userUid: string;
  passphrase: string;
  existing?: InspectedDriveVault;
}): Promise<{ secrets: VaultSecrets; file: DriveFile }> {
  const inspected = o.existing ?? (await inspectDriveVault(o.token));
  if (!inspected) {
    throw new Error('Aucun coffre enregistré sur ce compte Google pour l’instant.');
  }
  const secrets = await decryptVault(inspected.envelope, o.passphrase, o.userUid);
  applyRestoredVaultSecrets(secrets);
  return { secrets, file: inspected.file };
}

/** Supprime le coffre chiffré du compte Google (`appDataFolder`) après confirmation explicite. */
export async function deleteDriveVault(token: string, fileId: string): Promise<void> {
  await deleteDriveFile(token, fileId);
}
